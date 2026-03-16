const prisma = require("../lib/prisma");
const { createMrrMovement } = require("./mrrMovement");
const {
  getInvoiceEffectiveDate,
  getCurrentInvoiceMrr,
  getCurrentInvoicePriceId,
} = require("./invoiceLedger");

const TERMINAL_MRR_ZERO_STATUSES = new Set([
  "canceled",
  "unpaid",
  "incomplete_expired",
  "paused",
]);

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getDateValue(value) {
  const date = toDate(value);
  return date ? date.getTime() : Number.MAX_SAFE_INTEGER;
}

function buildTerminalDedupeKey(integrationId, subscriptionPlatformId, status, effectiveAt) {
  const date = toDate(effectiveAt) || new Date();
  return `terminal:${integrationId}:${subscriptionPlatformId}:${status}:${date.toISOString()}`;
}

function classifyCustomerDelta(customerId, previousTotal, nextTotal, customerEverPositive) {
  if (nextTotal === previousTotal) return null;
  if (previousTotal === 0 && nextTotal > 0) {
    return customerEverPositive.has(customerId) ? "REACTIVATION" : "NEW";
  }
  if (previousTotal > 0 && nextTotal === 0) {
    return "CHURN";
  }
  if (nextTotal > previousTotal) {
    return "EXPANSION";
  }
  if (nextTotal < previousTotal) {
    return "CONTRACTION";
  }
  return null;
}

function buildRebuildSummary() {
  return {
    totalMovements: 0,
    newCount: 0,
    reactivationCount: 0,
    expansionCount: 0,
    contractionCount: 0,
    churnCount: 0,
    earliestImpactedDate: null,
  };
}

function incrementSummary(summary, movement) {
  if (!movement) return;
  summary.totalMovements += 1;
  summary.earliestImpactedDate =
    !summary.earliestImpactedDate || movement.date < summary.earliestImpactedDate
      ? movement.date
      : summary.earliestImpactedDate;

  switch (movement.type) {
    case "NEW":
      summary.newCount += 1;
      break;
    case "REACTIVATION":
      summary.reactivationCount += 1;
      break;
    case "EXPANSION":
      summary.expansionCount += 1;
      break;
    case "CONTRACTION":
      summary.contractionCount += 1;
      break;
    case "CHURN":
      summary.churnCount += 1;
      break;
    default:
      break;
  }
}

async function loadInitialState(integrationId, startDate, dbClient) {
  const subscriptionState = new Map();
  const customerTotals = new Map();
  const customerEverPositive = new Set();

  if (!startDate) {
    return { subscriptionState, customerTotals, customerEverPositive };
  }

  const latestRows = await dbClient.$queryRaw`
    SELECT DISTINCT ON (m."subscriptionId")
      m."subscriptionId",
      m."newMrr",
      m.currency,
      m."newPriceId",
      s."customerId"
    FROM "MrrMovement" m
    INNER JOIN "Subscription" s ON s.id = m."subscriptionId"
    WHERE m."integrationId" = ${integrationId}
      AND m."date" < ${startDate}
    ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
  `;

  for (const row of latestRows) {
    const mrr = Number(row.newMrr || 0);
    subscriptionState.set(row.subscriptionId, {
      customerId: row.customerId,
      mrr,
      currency: row.currency || null,
      priceId: row.newPriceId || null,
    });
    if (mrr > 0) {
      customerTotals.set(
        row.customerId,
        (customerTotals.get(row.customerId) || 0) + mrr
      );
    }
  }

  const priorCustomers = await dbClient.$queryRaw`
    SELECT DISTINCT s."customerId"
    FROM "MrrMovement" m
    INNER JOIN "Subscription" s ON s.id = m."subscriptionId"
    WHERE m."integrationId" = ${integrationId}
      AND m."date" < ${startDate}
  `;

  for (const row of priorCustomers) {
    if (row.customerId) {
      customerEverPositive.add(row.customerId);
    }
  }

  return { subscriptionState, customerTotals, customerEverPositive };
}

