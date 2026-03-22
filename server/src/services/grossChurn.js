const prisma = require("../lib/prisma");
const { normalizeCurrency } = require("./currency");
const { loadSubscriptionBillabilityMap } = require("./subscription-billability");
const {
  getLatestStatusesAsOf,
  buildStatusStateMap,
} = require("./subscriptionStatusHistory");

function resolveSubscriptionStatusFallback(subscription, asOf) {
  if (subscription.endedAt && subscription.endedAt <= asOf) {
    return "canceled";
  }

  if (
    subscription.canceledAt &&
    subscription.canceledAt <= asOf &&
    subscription.status === "canceled"
  ) {
    return "canceled";
  }

  if (
    subscription.trialStart &&
    subscription.trialStart <= asOf &&
    (!subscription.trialEnd || subscription.trialEnd > asOf)
  ) {
    return "trialing";
  }

  if (
    subscription.startedAt &&
    subscription.startedAt <= asOf &&
    subscription.status === "active"
  ) {
    return "active";
  }

  return subscription.status;
}

async function loadStartingCohort(integrationIds, periodStart, dbClient = prisma) {
  const scopedIntegrationIds = Array.isArray(integrationIds)
    ? integrationIds.filter(Boolean)
    : [integrationIds].filter(Boolean);

  if (scopedIntegrationIds.length === 0) {
    return new Map();
  }

  const cohortAsOf = new Date(periodStart.getTime() - 1);

  const [latestMovements, statusRows, subscriptions] = await Promise.all([
    dbClient.mrrMovement.findMany({
      where: {
        integrationId: { in: scopedIntegrationIds },
        date: { lte: cohortAsOf },
      },
      orderBy: [
        { subscriptionId: "asc" },
        { date: "desc" },
        { createdAt: "desc" },
      ],
      distinct: ["subscriptionId"],
      select: {
        subscriptionId: true,
        integrationId: true,
        newMrr: true,
        currency: true,
      },
    }),
    getLatestStatusesAsOf(scopedIntegrationIds, cohortAsOf, dbClient),
    dbClient.subscription.findMany({
      where: {
        integrationId: { in: scopedIntegrationIds },
        createdAt: { lte: cohortAsOf },
      },
      select: {
        id: true,
        integrationId: true,
        currency: true,
        status: true,
        pauseCollectionBehavior: true,
        pauseCollectionResumesAt: true,
        createdAt: true,
        startedAt: true,
        trialStart: true,
        trialEnd: true,
        canceledAt: true,
        endedAt: true,
      },
    }),
  ]);

  const statusBySubscription = buildStatusStateMap(statusRows);
  const latestMovementBySubscription = new Map(
    latestMovements.map((row) => [row.subscriptionId, row])
  );
  const latestMrrBySubscription = new Map(
    latestMovements.map((row) => [row.subscriptionId, Number(row.newMrr || 0)])
  );
  const billabilityBySubscription = await loadSubscriptionBillabilityMap(subscriptions, {
    asOf: cohortAsOf,
    dbClient,
    ledgerMrrMap: latestMrrBySubscription,
    statusMap: statusBySubscription,
  });

  const cohortByIntegration = new Map();

  for (const subscription of subscriptions) {
    const resolvedStatusEntry = statusBySubscription.get(subscription.id);
    const resolvedStatus =
      (typeof resolvedStatusEntry === "string"
        ? resolvedStatusEntry
        : resolvedStatusEntry?.status) ||
      resolveSubscriptionStatusFallback(subscription, cohortAsOf);
    const latestMovement = latestMovementBySubscription.get(subscription.id);
    const movementMrr = Number(latestMovement?.newMrr || 0);
    const billability = billabilityBySubscription.get(subscription.id);

    if (movementMrr <= 0 || !billability?.countsTowardMrr) {
      continue;
    }

    if (!cohortByIntegration.has(subscription.integrationId)) {
      cohortByIntegration.set(subscription.integrationId, {
        startingMrr: 0,
        startingMrrByCurrency: new Map(),
        subscriptionIds: new Set(),
      });
    }

    const cohort = cohortByIntegration.get(subscription.integrationId);
    cohort.startingMrr += movementMrr;
    const movementCurrency = normalizeCurrency(
      latestMovement?.currency || subscription.currency || "USD"
    );
    cohort.startingMrrByCurrency.set(
      movementCurrency,
      (cohort.startingMrrByCurrency.get(movementCurrency) || 0) + movementMrr
    );
    cohort.subscriptionIds.add(subscription.id);
  }

  return cohortByIntegration;
}

