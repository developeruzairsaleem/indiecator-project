const prisma = require("../lib/prisma");

const NON_PAYING_STATUSES = new Set([
  "canceled",
  "unpaid",
  "incomplete",
  "incomplete_expired",
  "paused",
]);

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
      },
    }),
    dbClient.subscriptionStatusHistory.findMany({
      where: {
        integrationId: { in: scopedIntegrationIds },
        effectiveAt: { lte: cohortAsOf },
      },
      orderBy: [
        { subscriptionId: "asc" },
        { effectiveAt: "desc" },
        { createdAt: "desc" },
      ],
      distinct: ["subscriptionId"],
      select: {
        subscriptionId: true,
        status: true,
      },
    }),
    dbClient.subscription.findMany({
      where: {
        integrationId: { in: scopedIntegrationIds },
        createdAt: { lte: cohortAsOf },
      },
      select: {
        id: true,
        integrationId: true,
        status: true,
        createdAt: true,
        startedAt: true,
        trialStart: true,
        trialEnd: true,
        canceledAt: true,
        endedAt: true,
      },
    }),
  ]);

  const statusBySubscription = new Map(
    statusRows.map((row) => [row.subscriptionId, row.status])
  );
  const latestMovementBySubscription = new Map(
    latestMovements.map((row) => [row.subscriptionId, row])
  );

  const cohortByIntegration = new Map();

  for (const subscription of subscriptions) {
    const resolvedStatus =
      statusBySubscription.get(subscription.id) ||
      resolveSubscriptionStatusFallback(subscription, cohortAsOf);
    const latestMovement = latestMovementBySubscription.get(subscription.id);
    const movementMrr = Number(latestMovement?.newMrr || 0);

    if (movementMrr <= 0 || NON_PAYING_STATUSES.has(resolvedStatus)) {
      continue;
    }

    if (!cohortByIntegration.has(subscription.integrationId)) {
      cohortByIntegration.set(subscription.integrationId, {
        startingMrr: 0,
        subscriptionIds: new Set(),
      });
    }

    const cohort = cohortByIntegration.get(subscription.integrationId);
    cohort.startingMrr += movementMrr;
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

  for (const integrationId of scopedIntegrationIds) {
    const cohort = cohortByIntegration.get(integrationId);
    if (!cohort) continue;
    startingMrr += Number(cohort.startingMrr || 0);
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
    },
  });

  const lostMrr = lossMovements.reduce(
    (sum, movement) => sum + Math.abs(Number(movement.amount || 0)),
    0
  );

  const rate = startingMrr > 0 ? (lostMrr / startingMrr) * 100 : 0;

  return {
    churnRate: rate,
    mrrChurnRate: rate,
    startingMrr,
    lostMrr,
  };
}

module.exports = {
  calculateChurnedMrrRateForRange,
  calculateGrossMrrChurnForRange: calculateChurnedMrrRateForRange,
  loadStartingCohort,
  NON_PAYING_STATUSES,
  resolveSubscriptionStatusFallback,
};