function buildSubscriptionMap(subscriptions) {
  const byId = new Map();
  for (const subscription of subscriptions) {
    byId.set(subscription.id, subscription);
  }
  return byId;
}

function collectSyntheticTerminalEvents(subscriptions, startDate, existingRowsBySubscription) {
  const events = [];

  for (const subscription of subscriptions) {
    if (!TERMINAL_MRR_ZERO_STATUSES.has(subscription.status)) {
      continue;
    }

    const hasTerminalHistory = existingRowsBySubscription.has(subscription.id);
    if (hasTerminalHistory) continue;

    const effectiveAt =
      toDate(subscription.endedAt) ||
      toDate(subscription.canceledAt) ||
      null;

    if (!effectiveAt) continue;
    if (startDate && effectiveAt < startDate) continue;

    events.push({
      kind: "terminal",
      id: `synthetic:${subscription.platformId}:${subscription.status}`,
      subscriptionId: subscription.id,
      subscriptionPlatformId: subscription.platformId,
      customerId: subscription.customerId,
      status: subscription.status,
      effectiveDate: effectiveAt,
      createdAt: effectiveAt,
      source: "status",
      previousPriceHint: subscription.priceId || null,
      currency: subscription.currency || null,
      dedupeKey: buildTerminalDedupeKey(
        subscription.integrationId,
        subscription.platformId,
        subscription.status,
        effectiveAt
      ),
      reason:
        subscription.status === "canceled"
          ? "Subscription canceled"
          : `Subscription became ${subscription.status}`,
    });
  }

  return events;
}

async function loadEvents(integrationId, startDate, dbClient) {
  const subscriptions = await dbClient.subscription.findMany({
    where: { integrationId },
    select: {
      id: true,
      integrationId: true,
      platformId: true,
      customerId: true,
      status: true,
      currency: true,
      priceId: true,
      canceledAt: true,
      endedAt: true,
    },
  });
  const subscriptionsById = buildSubscriptionMap(subscriptions);

  const invoices = await dbClient.invoice.findMany({
    where: {
      integrationId,
      status: "paid",
      subscriptionPlatformId: { not: null },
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
  });

  const invoiceEvents = [];
  for (const invoice of invoices) {
    const effectiveDate = getInvoiceEffectiveDate(invoice);
    if (startDate && effectiveDate < startDate) continue;
    invoiceEvents.push({
      kind: "invoice",
      id: invoice.id,
      invoice,
      subscriptionPlatformId: invoice.subscriptionPlatformId,
      currency: invoice.currency || null,
      effectiveDate,
      createdAt: toDate(invoice.platformCreatedAt) || toDate(invoice.createdAt) || effectiveDate,
      dedupeKey: `invoice:${integrationId}:${invoice.platformId}:${invoice.subscriptionPlatformId}`,
    });
  }

  const terminalRows = await dbClient.subscriptionStatusHistory.findMany({
    where: {
      integrationId,
      status: { in: Array.from(TERMINAL_MRR_ZERO_STATUSES) },
      ...(startDate ? { effectiveAt: { gte: startDate } } : {}),
    },
    orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }],
  });

  const terminalRowsBySubscription = new Map();
  const terminalEvents = [];
  for (const row of terminalRows) {
    terminalRowsBySubscription.set(row.subscriptionId, true);
    const subscription = subscriptionsById.get(row.subscriptionId);
    if (!subscription) continue;

    terminalEvents.push({
      kind: "terminal",
      id: row.id,
      subscriptionId: row.subscriptionId,
      subscriptionPlatformId: subscription.platformId,
      customerId: subscription.customerId,
      status: row.status,
      effectiveDate: row.effectiveAt,
      createdAt: row.createdAt || row.effectiveAt,
      source: row.source || "status",
      previousPriceHint: subscription.priceId || null,
      currency: subscription.currency || null,
      dedupeKey:
        row.dedupeKey ||
        buildTerminalDedupeKey(
          integrationId,
          subscription.platformId,
          row.status,
          row.effectiveAt
        ),
      reason:
        row.status === "canceled"
          ? "Subscription canceled"
          : `Subscription became ${row.status}`,
    });
  }

  const syntheticTerminalEvents = collectSyntheticTerminalEvents(
    subscriptions,
    startDate,
    terminalRowsBySubscription
  );

  const events = [...invoiceEvents, ...terminalEvents, ...syntheticTerminalEvents];
  events.sort((a, b) => {
    const effectiveDiff = getDateValue(a.effectiveDate) - getDateValue(b.effectiveDate);
    if (effectiveDiff !== 0) return effectiveDiff;

    // Process terminal drops before invoice reactivations when Stripe timestamps collapse.
    if (a.kind !== b.kind) {
      return a.kind === "terminal" ? -1 : 1;
    }

    const createdDiff = getDateValue(a.createdAt) - getDateValue(b.createdAt);
    if (createdDiff !== 0) return createdDiff;

    return String(a.id || "").localeCompare(String(b.id || ""));
  });

  return { events, subscriptionsById };
}

