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
const metrics = require("../services/metrics");
const {
  processAndSyncInvoice,
  resolveSubscriptionPlatformId,
} = require("../services/invoiceMovements");
const { getInvoiceEffectiveDate } = require("../services/invoiceLedger");
const {
  ensureCustomer,
  upsertSubscriptionFromStripe,
} = require("../services/stripeEntityResolver");
const {
  recordSubscriptionStatusTransition,
} = require("../services/subscriptionStatusHistory");
const {
  rebuildMrrLedger,
  TERMINAL_MRR_ZERO_STATUSES,
} = require("../services/mrrLedger");
const { extractStripeChargeAmounts } = require("../services/stripeChargeAmounts");
const PENDING_CHURN_TTL_DAYS = 7;

function startOfUtcDay(date) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function resolveStatusEffectiveAt(sub, fallback = null) {
  if (!sub) return fallback || new Date();
  return (
    (sub.ended_at && new Date(sub.ended_at * 1000)) ||
    (sub.canceled_at && new Date(sub.canceled_at * 1000)) ||
    (sub.current_period_end && new Date(sub.current_period_end * 1000)) ||
    (sub.current_period_start && new Date(sub.current_period_start * 1000)) ||
    fallback ||
    new Date()
  );
}

async function rebuildLedgerAndMetrics(integrationId, effectiveAt = null) {
  const startDate = effectiveAt ? new Date(effectiveAt) : null;
  const ledgerResult = await rebuildMrrLedger(integrationId, {
    startDate,
  });
  const historyStart =
    ledgerResult.earliestImpactedDate || startDate;

  if (historyStart) {
    await metrics.recalculateHistory(integrationId, {
      startDate: startOfUtcDay(historyStart),
    });
    return;
  }

  await metrics.calculateTodayMetrics(integrationId);
}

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
    const receiptIntegration = connectedAccountId
      ? await prisma.integration.findFirst({
          where: {
            platformId: connectedAccountId,
            provider: "stripe",
            isActive: true,
          },
          select: { id: true },
        })
      : null;

    const receiptResult = await beginWebhookReceipt(
      event,
      connectedAccountId,
      receiptIntegration?.id || null
    );

    if (receiptResult.skip) {
      return res.json({ received: true, duplicate: true });
    }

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
          await handleSubscriptionUpdate(event.data.object, connectedAccountId, {
            eventId: event.id,
            eventCreated: event.created,
          });
          break;

        case "customer.subscription.deleted":
          await handleSubscriptionDeleted(
            event.data.object,
            connectedAccountId,
            event.id,
            event.created
          );
          break;

        // === CHARGE EVENTS (Revenue) ===
        case "charge.succeeded":
          await handleChargeSucceeded(event.data.object, connectedAccountId);
          break;

        case "charge.refunded":
          await handleChargeRefunded(event.data.object, connectedAccountId);
          break;

        // === INVOICE EVENTS ===
        case "invoice.created":
        case "invoice.updated":
          await handleInvoiceStateSync(
            event.data.object,
            connectedAccountId,
            event.id
          );
          break;

        case "invoice.paid":
          await handleInvoicePaid(event.data.object, connectedAccountId);
          break;

        case "invoice.payment_failed":
          await handlePaymentFailed(
            event.data.object,
            connectedAccountId,
            event.id
          );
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

      await markWebhookReceiptProcessed(receiptResult.receipt.id);
    } catch (err) {
      console.error(`[Webhook] Error handling ${event.type}:`, err);
      await markWebhookReceiptFailed(receiptResult.receipt.id, err);
      return res.status(500).json({ error: "Webhook processing failed" });
    }

    res.json({ received: true });
  }
);