/**
 * Calculate cancellation-only MRR churn rate for a selected period.
 *
 * Numerator:
 * - MRR lost from CHURN movements only, limited to subscriptions that were part
 *   of the starting cohort at period start.
 *
 * Denominator:
 * - MRR at the start of the period for that starting cohort.
 *
 * Contractions are intentionally excluded from the numerator. They may still be
 * reflected in the reconstructed starting MRR baseline elsewhere when reversing
 * movement math, but they are not counted as churn loss.
 */
async function calculateChurnedMrrRateForRange(
  integrationIds,
  periodStart,
  periodEnd,
  dbClient = prisma,
  options = {}
) {
  const movementTypes =
    Array.isArray(options.movementTypes) && options.movementTypes.length > 0
      ? options.movementTypes
      : ["CHURN"];

  const scopedIntegrationIds = Array.isArray(integrationIds)
    ? integrationIds.filter(Boolean)
    : [integrationIds].filter(Boolean);

  if (scopedIntegrationIds.length === 0) {
    return {
      churnRate: 0,
      mrrChurnRate: 0,
      startingMrr: 0,
      lostMrr: 0,
    };
  }

  const cohortByIntegration = await loadStartingCohort(
    scopedIntegrationIds,
    periodStart,
    dbClient
  );

  const cohortSubscriptionIds = [];
  let startingMrr = 0;
  const startingMrrByCurrency = new Map();

  for (const integrationId of scopedIntegrationIds) {
    const cohort = cohortByIntegration.get(integrationId);
    if (!cohort) continue;
    startingMrr += Number(cohort.startingMrr || 0);
    for (const [currency, amount] of cohort.startingMrrByCurrency.entries()) {
      startingMrrByCurrency.set(
        currency,
        (startingMrrByCurrency.get(currency) || 0) + Number(amount || 0)
      );
    }
    for (const subscriptionId of cohort.subscriptionIds) {
      cohortSubscriptionIds.push(subscriptionId);
    }
  }

  if (startingMrr <= 0 || cohortSubscriptionIds.length === 0) {
    return {
      churnRate: 0,
      mrrChurnRate: 0,
      startingMrr,
      lostMrr: 0,
      startingMrrByCurrency: Object.fromEntries(startingMrrByCurrency),
      lostMrrByCurrency: {},
    };
  }

  const lossMovements = await dbClient.mrrMovement.findMany({
    where: {
      integrationId: { in: scopedIntegrationIds },
      subscriptionId: { in: cohortSubscriptionIds },
      type: { in: movementTypes },
      date: { gte: periodStart, lte: periodEnd },
    },
    select: {
      amount: true,
      currency: true,
      date: true,
    },
  });

  const lossEvents = [];
  const lostMrrByCurrency = new Map();
  const lostMrr = lossMovements.reduce((sum, movement) => {
    const amount = Math.abs(Number(movement.amount || 0));
    const currency = normalizeCurrency(movement.currency || "USD");
    lossEvents.push({
      amount,
      currency,
      date: movement.date,
    });
    lostMrrByCurrency.set(
      currency,
      (lostMrrByCurrency.get(currency) || 0) + amount
    );
    return sum + amount;
  }, 0);

  const rate = startingMrr > 0 ? (lostMrr / startingMrr) * 100 : 0;

  return {
    churnRate: rate,
    mrrChurnRate: rate,
    startingMrr,
    lostMrr,
    startingMrrByCurrency: Object.fromEntries(startingMrrByCurrency),
    lostMrrByCurrency: Object.fromEntries(lostMrrByCurrency),
    lossEvents,
  };
}

module.exports = {
  calculateChurnedMrrRateForRange,
  calculateGrossMrrChurnForRange: calculateChurnedMrrRateForRange,
  loadStartingCohort,
  resolveSubscriptionStatusFallback,
};
