/**
 * Webhook Routes
 *
 * Handles real-time updates from Stripe for connected accounts.
 *
 * STRIPE CONNECT WEBHOOKS:
 * When using Stripe Connect (OAuth), webhooks work differently:
 * 1. Configure webhooks on your platform account
 * 2. Events from connected accounts include an `account` field
 * 3. Use that account field to find which integration to update
 *
 * IMPORTANT: You need to configure your Stripe webhook endpoint to:
 * - Listen for events from connected accounts
 * - Include the events: customer.*, invoice.*, charge.*, subscription.*
 */

const express = require("express");
const router = express.Router();
const stripe = require("../lib/stripe");
const prisma = require("../lib/prisma");
const { calculateMrr, isActiveMrrStatus } = require("../services/backfill");
const metrics = require("../services/metrics");

/**
 * POST /api/webhooks/stripe
 *
 * Main webhook endpoint for Stripe events.
 * For Connect, the event.account field tells us which connected account.
 */
router.post(
  "/stripe",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const sig = req.headers["stripe-signature"];
    let event;

    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        sig,
        process.env.STRIPE_WEBHOOK_SECRET
      );
    } catch (err) {
      console.error(`[Webhook] Signature verification failed: ${err.message}`);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    // For Connect, event.account contains the connected account ID
    // This is the platformId we stored when they connected
    const connectedAccountId = event.account || null;

    console.log(
      `[Webhook] Received ${event.type}${
        connectedAccountId ? ` from account ${connectedAccountId}` : ""
      }`
    );

    try {
      switch (event.type) {
        // === SUBSCRIPTION EVENTS ===
        case "customer.subscription.created":
        case "customer.subscription.updated":
          await handleSubscriptionUpdate(event.data.object, connectedAccountId);
          break;

        case "customer.subscription.deleted":
          await handleSubscriptionDeleted(
            event.data.object,
            connectedAccountId
          );
          break;

        // === CHARGE EVENTS (Revenue) ===
        case "charge.succeeded":
          await handleChargeSucceeded(event.data.object, connectedAccountId);
          break;

        case "charge.refunded":
          await handleChargeRefunded(event.data.object, connectedAccountId);
          break;

        // === CUSTOMER EVENTS ===
        case "customer.created":
        case "customer.updated":
          await handleCustomerUpdate(event.data.object, connectedAccountId);
          break;

        case "customer.deleted":
          await handleCustomerDeleted(event.data.object, connectedAccountId);
          break;

        default:
          console.log(`[Webhook] Unhandled event type: ${event.type}`);
      }
    } catch (err) {
      console.error(`[Webhook] Error handling ${event.type}:`, err);
      // Don't return 500 - Stripe will retry and we might create duplicates
      // Log the error and return 200 so Stripe doesn't retry
    }

    res.json({ received: true });
  }
);

/**
 * Find integration by connected account ID
 * Returns null if not found (which means this webhook isn't for any of our users)
 */
async function findIntegration(connectedAccountId) {
  if (!connectedAccountId) {
    // If no account specified, this might be a direct (non-Connect) webhook
    // For now, we only support Connect
    console.warn("[Webhook] No connected account ID in event");
    return null;
  }

  const integration = await prisma.integration.findFirst({
    where: {
      platformId: connectedAccountId,
      provider: "stripe",
      isActive: true,
    },
  });

  if (!integration) {
    console.warn(
      `[Webhook] No integration found for account ${connectedAccountId}`
    );
  }

  return integration;
}

/**
 * Find or create customer for this integration
 */
async function findOrCreateCustomer(
  platformCustomerId,
  integrationId,
  accessToken = null
) {
  let customer = await prisma.customer.findUnique({
    where: {
      platformId_integrationId: {
        platformId: platformCustomerId,
        integrationId,
      },
    },
  });

  if (!customer && accessToken) {
    // Fetch from Stripe and create
    try {
      const stripeCustomer = await stripe.customers.retrieve(
        platformCustomerId,
        {
          apiKey: accessToken,
        }
      );

      customer = await prisma.customer.create({
        data: {
          platformId: platformCustomerId,
          integrationId,
          email: stripeCustomer.email,
          name: stripeCustomer.name,
          country: stripeCustomer.address?.country,
          platformCreatedAt: new Date(stripeCustomer.created * 1000),
        },
      });
    } catch (err) {
      console.error(
        `[Webhook] Failed to fetch/create customer ${platformCustomerId}:`,
        err
      );
    }
  }

  return customer;
}

// === EVENT HANDLERS ===

/**
 * Handle subscription created or updated
 */
