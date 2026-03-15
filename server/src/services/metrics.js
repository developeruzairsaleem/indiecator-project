/**
 * Metrics Service
 *
 * Calculates and stores daily snapshots of business metrics.
 *
 * KEY CONCEPTS:
 * - MRR (Monthly Recurring Revenue) = sum of all active subscriptions normalized to monthly
 * - Revenue = actual money from charges (real cash flow)
 * - These are DIFFERENT: MRR is theoretical, Revenue is actual
 *
 * CALCULATION RULES:
 * - MRR from MrrMovements (point-in-time accurate historical calculation)
 * - Revenue from CHARGES where status = 'succeeded' and isRefund = false
 * - Refunds from CHARGES where isRefund = true
 *
 * HISTORICAL MRR CALCULATION:
 * We use MrrMovement records to calculate historical MRR accurately.
 * For any given date, we find the latest movement for each subscription
 * as of that date and sum up newMrr values (where newMrr > 0 means active).
 * This correctly handles subscriptions that have since been canceled.
 */

const prisma = require("../lib/prisma");
const { subDays } = require("date-fns");
const { aggregateMovements } = require("./mrrMovement");
const { calculateChurnedMrrRateForRange } = require("./grossChurn");

const RETRYABLE_PRISMA_ERROR_CODES = new Set(["P1001", "P1017", "P2024"]);

function isRetryablePrismaError(error) {
  if (!error) return false;
  if (RETRYABLE_PRISMA_ERROR_CODES.has(error.code)) return true;

  const message = String(error.message || "");
  return (
    message.includes("MaxClientsInSessionMode") ||
    message.includes("max clients reached") ||
    message.includes("Server has closed the connection") ||
    message.includes("Timed out fetching a new connection from the connection pool")
  );
}

