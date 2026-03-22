/**
 * Invoice sync and lifecycle helpers.
 *
 * - Syncs invoices + line items into normalized tables
 * - Delegates committed movement classification to invoiceLedger
 * - Handles event-based churn fallback only
 */

const prisma = require("../lib/prisma");
const { createMrrMovement } = require("./mrrMovement");
const { createCommittedMovementFromInvoice } = require("./invoiceLedger");
const {
  ensureCustomer,
  ensureSubscription,
} = require("./stripeEntityResolver");

function calculateMrr(amount, interval, intervalCount = 1, quantity = 1) {
  const totalAmount = amount * quantity;
  const intervalsPerMonth = {
    day: 30.44 / intervalCount,
    week: 4.35 / intervalCount,
    month: 1 / intervalCount,
    year: 1 / (12 * intervalCount),
  };

  const multiplier = intervalsPerMonth[interval] || 1;
  return Math.round(totalAmount * multiplier);
}

function isRecurringMrrPrice(price) {
  return !!price?.recurring && price.recurring.usage_type !== "metered";
}

function resolveSubscriptionPlatformId(stripeInvoice) {
  return (
    (typeof stripeInvoice.subscription === "object"
      ? stripeInvoice.subscription?.id
      : stripeInvoice.subscription) ||
    stripeInvoice.parent?.subscription_details?.subscription ||
    stripeInvoice.lines?.data?.[0]?.subscription ||
    null
  );
}

/**
 * Process invoice line items and extract price/plan information.
 *
 * Uses all non-proration recurring line items to compute invoice-level MRR.
 */
async function processInvoiceLineItems(invoice, integrationId) {
  const lineItemsData = [];
  let primaryPriceId = null;
  let calculatedMrr = 0;
  const isCommittedRecurringInvoice = (invoice.total || 0) > 0;

  if (!invoice.lines?.data) {
    return { lineItemsData, primaryPriceId, calculatedMrr };
  }

  for (const line of invoice.lines.data) {
    const subDetails = line.parent?.subscription_item_details;
    const isSubscription = !!subDetails;

    const rawProration = subDetails?.proration || false;
    const isProration =
      invoice.billing_reason === "subscription_create" ? false : rawProration;

    const price = line.price;
    const pricePlatformId = price?.id || null;
    const unitAmount = price?.unit_amount || 0;
    const interval = price?.recurring?.interval || null;
    const intervalCount = price?.recurring?.interval_count || 1;
    const quantity = line.quantity || 1;

    let priceId = null;
    if (pricePlatformId) {
      const localPrice = await prisma.price.findUnique({
        where: {
          platformId_integrationId: {
            platformId: pricePlatformId,
            integrationId,
          },
        },
        select: { id: true },
      });
      priceId = localPrice?.id || null;
    }

    let lineItemMrr = 0;
    if (
      isCommittedRecurringInvoice &&
      isSubscription &&
      !isProration &&
      isRecurringMrrPrice(price)
    ) {
      lineItemMrr = calculateMrr(unitAmount, interval, intervalCount, quantity);
      calculatedMrr += lineItemMrr;

      if (!primaryPriceId && priceId) {
        primaryPriceId = priceId;
      }
    }

    lineItemsData.push({
      platformId: line.id,
      priceId,
      pricePlatformId,
      unitAmount,
      currency: price?.currency || invoice.currency || "usd",
      quantity,
      interval,
      intervalCount,
      isProration,
      isSubscription,
      calculatedMrr: lineItemMrr,
      amount: line.amount || 0,
      description: line.description || null,
      periodStart: line.period?.start ? new Date(line.period.start * 1000) : null,
      periodEnd: line.period?.end ? new Date(line.period.end * 1000) : null,
    });
  }

  // Trial and fully discounted invoices do not represent committed recurring MRR.
  if (!isCommittedRecurringInvoice) {
    calculatedMrr = 0;
  }

  return { lineItemsData, primaryPriceId, calculatedMrr };
}

/**
 * Sync one Stripe invoice + line items to DB.
 */
