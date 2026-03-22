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
const BILLING_SUSPENDED_BEHAVIORS = new Set(["keep_as_draft"]);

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

function buildBillingStateDedupeKey(
  integrationId,
  subscriptionPlatformId,
  action,
  effectiveAt
) {
  const date = toDate(effectiveAt) || new Date();
  return `billing:${integrationId}:${subscriptionPlatformId}:${action}:${date.toISOString()}`;
}

function normalizePauseBehavior(value) {
  if (!value) return null;
  return String(value).toLowerCase();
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
  const lifecycleState = new Map();
  const suspendedState = new Map();

  if (!startDate) {
    return {
      subscriptionState,
      customerTotals,
      customerEverPositive,
      lifecycleState,
      suspendedState,
    };
  }

  const latestRows = await dbClient.$queryRaw`
    SELECT DISTINCT ON (m."subscriptionId")
      m."subscriptionId",
      m.type,
      m."previousMrr",
      m."newMrr",
      m.currency,
      m."previousPriceId",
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
    if (row.type === "BILLING_SUSPENDED" && Number(row.previousMrr || 0) > 0) {
      suspendedState.set(row.subscriptionId, {
        customerId: row.customerId,
        mrr: Number(row.previousMrr || 0),
        currency: row.currency || null,
        priceId: row.previousPriceId || row.newPriceId || null,
      });
    }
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

  const priorLifecycleRows = await dbClient.$queryRaw`
    SELECT DISTINCT ON (h."subscriptionId")
      h."subscriptionId",
      h.status,
      h."pauseCollectionBehavior",
      h."pauseCollectionResumesAt"
    FROM "SubscriptionStatusHistory" h
    WHERE h."integrationId" = ${integrationId}
      AND h."effectiveAt" < ${startDate}
    ORDER BY h."subscriptionId", h."effectiveAt" DESC, h."createdAt" DESC
  `;

  for (const row of priorLifecycleRows) {
    lifecycleState.set(row.subscriptionId, {
      status: row.status,
      pauseCollectionBehavior: normalizePauseBehavior(row.pauseCollectionBehavior),
      pauseCollectionResumesAt: toDate(row.pauseCollectionResumesAt),
    });
  }

  return {
    subscriptionState,
    customerTotals,
    customerEverPositive,
    lifecycleState,
    suspendedState,
  };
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

async function collectSyntheticBillingSuspensionEvents(
  subscriptions,
  startDate,
  existingPauseRowsBySubscription,
  dbClient
) {
  const candidates = subscriptions.filter((subscription) =>
    BILLING_SUSPENDED_BEHAVIORS.has(
      normalizePauseBehavior(subscription.pauseCollectionBehavior)
    )
  );

  if (!candidates.length) {
    return [];
  }

  const subscriptionPlatformIds = candidates.map((subscription) => subscription.platformId);
  const rows = await dbClient.invoice.findMany({
    where: {
      integrationId: candidates[0].integrationId,
      subscriptionPlatformId: { in: subscriptionPlatformIds },
      status: "draft",
      billingReason: {
        in: ["subscription_create", "subscription_cycle", "subscription_update"],
      },
    },
    include: {
      lineItems: {
        where: { isSubscription: true, isProration: false },
        orderBy: { calculatedMrr: "desc" },
      },
    },
    orderBy: [{ periodStart: "asc" }, { invoiceDate: "asc" }, { platformCreatedAt: "asc" }, { createdAt: "asc" }],
  });

  const invoicesBySubscription = new Map();
  for (const row of rows) {
    if (!row.subscriptionPlatformId) continue;
    if (!invoicesBySubscription.has(row.subscriptionPlatformId)) {
      invoicesBySubscription.set(row.subscriptionPlatformId, []);
    }
    invoicesBySubscription.get(row.subscriptionPlatformId).push(row);
  }

  const events = [];
  for (const subscription of candidates) {
    if (existingPauseRowsBySubscription.has(subscription.id)) {
      continue;
    }

    const invoices = invoicesBySubscription.get(subscription.platformId) || [];
    if (!invoices.length) continue;

    let sawNonDraft = false;
    let evidenceInvoice = null;
    for (const invoice of invoices) {
      if (invoice.status !== "draft") {
        sawNonDraft = true;
        continue;
      }
      if (sawNonDraft) {
        evidenceInvoice = invoice;
        break;
      }
      if (!evidenceInvoice) {
        evidenceInvoice = invoice;
      }
    }

    if (!evidenceInvoice) continue;

    const effectiveDate = getInvoiceEffectiveDate(evidenceInvoice);
    if (startDate && effectiveDate < startDate) {
      continue;
    }

    events.push({
      kind: "lifecycle",
      id: `synthetic-billing:${subscription.platformId}:${effectiveDate.toISOString()}`,
      subscriptionId: subscription.id,
      subscriptionPlatformId: subscription.platformId,
      customerId: subscription.customerId,
      status: subscription.status,
      pauseCollectionBehavior: normalizePauseBehavior(
        subscription.pauseCollectionBehavior
      ),
      pauseCollectionResumesAt: toDate(subscription.pauseCollectionResumesAt),
      effectiveDate,
      createdAt:
        toDate(evidenceInvoice.platformCreatedAt) ||
        toDate(evidenceInvoice.createdAt) ||
        effectiveDate,
      source: "billing_state",
      previousPriceHint: subscription.priceId || null,
      currency: subscription.currency || null,
      dedupeKey: buildBillingStateDedupeKey(
        subscription.integrationId,
        subscription.platformId,
        "suspend",
        effectiveDate
      ),
      reason: "Billing suspended (keep_as_draft)",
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
      pauseCollectionBehavior: true,
      pauseCollectionResumesAt: true,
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

  const lifecycleRows = await dbClient.subscriptionStatusHistory.findMany({
    where: {
      integrationId,
      ...(startDate ? { effectiveAt: { gte: startDate } } : {}),
    },
    orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }],
  });

  const terminalRowsBySubscription = new Map();
  const pauseRowsBySubscription = new Map();
  const lifecycleEvents = [];
  for (const row of lifecycleRows) {
    if (TERMINAL_MRR_ZERO_STATUSES.has(row.status)) {
      terminalRowsBySubscription.set(row.subscriptionId, true);
    }
    if (normalizePauseBehavior(row.pauseCollectionBehavior)) {
      pauseRowsBySubscription.set(row.subscriptionId, true);
    }
    const subscription = subscriptionsById.get(row.subscriptionId);
    if (!subscription) continue;

    lifecycleEvents.push({
      kind: "lifecycle",
      id: row.id,
      subscriptionId: row.subscriptionId,
      subscriptionPlatformId: subscription.platformId,
      customerId: subscription.customerId,
      status: row.status,
      pauseCollectionBehavior: normalizePauseBehavior(row.pauseCollectionBehavior),
      pauseCollectionResumesAt: toDate(row.pauseCollectionResumesAt),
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
        normalizePauseBehavior(row.pauseCollectionBehavior) === "keep_as_draft"
          ? "Billing suspended (keep_as_draft)"
          : row.status === "canceled"
            ? "Subscription canceled"
            : `Subscription became ${row.status}`,
    });
  }

  const syntheticTerminalEvents = collectSyntheticTerminalEvents(
    subscriptions,
    startDate,
    terminalRowsBySubscription
  );
  const syntheticBillingSuspensionEvents =
    await collectSyntheticBillingSuspensionEvents(
      subscriptions,
      startDate,
      pauseRowsBySubscription,
      dbClient
    );

  const events = [
    ...invoiceEvents,
    ...lifecycleEvents,
    ...syntheticTerminalEvents,
    ...syntheticBillingSuspensionEvents,
  ];
  events.sort((a, b) => {
    const effectiveDiff = getDateValue(a.effectiveDate) - getDateValue(b.effectiveDate);
    if (effectiveDiff !== 0) return effectiveDiff;

    // Process lifecycle drops/resumes before invoice events when Stripe timestamps collapse.
    if (a.kind !== b.kind) {
      return a.kind === "lifecycle" ? -1 : 1;
    }

    const createdDiff = getDateValue(a.createdAt) - getDateValue(b.createdAt);
    if (createdDiff !== 0) return createdDiff;

    return String(a.id || "").localeCompare(String(b.id || ""));
  });

  return { events, subscriptionsById };
}

async function applyInvoiceEvent(event, context) {
  const {
    integrationId,
    dbClient,
    subscriptionState,
    customerTotals,
    customerEverPositive,
    suspendedState,
  } =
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
  const suspendedSnapshot = suspendedState.get(subscription.id) || null;
  const movementType =
    previousMrr === 0 && currentMrr > 0 && suspendedSnapshot
      ? "BILLING_RESUMED"
      : classifyCustomerDelta(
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
  if (movementType === "BILLING_RESUMED") {
    suspendedState.delete(subscription.id);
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
      movementType === "NEW" || movementType === "REACTIVATION" || movementType === "BILLING_RESUMED"
        ? null
        : previousPriceId,
    newPriceId:
      movementType === "CHURN"
        ? null
        : currentPriceId ||
          suspendedSnapshot?.priceId ||
          previousPriceId ||
          null,
    currency: currency || previousState.currency || subscription.currency || null,
    date: effectiveDate,
    dbClient,
    amountOverride: nextCustomerMrr - previousCustomerMrr,
    reasonOverride:
      movementType === "BILLING_RESUMED" ? "Billing resumed" : null,
  });
}

async function applyLifecycleEvent(event, context) {
  const {
    integrationId,
    dbClient,
    subscriptionState,
    customerTotals,
    lifecycleState,
    suspendedState,
  } = context;
  const {
    subscriptionId,
    subscriptionPlatformId,
    customerId,
    status,
    pauseCollectionBehavior = null,
    pauseCollectionResumesAt = null,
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

  const previousLifecycle = lifecycleState.get(localSubscriptionId) || {
    status: null,
    pauseCollectionBehavior: null,
    pauseCollectionResumesAt: null,
  };
  const normalizedPauseBehavior = normalizePauseBehavior(pauseCollectionBehavior);

  const previousState = subscriptionState.get(localSubscriptionId) || {
    customerId: localCustomerId,
    mrr: 0,
    currency: resolvedCurrency || null,
    priceId: fallbackPriceId,
  };
  const previousMrr = Number(previousState.mrr || 0);

  if (
    previousLifecycle.pauseCollectionBehavior !== "keep_as_draft" &&
    normalizedPauseBehavior === "keep_as_draft"
  ) {
    if (previousMrr <= 0) {
      suspendedState.set(localSubscriptionId, {
        customerId: localCustomerId,
        mrr: 0,
        currency: previousState.currency || resolvedCurrency || null,
        priceId: previousState.priceId || fallbackPriceId || null,
      });
    } else {
      const previousCustomerMrr = customerTotals.get(localCustomerId) || 0;
      const nextCustomerMrr = Math.max(previousCustomerMrr - previousMrr, 0);

      subscriptionState.set(localSubscriptionId, {
        customerId: localCustomerId,
        mrr: 0,
        currency: previousState.currency || resolvedCurrency || null,
        priceId: previousState.priceId || fallbackPriceId || null,
      });
      customerTotals.set(localCustomerId, nextCustomerMrr);
      suspendedState.set(localSubscriptionId, {
        customerId: localCustomerId,
        mrr: previousMrr,
        currency: previousState.currency || resolvedCurrency || null,
        priceId: previousState.priceId || fallbackPriceId || null,
      });
      lifecycleState.set(localSubscriptionId, {
        status,
        pauseCollectionBehavior: normalizedPauseBehavior,
        pauseCollectionResumesAt: toDate(pauseCollectionResumesAt),
      });

      return createMrrMovement({
        type: "BILLING_SUSPENDED",
        source: event.source || "billing_state",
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
        currency: previousState.currency || resolvedCurrency || null,
        date: effectiveDate,
        dbClient,
        amountOverride: nextCustomerMrr - previousCustomerMrr,
        reasonOverride: reason || "Billing suspended (keep_as_draft)",
      });
    }
  }

  if (
    previousLifecycle.pauseCollectionBehavior === "keep_as_draft" &&
    normalizedPauseBehavior !== "keep_as_draft"
  ) {
    const suspendedSnapshot = suspendedState.get(localSubscriptionId) || null;
    const resumedMrr = Number(suspendedSnapshot?.mrr || 0);

    if (resumedMrr > 0) {
      const previousCustomerMrr = customerTotals.get(localCustomerId) || 0;
      const nextCustomerMrr = previousCustomerMrr + resumedMrr;

      subscriptionState.set(localSubscriptionId, {
        customerId: localCustomerId,
        mrr: resumedMrr,
        currency:
          suspendedSnapshot?.currency ||
          previousState.currency ||
          resolvedCurrency ||
          null,
        priceId:
          suspendedSnapshot?.priceId ||
          previousState.priceId ||
          fallbackPriceId ||
          null,
      });
      customerTotals.set(localCustomerId, nextCustomerMrr);
      suspendedState.delete(localSubscriptionId);
      lifecycleState.set(localSubscriptionId, {
        status,
        pauseCollectionBehavior: normalizedPauseBehavior,
        pauseCollectionResumesAt: toDate(pauseCollectionResumesAt),
      });

      return createMrrMovement({
        type: "BILLING_RESUMED",
        source: event.source || "billing_state",
        sourcePlatformId: subscriptionPlatformId || status,
        dedupeKey,
        detectedAt: new Date(),
        subscriptionId: localSubscriptionId,
        integrationId,
        previousMrr: 0,
        newMrr: resumedMrr,
        customerId: localCustomerId,
        previousPriceId: null,
        newPriceId:
          suspendedSnapshot?.priceId ||
          previousState.priceId ||
          fallbackPriceId ||
          null,
        currency:
          suspendedSnapshot?.currency ||
          previousState.currency ||
          resolvedCurrency ||
          null,
        date: effectiveDate,
        dbClient,
        amountOverride: nextCustomerMrr - previousCustomerMrr,
        reasonOverride: reason || "Billing resumed",
      });
    }
  }

  if (!TERMINAL_MRR_ZERO_STATUSES.has(status)) {
    lifecycleState.set(localSubscriptionId, {
      status,
      pauseCollectionBehavior: normalizedPauseBehavior,
      pauseCollectionResumesAt: toDate(pauseCollectionResumesAt),
    });
    return null;
  }

  if (previousMrr <= 0) {
    lifecycleState.set(localSubscriptionId, {
      status,
      pauseCollectionBehavior: normalizedPauseBehavior,
      pauseCollectionResumesAt: toDate(pauseCollectionResumesAt),
    });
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
  lifecycleState.set(localSubscriptionId, {
    status,
    pauseCollectionBehavior: normalizedPauseBehavior,
    pauseCollectionResumesAt: toDate(pauseCollectionResumesAt),
  });
  suspendedState.delete(localSubscriptionId);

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
    churnReason:
      movementType === "CHURN"
        ? status === "unpaid"
          ? "involuntary_unpaid"
          : "voluntary"
        : null,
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

  const {
    subscriptionState,
    customerTotals,
    customerEverPositive,
    lifecycleState,
    suspendedState,
  } = await loadInitialState(integrationId, startDate, dbClient);
  const { events } = await loadEvents(integrationId, startDate, dbClient);
  const summary = buildRebuildSummary();
  const context = {
    integrationId,
    dbClient,
    subscriptionState,
    customerTotals,
    customerEverPositive,
    lifecycleState,
    suspendedState,
  };

  for (const event of events) {
    const movement =
      event.kind === "invoice"
        ? await applyInvoiceEvent(event, context)
        : await applyLifecycleEvent(event, context);
    incrementSummary(summary, movement);
  }

  return summary;
}

module.exports = {
  rebuildMrrLedger,
  TERMINAL_MRR_ZERO_STATUSES,
  classifyCustomerDelta,
};