async function beginWebhookReceipt(event, connectedAccountId, integrationId) {
  try {
    const receipt = await prisma.webhookReceipt.create({
      data: {
        eventId: event.id,
        eventType: event.type,
        provider: "stripe",
        accountId: connectedAccountId,
        integrationId,
        status: "processing",
      },
    });
    return { skip: false, receipt };
  } catch (error) {
    if (error.code !== "P2002") {
      throw error;
    }

    const existing = await prisma.webhookReceipt.findUnique({
      where: { eventId: event.id },
    });

    if (!existing) {
      throw error;
    }

    if (existing.status === "processed") {
      return { skip: true, receipt: existing };
    }

    if (existing.status === "processing") {
      const processingAgeMs = Date.now() - new Date(existing.updatedAt).getTime();
      if (processingAgeMs < 5 * 60 * 1000) {
        return { skip: true, receipt: existing };
      }
    }

    const receipt = await prisma.webhookReceipt.update({
      where: { eventId: event.id },
      data: {
        eventType: event.type,
        accountId: connectedAccountId,
        integrationId: integrationId || existing.integrationId,
        status: "processing",
        error: null,
      },
    });

    return { skip: false, receipt };
  }
}

async function markWebhookReceiptProcessed(receiptId) {
  await prisma.webhookReceipt.update({
    where: { id: receiptId },
    data: {
      status: "processed",
      processedAt: new Date(),
      error: null,
    },
  });
}

async function markWebhookReceiptFailed(receiptId, error) {
  await prisma.webhookReceipt.update({
    where: { id: receiptId },
    data: {
      status: "failed",
      error: error?.message ? String(error.message).slice(0, 1000) : "unknown",
    },
  });
}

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
  const result = await ensureCustomer(
    integrationId,
    platformCustomerId,
    accessToken,
    { dbClient: prisma }
  );
  return result.customer;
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
      console.error(
        `[Webhook] Failed to fetch product ${productPlatformId}:`,
        err.message
      );
      throw err;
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
async function handleSubscriptionUpdate(
  sub,
  connectedAccountId,
  eventMeta = {}
) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  const eventEffectiveAt = eventMeta.eventCreated
    ? new Date(eventMeta.eventCreated * 1000)
    : null;
  const eventSourceId = eventMeta.eventId || sub.id;

  const result = await upsertSubscriptionFromStripe(sub, integration.id, {
    accessToken: integration.accessToken,
    dbClient: prisma,
    statusSource: "webhook",
    sourcePlatformId: eventSourceId,
    effectiveAt: eventEffectiveAt,
  });
  if (!result.subscription) {
    console.warn(
      `[Webhook] Failed to sync subscription ${sub.id}: ${result.reason}`
    );
    return;
  }

  const effectiveAt = resolveStatusEffectiveAt(sub, eventEffectiveAt);
  if (
    result.statusHistoryRowsCreated > 0 &&
    TERMINAL_MRR_ZERO_STATUSES.has(result.subscription.status)
  ) {
    await rebuildLedgerAndMetrics(integration.id, effectiveAt);
    return;
  }

  await metrics.calculateTodayMetrics(integration.id);
}

/**
 * Handle subscription deleted (fully canceled)
 * Updates subscription data and creates CHURN movement via shared helper
 * (uses last invoice MRR/priceId for accuracy, matching backfill behavior)
 */