async function processAndSyncInvoice(
  stripeInvoice,
  integrationId,
  options = {}
) {
  const dbClient = options.dbClient || prisma;
  const accessToken = options.accessToken || null;
  const stripeSubscriptionHint = options.stripeSubscriptionHint || null;
  const forceSubscriptionRefresh = options.forceSubscriptionRefresh || false;
  const statusSource = options.statusSource || undefined;
  const sourcePlatformId = options.sourcePlatformId || undefined;
  const subscriptionPlatformId = resolveSubscriptionPlatformId(stripeInvoice);

  let customerId = null;
  if (stripeInvoice.customer) {
    const customerResult = await ensureCustomer(
      integrationId,
      stripeInvoice.customer,
      accessToken,
      { dbClient }
    );
    customerId = customerResult.customer?.id || null;
  }

  // Ensure subscription is present locally before movement classification.
  if (subscriptionPlatformId) {
    const ensuredSubscription = await ensureSubscription(
      integrationId,
      subscriptionPlatformId,
      accessToken,
      stripeSubscriptionHint,
      {
        dbClient,
        forceRefresh: forceSubscriptionRefresh,
        ...(statusSource ? { statusSource } : {}),
        ...(sourcePlatformId ? { sourcePlatformId } : {}),
      }
    );
    if (!ensuredSubscription.subscription && ensuredSubscription.hardFailure) {
      console.warn(
        `[InvoiceSync] Unable to ensure subscription ${subscriptionPlatformId}: ${ensuredSubscription.reason}`
      );
    }
  }

  const { lineItemsData, primaryPriceId, calculatedMrr } =
    await processInvoiceLineItems(stripeInvoice, integrationId);

  const platformCreatedAt = stripeInvoice.created
    ? new Date(stripeInvoice.created * 1000)
    : null;

  const dbInvoice = await dbClient.invoice.upsert({
    where: {
      platformId_integrationId: {
        platformId: stripeInvoice.id,
        integrationId,
      },
    },
    update: {
      customerId,
      billingReason: stripeInvoice.billing_reason,
      subscriptionPlatformId,
      amountDue: stripeInvoice.amount_due || 0,
      amountPaid: stripeInvoice.amount_paid || 0,
      subtotal: stripeInvoice.subtotal || 0,
      total: stripeInvoice.total || 0,
      currency: stripeInvoice.currency,
      calculatedMrr,
      priceId: primaryPriceId,
      status: stripeInvoice.status,
      platformCreatedAt,
      invoiceDate: stripeInvoice.period_start
        ? new Date(stripeInvoice.period_start * 1000)
        : platformCreatedAt,
      paidAt: stripeInvoice.status_transitions?.paid_at
        ? new Date(stripeInvoice.status_transitions.paid_at * 1000)
        : null,
      periodStart: stripeInvoice.period_start
        ? new Date(stripeInvoice.period_start * 1000)
        : null,
      periodEnd: stripeInvoice.period_end
        ? new Date(stripeInvoice.period_end * 1000)
        : null,
      hostedInvoiceUrl: stripeInvoice.hosted_invoice_url,
      invoicePdf: stripeInvoice.invoice_pdf,
    },
    create: {
      platformId: stripeInvoice.id,
      integrationId,
      customerId,
      billingReason: stripeInvoice.billing_reason,
      subscriptionPlatformId,
      amountDue: stripeInvoice.amount_due || 0,
      amountPaid: stripeInvoice.amount_paid || 0,
      subtotal: stripeInvoice.subtotal || 0,
      total: stripeInvoice.total || 0,
      currency: stripeInvoice.currency,
      calculatedMrr,
      priceId: primaryPriceId,
      status: stripeInvoice.status,
      platformCreatedAt,
      invoiceDate: stripeInvoice.period_start
        ? new Date(stripeInvoice.period_start * 1000)
        : platformCreatedAt,
      paidAt: stripeInvoice.status_transitions?.paid_at
        ? new Date(stripeInvoice.status_transitions.paid_at * 1000)
        : null,
      periodStart: stripeInvoice.period_start
        ? new Date(stripeInvoice.period_start * 1000)
        : null,
      periodEnd: stripeInvoice.period_end
        ? new Date(stripeInvoice.period_end * 1000)
        : null,
      hostedInvoiceUrl: stripeInvoice.hosted_invoice_url,
      invoicePdf: stripeInvoice.invoice_pdf,
    },
  });

  for (const lineItemData of lineItemsData) {
    await dbClient.invoiceLineItem.upsert({
      where: {
        platformId_invoiceId: {
          platformId: lineItemData.platformId,
          invoiceId: dbInvoice.id,
        },
      },
      update: {
        priceId: lineItemData.priceId,
        pricePlatformId: lineItemData.pricePlatformId,
        unitAmount: lineItemData.unitAmount,
        currency: lineItemData.currency,
        quantity: lineItemData.quantity,
        interval: lineItemData.interval,
        intervalCount: lineItemData.intervalCount,
        isProration: lineItemData.isProration,
        isSubscription: lineItemData.isSubscription,
        calculatedMrr: lineItemData.calculatedMrr,
        amount: lineItemData.amount,
        description: lineItemData.description,
        periodStart: lineItemData.periodStart,
        periodEnd: lineItemData.periodEnd,
      },
        create: {
          platformId: lineItemData.platformId,
          invoiceId: dbInvoice.id,
          priceId: lineItemData.priceId,
          pricePlatformId: lineItemData.pricePlatformId,
          unitAmount: lineItemData.unitAmount,
          currency: lineItemData.currency,
          quantity: lineItemData.quantity,
          interval: lineItemData.interval,
          intervalCount: lineItemData.intervalCount,
        isProration: lineItemData.isProration,
        isSubscription: lineItemData.isSubscription,
        calculatedMrr: lineItemData.calculatedMrr,
        amount: lineItemData.amount,
        description: lineItemData.description,
        periodStart: lineItemData.periodStart,
        periodEnd: lineItemData.periodEnd,
      },
    });
  }

  return dbClient.invoice.findUnique({
    where: { id: dbInvoice.id },
    include: {
      lineItems: {
        where: {
          isSubscription: true,
          isProration: false,
        },
        orderBy: { calculatedMrr: "desc" },
      },
    },
  });
}

