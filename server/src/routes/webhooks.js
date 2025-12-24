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
 * - Include the events: customer.*, invoice.*, charge.*, subscription.*, product.*, price.*
 */

const express = require("express");
const router = express.Router();
const stripe = require("../lib/stripe");
const prisma = require("../lib/prisma");
const { calculateMrr, isActiveMrrStatus } = require("../services/backfill");
const metrics = require("../services/metrics");
const { createMrrMovement } = require("../services/mrrMovement");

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
        // === PRODUCT EVENTS ===
        case "product.created":
        case "product.updated":
          await handleProductUpdate(event.data.object, connectedAccountId);
          break;

        case "product.deleted":
          await handleProductDeleted(event.data.object, connectedAccountId);
          break;

        // === PRICE EVENTS ===
        case "price.created":
        case "price.updated":
          await handlePriceUpdate(event.data.object, connectedAccountId);
          break;

        case "price.deleted":
          await handlePriceDeleted(event.data.object, connectedAccountId);
          break;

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

        // === INVOICE EVENTS (for payment failure tracking) ===
        case "invoice.payment_failed":
          await handlePaymentFailed(event.data.object, connectedAccountId);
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

// === PRODUCT EVENT HANDLERS ===

/**
 * Handle product created or updated
 */
async function handleProductUpdate(product, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  await prisma.product.upsert({
    where: {
      platformId_integrationId: {
        platformId: product.id,
        integrationId: integration.id,
      },
    },
    update: {
      name: product.name,
      description: product.description,
      isActive: product.active,
    },
    create: {
      platformId: product.id,
      integrationId: integration.id,
      name: product.name,
      description: product.description,
      isActive: product.active,
    },
  });

  console.log(`[Webhook] Product ${product.id} synced`);
}

/**
 * Handle product deleted
 */
async function handleProductDeleted(product, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  // Soft delete: mark as inactive
  await prisma.product.updateMany({
    where: {
      platformId: product.id,
      integrationId: integration.id,
    },
    data: {
      isActive: false,
    },
  });

  console.log(`[Webhook] Product ${product.id} marked inactive`);
}

// === PRICE EVENT HANDLERS ===

/**
 * Handle price created or updated
 */
async function handlePriceUpdate(price, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  // Get the product ID
  const productPlatformId =
    typeof price.product === "object" ? price.product.id : price.product;

  // Find our local product
  const product = await prisma.product.findUnique({
    where: {
      platformId_integrationId: {
        platformId: productPlatformId,
        integrationId: integration.id,
      },
    },
  });

  if (!product) {
    console.warn(
      `[Webhook] Product ${productPlatformId} not found for price ${price.id}`
    );
    // Try to fetch and create the product
    try {
      const stripeProduct = await stripe.products.retrieve(productPlatformId, {
        apiKey: integration.accessToken,
      });
      await handleProductUpdate(stripeProduct, connectedAccountId);
    } catch (err) {
      console.error(`[Webhook] Failed to fetch product ${productPlatformId}`);
      return;
    }
  }

  // Re-fetch product after potential creation
  const finalProduct = await prisma.product.findUnique({
    where: {
      platformId_integrationId: {
        platformId: productPlatformId,
        integrationId: integration.id,
      },
    },
  });

  if (!finalProduct) return;

  // Only sync recurring prices
  if (price.type !== "recurring") {
    console.log(`[Webhook] Skipping non-recurring price ${price.id}`);
    return;
  }

  await prisma.price.upsert({
    where: {
      platformId_integrationId: {
        platformId: price.id,
        integrationId: integration.id,
      },
    },
    update: {
      nickname: price.nickname,
      amount: price.unit_amount || 0,
      currency: price.currency,
      interval: price.recurring?.interval || "month",
      intervalCount: price.recurring?.interval_count || 1,
      isActive: price.active,
      productId: finalProduct.id,
    },
    create: {
      platformId: price.id,
      integrationId: integration.id,
      productId: finalProduct.id,
      nickname: price.nickname,
      amount: price.unit_amount || 0,
      currency: price.currency,
      interval: price.recurring?.interval || "month",
      intervalCount: price.recurring?.interval_count || 1,
      isActive: price.active,
    },
  });

  console.log(`[Webhook] Price ${price.id} synced`);
}

/**
 * Handle price deleted
 */
async function handlePriceDeleted(price, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  // Soft delete: mark as inactive
  await prisma.price.updateMany({
    where: {
      platformId: price.id,
      integrationId: integration.id,
    },
    data: {
      isActive: false,
    },
  });

  console.log(`[Webhook] Price ${price.id} marked inactive`);
}