async function handleSubscriptionUpdate(sub, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  const customer = await findOrCreateCustomer(
    sub.customer,
    integration.id,
    integration.accessToken
  );

  if (!customer) {
    console.warn(
      `[Webhook] Customer ${sub.customer} not found for subscription ${sub.id}`
    );
    return;
  }

  // Get pricing from first subscription item
  const item = sub.items?.data?.[0];
  const amount = item?.price?.unit_amount || 0;
  const interval = item?.price?.recurring?.interval || "month";
  const intervalCount = item?.price?.recurring?.interval_count || 1;
  const quantity = item?.quantity || 1;

  // Calculate MRR
  const mrr = isActiveMrrStatus(sub.status)
    ? calculateMrr(amount, interval, intervalCount, quantity)
    : 0;

  // Get previous subscription to detect MRR movement
  const existingSub = await prisma.subscription.findUnique({
    where: {
      platformId_integrationId: {
        platformId: sub.id,
        integrationId: integration.id,
      },
    },
  });

  const previousMrr = existingSub?.mrr || 0;

  // Upsert subscription
  const subscription = await prisma.subscription.upsert({
    where: {
      platformId_integrationId: {
        platformId: sub.id,
        integrationId: integration.id,
      },
    },
    update: {
      status: sub.status,
      amount,
      currency: sub.currency,
      interval,
      intervalCount,
      quantity,
      mrr,
      currentPeriodStart: sub.current_period_start
        ? new Date(sub.current_period_start * 1000)
        : null,
      currentPeriodEnd: sub.current_period_end
        ? new Date(sub.current_period_end * 1000)
        : null,
      canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
      endedAt: sub.ended_at ? new Date(sub.ended_at * 1000) : null,
    },
    create: {
      platformId: sub.id,
      integrationId: integration.id,
      customerId: customer.id,
      status: sub.status,
      amount,
      currency: sub.currency,
      interval,
      intervalCount,
      quantity,
      mrr,
      currentPeriodStart: sub.current_period_start
        ? new Date(sub.current_period_start * 1000)
        : null,
      currentPeriodEnd: sub.current_period_end
        ? new Date(sub.current_period_end * 1000)
        : null,
      startedAt: sub.start_date ? new Date(sub.start_date * 1000) : new Date(),
      canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
      endedAt: sub.ended_at ? new Date(sub.ended_at * 1000) : null,
      trialStart: sub.trial_start ? new Date(sub.trial_start * 1000) : null,
      trialEnd: sub.trial_end ? new Date(sub.trial_end * 1000) : null,
    },
  });

  // Record MRR movement if changed
  if (mrr !== previousMrr) {
    await recordMrrMovement(subscription.id, integration.id, previousMrr, mrr);
  }

  // Update today's metrics
  await metrics.calculateTodayMetrics(integration.id);
}

/**
 * Handle subscription deleted (fully canceled)
 */
async function handleSubscriptionDeleted(sub, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  const existingSub = await prisma.subscription.findUnique({
    where: {
      platformId_integrationId: {
        platformId: sub.id,
        integrationId: integration.id,
      },
    },
  });

  if (existingSub) {
    const previousMrr = existingSub.mrr;

    await prisma.subscription.update({
      where: { id: existingSub.id },
      data: {
        status: "canceled",
        mrr: 0,
        endedAt: new Date(),
        canceledAt: sub.canceled_at
          ? new Date(sub.canceled_at * 1000)
          : new Date(),
      },
    });

    // Record churn
    if (previousMrr > 0) {
      await recordMrrMovement(existingSub.id, integration.id, previousMrr, 0);
    }

    // Update customer churn status
    await updateCustomerChurnStatus(existingSub.customerId);
  }

  // Update today's metrics
  await metrics.calculateTodayMetrics(integration.id);
}

/**
 * Handle successful charge (revenue!)
 */
async function handleChargeSucceeded(charge, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  let customerId = null;
  if (charge.customer) {
    const customer = await findOrCreateCustomer(
      charge.customer,
      integration.id,
      integration.accessToken
    );
    if (customer) {
      customerId = customer.id;

      // Update customer lifecycle
      await prisma.customer.update({
        where: { id: customer.id },
        data: {
          lastChargeAt: new Date(charge.created * 1000),
          firstChargeAt:
            customer.firstChargeAt || new Date(charge.created * 1000),
          churnedAt: null, // They're paying, not churned
        },
      });
    }
  }

  // Get fee from balance transaction if available
  let fee = 0;
  let netAmount = charge.amount;

  if (
    charge.balance_transaction &&
    typeof charge.balance_transaction === "object"
  ) {
    fee = charge.balance_transaction.fee || 0;
    netAmount = charge.balance_transaction.net || charge.amount - fee;
  }

  // Extract subscription ID and billing period from invoice (if expanded)
  // Webhook payloads may have invoice as string ID or expanded object
  // If it's just a string, we can't get period data - daily sync will fill it in later
  const invoice = typeof charge.invoice === "object" ? charge.invoice : null;
  const subscriptionPlatformId = invoice?.subscription || null;
  const periodStart = invoice?.period_start
    ? new Date(invoice.period_start * 1000)
    : null;
  const periodEnd = invoice?.period_end
    ? new Date(invoice.period_end * 1000)
    : null;

  await prisma.charge.upsert({
    where: {
      platformId_integrationId: {
        platformId: charge.id,
        integrationId: integration.id,
      },
    },
    update: {
      status: charge.status,
      grossAmount: charge.amount,
      fee,
      netAmount,
      description: charge.description,
      // Update subscription/period if we have them (won't overwrite with null if already set)
      ...(subscriptionPlatformId && { subscriptionPlatformId }),
      ...(periodStart && { periodStart }),
      ...(periodEnd && { periodEnd }),
    },
    create: {
      platformId: charge.id,
      integrationId: integration.id,
      customerId,
      status: charge.status,
      grossAmount: charge.amount,
      fee,
      netAmount,
      currency: charge.currency,
      chargeDate: new Date(charge.created * 1000),
      isRefund: false,
      subscriptionPlatformId,
      periodStart,
      periodEnd,
      description: charge.description,
    },
  });

  // Update today's metrics
  await metrics.calculateTodayMetrics(integration.id);
}