/**
 * Backwards-compatible wrapper around canonical invoice-ledger movement logic.
 */
async function createMovementFromInvoice(dbInvoice, integrationId, options = {}) {
  const result = await createCommittedMovementFromInvoice(
    dbInvoice,
    integrationId,
    options
  );

  if (options.returnResult) {
    return result;
  }

  return result.movement;
}

/**
 * Create a CHURN movement for ended subscriptions when invoice path has no
 * terminal transition. This is lifecycle fallback only.
 */
async function detectAndCreateChurnMovement(
  subscription,
  integrationId,
  churnReason = "voluntary",
  knownMrr = null,
  options = {}
) {
  const dbClient = options.dbClient || prisma;
  const churnDate = subscription.endedAt || subscription.canceledAt || new Date();

  // If already churned at or before this terminal time, skip.
  const existingChurn = await dbClient.mrrMovement.findFirst({
    where: {
      integrationId,
      subscriptionId: subscription.id,
      type: "CHURN",
      date: { lte: churnDate },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });

  if (existingChurn) {
    return existingChurn;
  }

  const latestMovement = await dbClient.mrrMovement.findFirst({
    where: {
      integrationId,
      subscriptionId: subscription.id,
      date: { lte: churnDate },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });

  let previousMrr = knownMrr && knownMrr > 0 ? knownMrr : latestMovement?.newMrr || 0;
  let previousPriceId = latestMovement?.newPriceId || subscription.priceId || null;

  if (previousMrr <= 0) {
    const lastInvoice = await dbClient.invoice.findFirst({
      where: {
        integrationId,
        subscriptionPlatformId: subscription.platformId,
        status: "paid",
        calculatedMrr: { gt: 0 },
      },
      include: {
        lineItems: {
          where: {
            isSubscription: true,
            isProration: false,
          },
          orderBy: { calculatedMrr: "desc" },
        },
      },
      orderBy: [{ invoiceDate: "desc" }, { platformCreatedAt: "desc" }],
    });

    previousMrr = lastInvoice?.calculatedMrr || 0;
    previousPriceId =
      lastInvoice?.lineItems?.[0]?.priceId || lastInvoice?.priceId || previousPriceId;
  }

  if (previousMrr <= 0) {
    return null;
  }

  const dedupeKey =
    options.dedupeKey ||
    `event_churn:${integrationId}:${subscription.platformId}:${new Date(churnDate).toISOString()}`;

  return createMrrMovement({
    type: "CHURN",
    source: options.source || "event_churn",
    sourcePlatformId: options.sourcePlatformId || subscription.platformId,
    dedupeKey,
    detectedAt: new Date(),
    subscriptionId: subscription.id,
    integrationId,
    previousMrr,
    newMrr: 0,
    customerId: subscription.customerId,
    previousPriceId,
    newPriceId: null,
    churnReason: churnReason || "voluntary",
    currency: latestMovement?.currency || subscription.currency,
    date: churnDate,
    dbClient,
  });
}

module.exports = {
  calculateMrr,
  isRecurringMrrPrice,
  resolveSubscriptionPlatformId,
  processInvoiceLineItems,
  processAndSyncInvoice,
  createMovementFromInvoice,
  detectAndCreateChurnMovement,
};