async function runWithTransientRetry(taskName, task, options = {}) {
  const maxAttempts = options.maxAttempts || 5;
  const baseDelayMs = options.baseDelayMs || 500;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await task();
    } catch (error) {
      const shouldRetry =
        isRetryablePrismaError(error) && attempt < maxAttempts;

      if (!shouldRetry) {
        throw error;
      }

      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      console.warn(
        `[Metrics] ${taskName} transient DB error (attempt ${attempt}/${maxAttempts}): ${error.code || error.message}. Retrying in ${delayMs}ms...`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

/**
 * Get UTC start of day
 */
function getUtcStartOfDay(date) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/**
 * Get UTC end of day
 */
function getUtcEndOfDay(date) {
  const d = new Date(date);
  d.setUTCHours(23, 59, 59, 999);
  return d;
}

async function resolveHistoryStartDate(integrationId, options = {}) {
  const { startDate = null, daysBack = null } = options;

  if (startDate) {
    return getUtcStartOfDay(startDate);
  }

  if (typeof daysBack === "number") {
    return getUtcStartOfDay(subDays(new Date(), daysBack));
  }

  const [movement, invoice, charge, statusHistory, subscription] = await Promise.all([
    prisma.mrrMovement.aggregate({
      where: { integrationId },
      _min: { date: true },
    }),
    prisma.invoice.aggregate({
      where: { integrationId },
      _min: {
        periodStart: true,
        paidAt: true,
        platformCreatedAt: true,
        invoiceDate: true,
        createdAt: true,
      },
    }),
    prisma.charge.aggregate({
      where: { integrationId },
      _min: { chargeDate: true },
    }),
    prisma.subscriptionStatusHistory.aggregate({
      where: { integrationId },
      _min: { effectiveAt: true },
    }),
    prisma.subscription.aggregate({
      where: { integrationId },
      _min: {
        trialStart: true,
        startedAt: true,
        currentPeriodStart: true,
        createdAt: true,
      },
    }),
  ]);

  const candidates = [
    movement?._min?.date || null,
    invoice?._min?.periodStart || null,
    invoice?._min?.paidAt || null,
    invoice?._min?.platformCreatedAt || null,
    invoice?._min?.invoiceDate || null,
    invoice?._min?.createdAt || null,
    charge?._min?.chargeDate || null,
    statusHistory?._min?.effectiveAt || null,
    subscription?._min?.trialStart || null,
    subscription?._min?.startedAt || null,
    subscription?._min?.currentPeriodStart || null,
    subscription?._min?.createdAt || null,
  ].filter(Boolean);

  if (candidates.length === 0) {
    return getUtcStartOfDay(new Date());
  }

  let earliest = candidates[0];
  for (const candidate of candidates) {
    if (candidate < earliest) earliest = candidate;
  }

  return getUtcStartOfDay(earliest);
}

/**
 * Recalculate historical metrics for an integration.
 *
 * Supported call styles:
 * - recalculateHistory(id) -> full history (default)
 * - recalculateHistory(id, { startDate })
 * - recalculateHistory(id, { daysBack })
 * - recalculateHistory(id, number) // legacy daysBack
 */
async function recalculateHistory(integrationId, options = {}) {
  const normalizedOptions =
    typeof options === "number"
      ? { daysBack: options }
      : {
          ...options,
        };
  const onProgress =
    typeof normalizedOptions.onProgress === "function"
      ? normalizedOptions.onProgress
      : null;

  const integration = await prisma.integration.findUnique({
    where: { id: integrationId },
  });

  if (!integration) {
    throw new Error("Integration not found");
  }

  const startDate = await resolveHistoryStartDate(
    integrationId,
    normalizedOptions
  );
  const today = getUtcStartOfDay(new Date());
  const totalDays =
    Math.floor((today.getTime() - startDate.getTime()) / 86400000) + 1;

  console.log(
    `[Metrics] Recalculating history for integration ${integrationId} from ${startDate.toISOString()} to ${today.toISOString()}`
  );

  let currentDate = new Date(startDate);
  let daysProcessed = 0;

  // Process each day
  while (currentDate <= today) {
    const snapshotDate = new Date(currentDate);
    await runWithTransientRetry(
      `calculateDailySnapshot(${snapshotDate.toISOString().slice(0, 10)})`,
      () => calculateDailySnapshot(integrationId, snapshotDate)
    );
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
    daysProcessed++;
    if (onProgress) {
      await onProgress({
        daysProcessed,
        totalDays,
        date: snapshotDate,
      });
    }

    // Log progress every 30 days
    if (daysProcessed % 30 === 0) {
      console.log(`[Metrics] Processed ${daysProcessed} days...`);
    }
  }

  console.log(
    `[Metrics] History recalculation complete. ${daysProcessed} days processed.`
  );
  return {
    startDate,
    endDate: today,
    daysProcessed,
    totalDays,
  };
}

/**
 * Calculate and store metrics for a single day
 * This is the CORE function - called for historical backfill and daily updates
 *
 * @param {string} integrationId - Integration to calculate for
 * @param {Date} date - The day to calculate (UTC start of day)
 */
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
    subscription.trialEnd &&
    subscription.trialEnd <= asOf &&
    subscription.status === "trialing"
  ) {
    return "active";
  }

  return subscription.status;
}