async function handleSubscriptionDeleted(
  sub,
  connectedAccountId,
  eventId = null,
  eventCreated = null
) {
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
    // Clear any pending involuntary churn marker now that Stripe has emitted
    // the terminal subscription deletion.
    await getPendingChurnReason(existingSub.id);

    // Update subscription status
    await prisma.subscription.update({
      where: { id: existingSub.id },
      data: {
        status: "canceled",
        mrr: 0,
        endedAt: sub.ended_at
          ? new Date(sub.ended_at * 1000)
          : new Date(),
        canceledAt: sub.canceled_at
          ? new Date(sub.canceled_at * 1000)
          : new Date(),
      },
    });

    // Re-fetch with updated dates for the churn helper
    const updatedSub = await prisma.subscription.findUnique({
      where: { id: existingSub.id },
    });

    const statusEffectiveAt =
      updatedSub?.endedAt ||
      updatedSub?.canceledAt ||
      (eventCreated ? new Date(eventCreated * 1000) : null) ||
      new Date();

    await recordSubscriptionStatusTransition({
      subscriptionId: existingSub.id,
      integrationId: integration.id,
      status: "canceled",
      effectiveAt: statusEffectiveAt,
      source: "webhook",
      sourceId: eventId || sub.id,
      dbClient: prisma,
    });

    // Update customer churn status
    await updateCustomerChurnStatus(existingSub.customerId);
  }

  await rebuildLedgerAndMetrics(
    integration.id,
    eventCreated ? new Date(eventCreated * 1000) : new Date()
  );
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

  const chargeAmounts = extractStripeChargeAmounts(charge);

  // Extract subscription ID and billing period from invoice (if expanded)
  const invoice = typeof charge.invoice === "object" ? charge.invoice : null;
  let subscriptionPlatformId = invoice
    ? resolveSubscriptionPlatformId(invoice)
    : null;
  const periodStart = invoice?.period_start
    ? new Date(invoice.period_start * 1000)
    : null;
  const periodEnd = invoice?.period_end
    ? new Date(invoice.period_end * 1000)
    : null;

  // Find priceId via subscription
  let priceId = null;
  if (invoice?.id) {
    const syncedInvoice = await prisma.invoice.findUnique({
      where: {
        platformId_integrationId: {
          platformId: invoice.id,
          integrationId: integration.id,
        },
      },
      select: { priceId: true, subscriptionPlatformId: true },
    });
    priceId = syncedInvoice?.priceId || null;
    subscriptionPlatformId =
      subscriptionPlatformId ||
      syncedInvoice?.subscriptionPlatformId ||
      null;
  }
  if (!priceId && subscriptionPlatformId) {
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
      grossAmount: chargeAmounts.grossAmount,
      fee: chargeAmounts.fee,
      netAmount: chargeAmounts.netAmount,
      description: charge.description,
      ...(subscriptionPlatformId && { subscriptionPlatformId }),
      ...(periodStart && { periodStart }),
      ...(periodEnd && { periodEnd }),
      ...(priceId && { priceId }),
      currency: chargeAmounts.presentmentCurrency,
      settlementCurrency: chargeAmounts.settlementCurrency,
      settlementGrossAmount: chargeAmounts.settlementGrossAmount,
      settlementFee: chargeAmounts.settlementFee,
      settlementNetAmount: chargeAmounts.settlementNetAmount,
      settlementExchangeRate: chargeAmounts.settlementExchangeRate,
    },
    create: {
      platformId: charge.id,
      integrationId: integration.id,
      customerId,
      priceId,
      status: charge.status,
      grossAmount: chargeAmounts.grossAmount,
      fee: chargeAmounts.fee,
      netAmount: chargeAmounts.netAmount,
      currency: chargeAmounts.presentmentCurrency,
      settlementCurrency: chargeAmounts.settlementCurrency,
      settlementGrossAmount: chargeAmounts.settlementGrossAmount,
      settlementFee: chargeAmounts.settlementFee,
      settlementNetAmount: chargeAmounts.settlementNetAmount,
      settlementExchangeRate: chargeAmounts.settlementExchangeRate,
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
 * Handle draft/open invoice lifecycle updates without disturbing paid-ledger flow.
 */
async function handleInvoiceStateSync(invoice, connectedAccountId, eventId = null) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration || !invoice?.id) return;

  let fullInvoice = invoice;
  try {
    fullInvoice = await stripe.invoices.retrieve(invoice.id, {
      expand: ["lines.data.price", "subscription"],
      apiKey: integration.accessToken,
    });
  } catch (err) {
    console.error(
      `[Webhook] Failed to fetch invoice state ${invoice.id}:`,
      err.message
    );
    return;
  }

  await processAndSyncInvoice(fullInvoice, integration.id, {
    accessToken: integration.accessToken,
    stripeSubscriptionHint:
      typeof fullInvoice.subscription === "object" ? fullInvoice.subscription : null,
    forceSubscriptionRefresh: fullInvoice.status !== "paid",
    statusSource: "webhook",
    sourcePlatformId: eventId || fullInvoice.id,
  });

  await metrics.calculateTodayMetrics(integration.id);
}