// === SUBSCRIPTION EVENT HANDLERS ===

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

  // Find the Price for plan linking
  let priceId = null;
  if (item?.price?.id) {
    const price = await prisma.price.findUnique({
      where: {
        platformId_integrationId: {
          platformId: item.price.id,
          integrationId: integration.id,
        },
      },
    });
    priceId = price?.id || null;

    // If price not found, try to create it
    if (!priceId && integration.accessToken) {
      try {
        const stripePrice = await stripe.prices.retrieve(item.price.id, {
          expand: ["product"],
          apiKey: integration.accessToken,
        });
        await handlePriceUpdate(stripePrice, connectedAccountId);
        // Re-fetch
        const newPrice = await prisma.price.findUnique({
          where: {
            platformId_integrationId: {
              platformId: item.price.id,
              integrationId: integration.id,
            },
          },
        });
        priceId = newPrice?.id || null;
      } catch (err) {
        console.error(`[Webhook] Failed to fetch price ${item.price.id}`);
      }
    }
  }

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
  const previousPriceId = existingSub?.priceId || null;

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
      priceId, // Link to Price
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
      priceId, // Link to Price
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
    await createMrrMovement({
      subscriptionId: subscription.id,
      integrationId: integration.id,
      previousMrr,
      newMrr: mrr,
      customerId: customer.id,
      previousPriceId,
      newPriceId: priceId,
      date: new Date(),
    });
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
    include: {
      customer: true,
    },
  });

  if (existingSub) {
    const previousMrr = existingSub.mrr;

    // Check if this subscription was marked for involuntary churn (payment failed)
    // This would have been set by handlePaymentFailed
    const pendingChurnReason = await getPendingChurnReason(existingSub.id);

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

    // Record churn with reason
    // For CHURN: previousPriceId = the plan they churned from, newPriceId = null
    if (previousMrr > 0) {
      await createMrrMovement({
        subscriptionId: existingSub.id,
        integrationId: integration.id,
        previousMrr,
        newMrr: 0,
        customerId: existingSub.customerId,
        previousPriceId: existingSub.priceId,
        newPriceId: null,
        churnReason: pendingChurnReason || "voluntary",
        date: new Date(),
      });
    }

    // Update customer churn status
    await updateCustomerChurnStatus(existingSub.customerId);
  }

  // Update today's metrics
  await metrics.calculateTodayMetrics(integration.id);
}

// === CHARGE EVENT HANDLERS ===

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
  const invoice = typeof charge.invoice === "object" ? charge.invoice : null;
  const subscriptionPlatformId = invoice?.subscription || null;
  const periodStart = invoice?.period_start
    ? new Date(invoice.period_start * 1000)
    : null;
  const periodEnd = invoice?.period_end
    ? new Date(invoice.period_end * 1000)
    : null;

  // Find priceId via subscription
  let priceId = null;
  if (subscriptionPlatformId) {
    const subscription = await prisma.subscription.findUnique({
      where: {
        platformId_integrationId: {
          platformId: subscriptionPlatformId,
          integrationId: integration.id,
        },
      },
      select: { priceId: true },
    });
    priceId = subscription?.priceId || null;
  }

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
      ...(subscriptionPlatformId && { subscriptionPlatformId }),
      ...(periodStart && { periodStart }),
      ...(periodEnd && { periodEnd }),
      ...(priceId && { priceId }),
    },
    create: {
      platformId: charge.id,
      integrationId: integration.id,
      customerId,
      priceId,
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
  let priceId = null;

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

  // Get priceId from original charge
  const originalCharge = await prisma.charge.findUnique({
    where: {
      platformId_integrationId: {
        platformId: charge.id,
        integrationId: integration.id,
      },
    },
    select: { priceId: true },
  });
  priceId = originalCharge?.priceId || null;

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
          priceId, // Same price as original charge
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

// === CUSTOMER EVENT HANDLERS ===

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

// === INVOICE EVENT HANDLERS ===

/**
 * Handle payment failed - marks subscription for involuntary churn
 * When the final payment attempt fails, Stripe will cancel the subscription
 * We store the reason so handleSubscriptionDeleted can record it as involuntary churn
 */
async function handlePaymentFailed(invoice, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  // Only track if this is the final attempt (next_payment_attempt is null)
  // and there's a subscription attached
  if (invoice.next_payment_attempt !== null || !invoice.subscription) {
    return;
  }

  console.log(
    `[Webhook] Final payment attempt failed for subscription ${invoice.subscription}`
  );

  // Find the subscription
  const subscription = await prisma.subscription.findUnique({
    where: {
      platformId_integrationId: {
        platformId: invoice.subscription,
        integrationId: integration.id,
      },
    },
  });

  if (subscription) {
    // Store pending churn reason - will be used when subscription.deleted fires
    await storePendingChurnReason(subscription.id, "payment_failed");
  }
}

// === HELPER FUNCTIONS ===

// Simple in-memory store for pending churn reasons
// In production, consider using Redis or a database table
const pendingChurnReasons = new Map();

/**
 * Store a pending churn reason for a subscription
 * Called when payment fails, used when subscription is deleted
 */
async function storePendingChurnReason(subscriptionId, reason) {
  pendingChurnReasons.set(subscriptionId, {
    reason,
    timestamp: Date.now(),
  });

  // Clean up old entries (older than 7 days)
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  for (const [id, data] of pendingChurnReasons.entries()) {
    if (data.timestamp < sevenDaysAgo) {
      pendingChurnReasons.delete(id);
    }
  }
}

/**
 * Get and clear pending churn reason for a subscription
 */
async function getPendingChurnReason(subscriptionId) {
  const data = pendingChurnReasons.get(subscriptionId);
  if (data) {
    pendingChurnReasons.delete(subscriptionId);
    return data.reason;
  }
  return null;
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