async function applyInvoiceEvent(event, context) {
  const { integrationId, dbClient, subscriptionState, customerTotals, customerEverPositive } =
    context;
  const { invoice, subscriptionPlatformId, effectiveDate, dedupeKey, currency } = event;

  const subscription = await dbClient.subscription.findUnique({
    where: {
      platformId_integrationId: {
        platformId: subscriptionPlatformId,
        integrationId,
      },
    },
    select: {
      id: true,
      customerId: true,
      currency: true,
      priceId: true,
    },
  });

  if (!subscription) return null;

  const currentMrr = getCurrentInvoiceMrr(invoice);
  const currentPriceId = getCurrentInvoicePriceId(invoice);
  const previousState = subscriptionState.get(subscription.id) || {
    customerId: subscription.customerId,
    mrr: 0,
    currency: currency || subscription.currency || null,
    priceId: subscription.priceId || null,
  };

  const previousMrr = previousState.mrr || 0;
  const previousPriceId = previousState.priceId || subscription.priceId || null;
  const customerId = subscription.customerId;
  const previousCustomerMrr = customerTotals.get(customerId) || 0;
  const nextCustomerMrr = previousCustomerMrr - previousMrr + currentMrr;
  const movementType = classifyCustomerDelta(
    customerId,
    previousCustomerMrr,
    nextCustomerMrr,
    customerEverPositive
  );

  subscriptionState.set(subscription.id, {
    customerId,
    mrr: currentMrr,
    currency: currency || previousState.currency || subscription.currency || null,
    priceId: currentPriceId || previousPriceId || null,
  });
  customerTotals.set(customerId, nextCustomerMrr);
  if (nextCustomerMrr > 0) {
    customerEverPositive.add(customerId);
  }

  if (!movementType) {
    return null;
  }

  return createMrrMovement({
    type: movementType,
    source: "invoice",
    sourcePlatformId: invoice.platformId,
    dedupeKey,
    detectedAt: new Date(),
    subscriptionId: subscription.id,
    integrationId,
    previousMrr,
    newMrr: currentMrr,
    customerId,
    previousPriceId:
      movementType === "NEW" || movementType === "REACTIVATION"
        ? null
        : previousPriceId,
    newPriceId:
      movementType === "CHURN" ? null : currentPriceId || previousPriceId || null,
    currency: currency || previousState.currency || subscription.currency || null,
    date: effectiveDate,
    dbClient,
    amountOverride: nextCustomerMrr - previousCustomerMrr,
  });
}