/**
 * Handle invoice paid - syncs invoice + line items and creates MRR movements
 *
 * This is the PRIMARY source of MRR movements (matching backfill behavior).
 * Movement type is determined by comparing this invoice's MRR to the previous
 * invoice on the same subscription.
 */
async function handleInvoicePaid(invoice, connectedAccountId) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  // Extract subscription ID from webhook payload
  // Handle both old API versions (invoice.subscription) and new ones
  // (invoice.parent.subscription_details.subscription, or line items)
  let subscriptionPlatformId =
    (typeof invoice.subscription === "object"
      ? invoice.subscription?.id
      : invoice.subscription) ||
    invoice.parent?.subscription_details?.subscription ||
    invoice.lines?.data?.[0]?.subscription ||
    null;

  // Skip invoices without subscriptions (one-time purchases)
  if (!subscriptionPlatformId) {
    console.log(`[Webhook] invoice.paid ${invoice.id} - no subscription, skipping`);
    return;
  }

  console.log(`[Webhook] invoice.paid ${invoice.id} for sub ${subscriptionPlatformId}`);

  // Ensure customer exists
  if (invoice.customer) {
    const customerPlatformId =
      typeof invoice.customer === "object"
        ? invoice.customer.id
        : invoice.customer;
    await findOrCreateCustomer(
      customerPlatformId,
      integration.id,
      integration.accessToken
    );
  }

  // Ensure subscription exists (invoice.paid can arrive before subscription.created)
  const existingSub = await prisma.subscription.findUnique({
    where: {
      platformId_integrationId: {
        platformId: subscriptionPlatformId,
        integrationId: integration.id,
      },
    },
  });

  if (!existingSub) {
    try {
      const stripeSub = await stripe.subscriptions.retrieve(
        subscriptionPlatformId,
        { apiKey: integration.accessToken }
      );
      await handleSubscriptionUpdate(stripeSub, connectedAccountId, {
        eventId: `invoice.paid:${invoice.id}`,
        eventCreated: invoice.created || null,
      });
    } catch (err) {
      console.error(
        `[Webhook] Failed to fetch subscription ${subscriptionPlatformId}:`,
        err.message
      );
    }
  }

  // Fetch full invoice with expanded line item prices
  // Webhook payload may not have expanded prices or subscription field
  let fullInvoice;
  try {
    fullInvoice = await stripe.invoices.retrieve(invoice.id, {
      expand: ["lines.data.price", "subscription"],
      apiKey: integration.accessToken,
    });
  } catch (err) {
    console.error(
      `[Webhook] Failed to fetch full invoice ${invoice.id}:`,
      err.message
    );
    throw err;
  }

  // Sync invoice + line items to DB
  const dbInvoice = await processAndSyncInvoice(fullInvoice, integration.id, {
    accessToken: integration.accessToken,
    stripeSubscriptionHint:
      typeof fullInvoice.subscription === "object" ? fullInvoice.subscription : null,
  });
  if (!dbInvoice) {
    throw new Error(`Invoice sync returned null for ${invoice.id}`);
  }

  const effectiveDate = getInvoiceEffectiveDate(dbInvoice);

  console.log(
    `[Webhook] Invoice ${invoice.id} synced (MRR: $${(
      dbInvoice.calculatedMrr / 100
    ).toFixed(2)}, effective: ${effectiveDate.toISOString()})`
  );

  await rebuildLedgerAndMetrics(integration.id, effectiveDate);
}