/**
 * Handle refund
 */
async function handleChargeRefunded(charge, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  let customerId = null;
  if (charge.customer) {
    const customer = await prisma.customer.findUnique({
      where: {
        platformId_integrationId: {
          platformId: charge.customer,
          integrationId: integration.id,
        },
      },
    });
    if (customer) customerId = customer.id;
  }

  // Update original charge with refund amount
  await prisma.charge.updateMany({
    where: {
      platformId: charge.id,
      integrationId: integration.id,
    },
    data: {
      refundedAmount: charge.amount_refunded || 0,
    },
  });

  // Create refund records
  if (charge.refunds?.data) {
    for (const refund of charge.refunds.data) {
      await prisma.charge.upsert({
        where: {
          platformId_integrationId: {
            platformId: refund.id,
            integrationId: integration.id,
          },
        },
        update: {
          status: refund.status,
          grossAmount: refund.amount,
          netAmount: refund.amount,
        },
        create: {
          platformId: refund.id,
          integrationId: integration.id,
          customerId,
          status: refund.status,
          grossAmount: refund.amount,
          fee: 0,
          netAmount: refund.amount,
          currency: refund.currency,
          chargeDate: new Date(refund.created * 1000),
          isRefund: true,
          description: `Refund for ${charge.id}`,
        },
      });
    }
  }

  // Update today's metrics
  await metrics.calculateTodayMetrics(integration.id);
}

/**
 * Handle customer created/updated
 */
async function handleCustomerUpdate(stripeCustomer, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  await prisma.customer.upsert({
    where: {
      platformId_integrationId: {
        platformId: stripeCustomer.id,
        integrationId: integration.id,
      },
    },
    update: {
      email: stripeCustomer.email,
      name: stripeCustomer.name,
      country: stripeCustomer.address?.country,
    },
    create: {
      platformId: stripeCustomer.id,
      integrationId: integration.id,
      email: stripeCustomer.email,
      name: stripeCustomer.name,
      country: stripeCustomer.address?.country,
      platformCreatedAt: new Date(stripeCustomer.created * 1000),
    },
  });
}

/**
 * Handle customer deleted
 */
async function handleCustomerDeleted(stripeCustomer, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  // Soft delete: mark as churned rather than deleting data
  await prisma.customer.updateMany({
    where: {
      platformId: stripeCustomer.id,
      integrationId: integration.id,
    },
    data: {
      churnedAt: new Date(),
    },
  });
}

// === HELPER FUNCTIONS ===

/**
 * Record an MRR movement
 */
async function recordMrrMovement(
  subscriptionId,
  integrationId,
  previousMrr,
  newMrr
) {
  let type = "NEW";
  let reason = "";

  if (previousMrr === 0 && newMrr > 0) {
    type = "NEW";
    reason = "new_subscription";
  } else if (previousMrr > 0 && newMrr === 0) {
    type = "CHURN";
    reason = "subscription_canceled";
  } else if (newMrr > previousMrr) {
    type = "EXPANSION";
    reason = "upgrade";
  } else if (newMrr < previousMrr) {
    type = "CONTRACTION";
    reason = "downgrade";
  }

  await prisma.mrrMovement.create({
    data: {
      date: new Date(),
      type,
      amount: newMrr - previousMrr,
      previousMrr,
      newMrr,
      reason,
      subscriptionId,
      integrationId,
    },
  });
}

/**
 * Update customer churn status
 * Customer is churned if they have no active subscriptions
 */
async function updateCustomerChurnStatus(customerId) {
  const activeSubs = await prisma.subscription.count({
    where: {
      customerId,
      status: { in: ["active", "trialing"] },
    },
  });

  if (activeSubs === 0) {
    await prisma.customer.update({
      where: { id: customerId },
      data: { churnedAt: new Date() },
    });
  }
}

module.exports = router;