async function applyTerminalEvent(event, context) {
  const { integrationId, dbClient, subscriptionState, customerTotals } = context;
  const {
    subscriptionId,
    subscriptionPlatformId,
    customerId,
    status,
    effectiveDate,
    dedupeKey,
    previousPriceHint,
    currency: eventCurrency = null,
    reason,
  } = event;

  let localSubscriptionId = subscriptionId;
  let localCustomerId = customerId;
  let resolvedCurrency = eventCurrency;
  let fallbackPriceId = previousPriceHint || null;

  if (!localSubscriptionId) {
    const subscription = await dbClient.subscription.findUnique({
      where: {
        platformId_integrationId: {
          platformId: subscriptionPlatformId,
          integrationId,
        },
      },
      select: {
        id: true,
        customerId: true,
        currency: true,
        priceId: true,
      },
    });

    if (!subscription) return null;
    localSubscriptionId = subscription.id;
    localCustomerId = subscription.customerId;
    resolvedCurrency = subscription.currency || resolvedCurrency;
    fallbackPriceId = subscription.priceId || fallbackPriceId;
  }

  const previousState = subscriptionState.get(localSubscriptionId) || {
    customerId: localCustomerId,
    mrr: 0,
    currency: resolvedCurrency || null,
    priceId: fallbackPriceId,
  };
  const previousMrr = previousState.mrr || 0;
  if (previousMrr <= 0) {
    subscriptionState.set(localSubscriptionId, {
      customerId: localCustomerId,
      mrr: 0,
      currency: previousState.currency || resolvedCurrency || null,
      priceId: previousState.priceId || fallbackPriceId || null,
    });
    return null;
  }

  const previousCustomerMrr = customerTotals.get(localCustomerId) || 0;
  const nextCustomerMrr = Math.max(previousCustomerMrr - previousMrr, 0);

  subscriptionState.set(localSubscriptionId, {
    customerId: localCustomerId,
    mrr: 0,
    currency: previousState.currency || resolvedCurrency || null,
    priceId: previousState.priceId || fallbackPriceId || null,
  });
  customerTotals.set(localCustomerId, nextCustomerMrr);

  const movementType =
    nextCustomerMrr === 0
      ? "CHURN"
      : "CONTRACTION";

  return createMrrMovement({
    type: movementType,
    source: "status",
    sourcePlatformId: subscriptionPlatformId || status,
    dedupeKey,
    detectedAt: new Date(),
    subscriptionId: localSubscriptionId,
    integrationId,
    previousMrr,
    newMrr: 0,
    customerId: localCustomerId,
    previousPriceId: previousState.priceId || fallbackPriceId || null,
    newPriceId: null,
    churnReason: movementType === "CHURN" ? "voluntary" : null,
    currency: previousState.currency || resolvedCurrency || null,
    date: effectiveDate,
    dbClient,
    amountOverride: nextCustomerMrr - previousCustomerMrr,
    reasonOverride:
      movementType === "CHURN"
        ? reason || "Subscription canceled"
        : reason || "Subscription ended while customer retained other active MRR",
  });
}

async function rebuildMrrLedger(integrationId, options = {}) {
  const dbClient = options.dbClient || prisma;
  const startDate = toDate(options.startDate);

  if (startDate) {
    await dbClient.mrrMovement.deleteMany({
      where: {
        integrationId,
        date: { gte: startDate },
      },
    });
  } else {
    await dbClient.mrrMovement.deleteMany({ where: { integrationId } });
  }

  const { subscriptionState, customerTotals, customerEverPositive } =
    await loadInitialState(integrationId, startDate, dbClient);
  const { events } = await loadEvents(integrationId, startDate, dbClient);
  const summary = buildRebuildSummary();
  const context = {
    integrationId,
    dbClient,
    subscriptionState,
    customerTotals,
    customerEverPositive,
  };

  for (const event of events) {
    const movement =
      event.kind === "invoice"
        ? await applyInvoiceEvent(event, context)
        : await applyTerminalEvent(event, context);
    incrementSummary(summary, movement);
  }

  return summary;
}

module.exports = {
  rebuildMrrLedger,
  TERMINAL_MRR_ZERO_STATUSES,
  classifyCustomerDelta,
};