/**
 * Handle payment failed - marks subscription for involuntary churn
 * When the final payment attempt fails, Stripe will cancel the subscription
 * We store the reason so handleSubscriptionDeleted can record it as involuntary churn
 */
async function handlePaymentFailed(invoice, connectedAccountId, eventId = null) {
  const integration = await findIntegration(connectedAccountId);
  if (!integration) return;

  let fullInvoice = invoice;
  if (invoice?.id) {
    try {
      fullInvoice = await stripe.invoices.retrieve(invoice.id, {
        expand: ["lines.data.price", "subscription"],
        apiKey: integration.accessToken,
      });
    } catch (err) {
      console.error(
        `[Webhook] Failed to fetch failed invoice ${invoice.id}:`,
        err.message
      );
    }
  }

  const subscriptionPlatformId =
    typeof fullInvoice?.subscription === "object"
      ? fullInvoice.subscription?.id
      : fullInvoice?.subscription;

  if (fullInvoice?.id && subscriptionPlatformId) {
    await processAndSyncInvoice(fullInvoice, integration.id, {
      accessToken: integration.accessToken,
      stripeSubscriptionHint:
        typeof fullInvoice.subscription === "object"
          ? fullInvoice.subscription
          : null,
      forceSubscriptionRefresh: true,
      statusSource: "webhook",
      sourcePlatformId: eventId || fullInvoice.id,
    });
    await metrics.calculateTodayMetrics(integration.id);
  }

  // Only track involuntary churn hints when the final retry has failed.
  if (fullInvoice?.next_payment_attempt !== null || !subscriptionPlatformId) {
    return;
  }

  console.log(
    `[Webhook] Final payment attempt failed for subscription ${subscriptionPlatformId}`
  );

  // Find the subscription
  const subscription = await prisma.subscription.findUnique({
    where: {
      platformId_integrationId: {
        platformId: subscriptionPlatformId,
        integrationId: integration.id,
      },
    },
  });

  if (subscription) {
    // Store pending churn reason - will be used when subscription.deleted fires
    await storePendingChurnReason(
      subscription.id,
      integration.id,
      "payment_failed",
      eventId || invoice.id
    );
  }
}

// === HELPER FUNCTIONS ===

/**
 * Store a pending churn reason for a subscription
 * Called when payment fails, used when subscription is deleted
 */
async function storePendingChurnReason(
  subscriptionId,
  integrationId,
  reason,
  sourcePlatformId = null
) {
  await prisma.pendingChurnReason.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });

  const expiresAt = new Date(
    Date.now() + PENDING_CHURN_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  await prisma.pendingChurnReason.upsert({
    where: { subscriptionId },
    update: {
      integrationId,
      reason,
      expiresAt,
    },
    create: {
      subscriptionId,
      integrationId,
      reason,
      expiresAt,
    },
  });

  if (sourcePlatformId) {
    console.log(
      `[Webhook] Stored pending churn reason for ${subscriptionId} from ${sourcePlatformId}`
    );
  }
}

/**
 * Get and clear pending churn reason for a subscription
 */
async function getPendingChurnReason(subscriptionId) {
  const record = await prisma.pendingChurnReason.findUnique({
    where: { subscriptionId },
  });

  if (!record) {
    return null;
  }

  if (record.expiresAt && record.expiresAt < new Date()) {
    await prisma.pendingChurnReason.delete({
      where: { subscriptionId },
    });
    return null;
  }

  await prisma.pendingChurnReason.delete({
    where: { subscriptionId },
  });

  return record.reason;
}

/**
 * Update customer churn status
 * Customer is churned if they have no active subscriptions
 */
async function updateCustomerChurnStatus(customerId) {
  const activeSubs = await prisma.subscription.count({
    where: {
      customerId,
      status: { in: ["active", "trialing", "past_due"] },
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