async function getCustomerStateAsOf(integrationId, asOf) {
  /** @type {Array<{subscriptionId: string, newMrr: number, customerId: string}>} */
  const [mrrData, statusRows, subscriptions] = await Promise.all([
    prisma.$queryRaw`
      SELECT DISTINCT ON (m."subscriptionId")
        m."subscriptionId",
        m."newMrr",
        s."customerId"
      FROM "MrrMovement" m
      INNER JOIN "Subscription" s ON m."subscriptionId" = s.id
      WHERE m."integrationId" = ${integrationId}
        AND m."date" <= ${asOf}
      ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
    `,
    prisma.$queryRaw`
      SELECT DISTINCT ON (h."subscriptionId")
        h."subscriptionId",
        h.status
      FROM "SubscriptionStatusHistory" h
      WHERE h."integrationId" = ${integrationId}
        AND h."effectiveAt" <= ${asOf}
      ORDER BY h."subscriptionId", h."effectiveAt" DESC, h."createdAt" DESC
    `,
    prisma.subscription.findMany({
      where: {
        integrationId,
        OR: [
          { createdAt: { lte: asOf } },
          { startedAt: { lte: asOf } },
          { currentPeriodStart: { lte: asOf } },
          { trialStart: { lte: asOf } },
          { trialEnd: { lte: asOf } },
          { canceledAt: { lte: asOf } },
          { endedAt: { lte: asOf } },
        ],
      },
      select: {
        id: true,
        customerId: true,
        status: true,
        createdAt: true,
        startedAt: true,
        currentPeriodStart: true,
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

  const subscriptionCustomerMap = new Map();
  for (const subscription of subscriptions) {
    subscriptionCustomerMap.set(subscription.id, subscription.customerId);
  }

  const latestMovementBySubscription = new Map();
  for (const row of mrrData) {
    latestMovementBySubscription.set(row.subscriptionId, row);
  }

  const nonPayingStatuses = new Set([
    "canceled",
    "unpaid",
    "incomplete",
    "incomplete_expired",
    "paused",
  ]);

  let mrr = 0;
  const payingSubscriptionIds = new Set();
  const payingCustomerIds = new Set();

  const atRiskSubscriptionIds = new Set();
  const trialingSubscriptionIds = new Set();
  for (const subscription of subscriptions) {
    const resolvedStatus =
      statusBySubscription.get(subscription.id) ||
      resolveSubscriptionStatusFallback(subscription, asOf);

    if (resolvedStatus === "past_due") {
      atRiskSubscriptionIds.add(subscription.id);
    }

    const latestMovement = latestMovementBySubscription.get(subscription.id);
    const movementMrr = Number(latestMovement?.newMrr || 0);
    if (
      movementMrr > 0 &&
      !nonPayingStatuses.has(resolvedStatus)
    ) {
      mrr += movementMrr;
      payingSubscriptionIds.add(subscription.id);
      if (subscription.customerId) {
        payingCustomerIds.add(subscription.customerId);
      }
      if (!subscriptionCustomerMap.has(subscription.id) && subscription.customerId) {
        subscriptionCustomerMap.set(subscription.id, subscription.customerId);
      }
    }

    if (resolvedStatus === "trialing" && !payingSubscriptionIds.has(subscription.id)) {
      trialingSubscriptionIds.add(subscription.id);
    }
  }

  const activeSubscriptionIds = new Set([
    ...payingSubscriptionIds,
    ...trialingSubscriptionIds,
  ]);

  const trialingOnlyCustomerIds = new Set();
  for (const subscriptionId of trialingSubscriptionIds) {
    const customerId = subscriptionCustomerMap.get(subscriptionId);
    if (customerId && !payingCustomerIds.has(customerId)) {
      trialingOnlyCustomerIds.add(customerId);
    }
  }

  const atRiskCustomerIds = new Set();
  for (const subscriptionId of atRiskSubscriptionIds) {
    const customerId = subscriptionCustomerMap.get(subscriptionId);
    if (customerId) {
      atRiskCustomerIds.add(customerId);
    }
  }

  const activeCustomerIds = new Set([
    ...payingCustomerIds,
    ...trialingOnlyCustomerIds,
  ]);

  return {
    mrr,
    activeCustomerIds,
    payingCustomerIds,
    trialingOnlyCustomerIds,
    atRiskCustomerIds,
    activeSubscriptions: activeSubscriptionIds.size,
    payingSubscriptions: payingSubscriptionIds.size,
    trialingSubscriptions: trialingSubscriptionIds.size,
    atRiskSubscriptions: atRiskSubscriptionIds.size,
  };
}

async function calculateDailySnapshot(integrationId, date) {
  const dayStart = getUtcStartOfDay(date);
  const dayEnd = getUtcEndOfDay(date);
  const yesterday = new Date(dayStart);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayEnd = getUtcEndOfDay(yesterday);

  // === 1. CALCULATE CUSTOMER + SUBSCRIPTION STATE AS OF DAY END ===
  // Paying truth comes from ledger movements (newMrr > 0).
  // Trialing / at-risk truth comes from status history timeline.
  const stateToday = await getCustomerStateAsOf(integrationId, dayEnd);
  const stateYesterday = await getCustomerStateAsOf(integrationId, yesterdayEnd);

  const mrr = stateToday.mrr;
  const activeCustomerIds = stateToday.activeCustomerIds;
  const activeSubscriptionCount = stateToday.activeSubscriptions;
  const payingCustomers = stateToday.payingCustomerIds.size;
  const trialingCustomers = stateToday.trialingOnlyCustomerIds.size;
  const atRiskCustomers = stateToday.atRiskCustomerIds.size;
  const payingSubscriptions = stateToday.payingSubscriptions;
  const trialingSubscriptions = stateToday.trialingSubscriptions;
  const atRiskSubscriptions = stateToday.atRiskSubscriptions;

  const arr = mrr * 12;
  const activeCustomers = activeCustomerIds.size;

  // === 2. CALCULATE REVENUE FROM CHARGES ===
  // Revenue = actual money movement on this day

  const dayCharges = await prisma.charge.findMany({
    where: {
      integrationId,
      chargeDate: {
        gte: dayStart,
        lte: dayEnd,
      },
      status: "succeeded",
      isRefund: false,
    },
  });

  const dayRefunds = await prisma.charge.findMany({
    where: {
      integrationId,
      chargeDate: {
        gte: dayStart,
        lte: dayEnd,
      },
      isRefund: true,
    },
  });

  const grossRevenue = dayCharges.reduce((sum, c) => sum + c.grossAmount, 0);
  const fees = dayCharges.reduce((sum, c) => sum + c.fee, 0);
  const refunds = dayRefunds.reduce((sum, c) => sum + c.grossAmount, 0);
  const netRevenue = grossRevenue - fees - refunds;

  // === 3. CALCULATE MRR MOVEMENTS ===
  // Aggregate from MrrMovement table (populated by backfill, webhooks, daily sync)

  // Get MRR movements from the MrrMovement table
  const movements = await aggregateMovements(integrationId, dayStart, dayEnd);

  // Gross MRR movements
  const newMrr = movements.newMrr;
  const expansionMrr = movements.expansionMrr;
  const contractionMrr = movements.contractionMrr;
  const churnedMrr = movements.churnedMrr;
  const reactivationMrr = movements.reactivationMrr;

  // Net MRR movements (after Stripe fees)
  const newMrrNet = movements.newMrrNet;
  const expansionMrrNet = movements.expansionMrrNet;
  const contractionMrrNet = movements.contractionMrrNet;
  const churnedMrrNet = movements.churnedMrrNet;
  const reactivationMrrNet = movements.reactivationMrrNet;

  // === 4. CALCULATE CUSTOMER CHANGES ===
  // Use gross customer movements from the canonical ledger so same-day new/churn
  // customers are preserved in history instead of disappearing in net day-end sets.
  const customerMovementRows = await prisma.mrrMovement.findMany({
    where: {
      integrationId,
      date: { gte: dayStart, lte: dayEnd },
      type: { in: ["NEW", "CHURN"] },
    },
    select: {
      type: true,
      subscription: {
        select: {
          customerId: true,
        },
      },
    },
  });

  const newCustomerIds = new Set();
  const churnedCustomerIds = new Set();

  for (const row of customerMovementRows) {
    const customerId = row.subscription?.customerId;
    if (!customerId) continue;

    if (row.type === "NEW") {
      newCustomerIds.add(customerId);
    }

    if (row.type === "CHURN") {
      churnedCustomerIds.add(customerId);
    }
  }

  const newCustomers = newCustomerIds.size;
  const churnedCustomers = churnedCustomerIds.size;

  // === 5. CALCULATE NEW & CHURNED SUBSCRIPTIONS ===
  // Count NEW MrrMovement records for this day
  const newSubscriptionsCount = await prisma.mrrMovement.count({
    where: {
      integrationId,
      date: { gte: dayStart, lte: dayEnd },
      type: "NEW",
    },
  });

  // Count CHURN MrrMovement records for this day
  const churnedSubscriptionsCount = await prisma.mrrMovement.count({
    where: {
      integrationId,
      date: { gte: dayStart, lte: dayEnd },
      type: "CHURN",
    },
  });

  // Count EXPANSION MrrMovement records for this day
  const expansionSubscriptionsCount = await prisma.mrrMovement.count({
    where: {
      integrationId,
      date: { gte: dayStart, lte: dayEnd },
      type: "EXPANSION",
    },
  });

  // Count CONTRACTION MrrMovement records for this day
  const contractionSubscriptionsCount = await prisma.mrrMovement.count({
    where: {
      integrationId,
      date: { gte: dayStart, lte: dayEnd },
      type: "CONTRACTION",
    },
  });

  // Count REACTIVATION MrrMovement records for this day
  const reactivationSubscriptionsCount = await prisma.mrrMovement.count({
    where: {
      integrationId,
      date: { gte: dayStart, lte: dayEnd },
      type: "REACTIVATION",
    },
  });

  // === 6. CALCULATE RATES ===
  const yesterdayMrr = stateYesterday.mrr;

  const { churnRate, mrrChurnRate } = await calculateChurnedMrrRateForRange(
    [integrationId],
    dayStart,
    dayEnd,
    prisma
  );

  const arpu = activeCustomers > 0 ? Math.round(mrr / activeCustomers) : 0;

  // === 7. SAVE SNAPSHOT ===
  await prisma.dailySnapshot.upsert({
    where: {
      date_integrationId: {
        date: dayStart,
        integrationId,
      },
    },
    update: {
      mrr,
      arr,
      grossRevenue,
      fees,
      refunds,
      netRevenue,
      // Gross MRR movements
      newMrr,
      expansionMrr,
      contractionMrr,
      churnedMrr,
      reactivationMrr,
      // Net MRR movements (after fees)
      newMrrNet,
      expansionMrrNet,
      contractionMrrNet,
      churnedMrrNet,
      reactivationMrrNet,
      activeSubscriptions: activeSubscriptionCount,
      activeCustomers,
      payingSubscriptions,
      trialingSubscriptions,
      atRiskSubscriptions,
      payingCustomers,
      trialingCustomers,
      atRiskCustomers,
      newCustomers,
      newSubscriptions: newSubscriptionsCount,
      churnedCustomers,
      churnedSubscriptions: churnedSubscriptionsCount,
      expansionSubscriptions: expansionSubscriptionsCount,
      contractionSubscriptions: contractionSubscriptionsCount,
      reactivationSubscriptions: reactivationSubscriptionsCount,
      churnRate,
      mrrChurnRate,
      arpu,
    },
    create: {
      date: dayStart,
      integrationId,
      mrr,
      arr,
      grossRevenue,
      fees,
      refunds,
      netRevenue,
      // Gross MRR movements
      newMrr,
      expansionMrr,
      contractionMrr,
      churnedMrr,
      reactivationMrr,
      // Net MRR movements (after fees)
      newMrrNet,
      expansionMrrNet,
      contractionMrrNet,
      churnedMrrNet,
      reactivationMrrNet,
      activeSubscriptions: activeSubscriptionCount,
      activeCustomers,
      payingSubscriptions,
      trialingSubscriptions,
      atRiskSubscriptions,
      payingCustomers,
      trialingCustomers,
      atRiskCustomers,
      newCustomers,
      newSubscriptions: newSubscriptionsCount,
      churnedCustomers,
      churnedSubscriptions: churnedSubscriptionsCount,
      expansionSubscriptions: expansionSubscriptionsCount,
      contractionSubscriptions: contractionSubscriptionsCount,
      reactivationSubscriptions: reactivationSubscriptionsCount,
      churnRate,
      mrrChurnRate,
      arpu,
    },
  });
}

/**
 * Calculate today's metrics for an integration
 * Called by webhooks after real-time updates
 */
async function calculateTodayMetrics(integrationId) {
  await calculateDailySnapshot(integrationId, new Date());
}

/**
 * Get aggregated metrics for a project (across all integrations)
 * Used when user wants to see combined metrics
 */
async function getProjectMetrics(projectId, startDate, endDate) {
  // Get all integrations for this project
  const integrations = await prisma.integration.findMany({
    where: { projectId, isActive: true },
    select: { id: true },
  });

  const integrationIds = integrations.map((i) => i.id);

  if (integrationIds.length === 0) {
    return [];
  }

  // Get all snapshots for all integrations in date range
  const snapshots = await prisma.dailySnapshot.findMany({
    where: {
      integrationId: { in: integrationIds },
      date: {
        gte: startDate,
        lte: endDate,
      },
    },
    orderBy: { date: "asc" },
  });

  // Group by date and aggregate
  const byDate = new Map();

  for (const snapshot of snapshots) {
    const dateKey = snapshot.date.toISOString().split("T")[0];

    if (!byDate.has(dateKey)) {
      byDate.set(dateKey, {
        date: snapshot.date,
        mrr: 0,
        arr: 0,
        grossRevenue: 0,
        fees: 0,
        refunds: 0,
        netRevenue: 0,
        newMrr: 0,
        expansionMrr: 0,
        contractionMrr: 0,
        churnedMrr: 0,
        reactivationMrr: 0,
        activeSubscriptions: 0,
        activeCustomers: 0,
        newCustomers: 0,
        newSubscriptions: 0,
        churnedCustomers: 0,
        churnedSubscriptions: 0,
        expansionSubscriptions: 0,
        contractionSubscriptions: 0,
        reactivationSubscriptions: 0,
        __startingMrrBase: 0,
        __grossLostMrr: 0,
      });
    }

    const agg = byDate.get(dateKey);
    agg.mrr += snapshot.mrr;
    agg.arr += snapshot.arr;
    agg.grossRevenue += snapshot.grossRevenue;
    agg.fees += snapshot.fees;
    agg.refunds += snapshot.refunds;
    agg.netRevenue += snapshot.netRevenue;
    agg.newMrr += snapshot.newMrr;
    agg.expansionMrr += snapshot.expansionMrr;
    agg.contractionMrr += snapshot.contractionMrr;
    agg.churnedMrr += snapshot.churnedMrr;
    agg.reactivationMrr += snapshot.reactivationMrr;
    agg.activeSubscriptions += snapshot.activeSubscriptions;
    agg.activeCustomers += snapshot.activeCustomers;
    agg.newCustomers += snapshot.newCustomers;
    agg.newSubscriptions += snapshot.newSubscriptions;
    agg.churnedCustomers += snapshot.churnedCustomers;
    agg.churnedSubscriptions += snapshot.churnedSubscriptions;
    agg.expansionSubscriptions += snapshot.expansionSubscriptions;
    agg.contractionSubscriptions += snapshot.contractionSubscriptions;
    agg.reactivationSubscriptions += snapshot.reactivationSubscriptions;
    const previousMrr =
      snapshot.mrr -
      snapshot.newMrr -
      snapshot.expansionMrr -
      snapshot.reactivationMrr +
      snapshot.contractionMrr +
      snapshot.churnedMrr;
    agg.__startingMrrBase += Math.max(0, previousMrr);
    agg.__grossLostMrr +=
      Math.max(0, previousMrr) * (Number(snapshot.mrrChurnRate || 0) / 100);
  }

  // Calculate derived metrics and convert to array
  return Array.from(byDate.values()).map((agg) => {
    const derivedMrrChurnRate =
      agg.__startingMrrBase > 0
        ? (agg.__grossLostMrr / agg.__startingMrrBase) * 100
        : 0;
    const { __startingMrrBase, __grossLostMrr, ...rest } = agg;
    return {
      ...rest,
      churnRate: derivedMrrChurnRate,
      mrrChurnRate: derivedMrrChurnRate,
      arpu: agg.activeCustomers > 0 ? Math.round(agg.mrr / agg.activeCustomers) : 0,
    };
  });
}

module.exports = {
  recalculateHistory,
  calculateDailySnapshot,
  calculateTodayMetrics,
  getProjectMetrics,
};
