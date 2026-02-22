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

/**
 * Recalculate all historical metrics for an integration
 * Called after backfill or when we need to rebuild metrics
 *
 * @param {string} integrationId - Integration to calculate metrics for
 * @param {number} daysBack - How many days of history (default 365)
 */
async function recalculateHistory(integrationId, daysBack = 365) {
  console.log(
    `[Metrics] Recalculating ${daysBack} days of history for integration ${integrationId}`
  );

  const integration = await prisma.integration.findUnique({
    where: { id: integrationId },
  });

  if (!integration) {
    throw new Error("Integration not found");
  }

  // Find the earliest relevant date
  // Either daysBack ago or when first data exists
  const startDate = getUtcStartOfDay(subDays(new Date(), daysBack));
  const today = getUtcStartOfDay(new Date());

  let currentDate = new Date(startDate);
  let daysProcessed = 0;

  // Process each day
  while (currentDate <= today) {
    await calculateDailySnapshot(integrationId, currentDate);
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
    daysProcessed++;

    // Log progress every 30 days
    if (daysProcessed % 30 === 0) {
      console.log(`[Metrics] Processed ${daysProcessed} days...`);
    }
  }

  console.log(
    `[Metrics] History recalculation complete. ${daysProcessed} days processed.`
  );
}

/**
 * Calculate and store metrics for a single day
 * This is the CORE function - called for historical backfill and daily updates
 *
 * @param {string} integrationId - Integration to calculate for
 * @param {Date} date - The day to calculate (UTC start of day)
 */
async function calculateDailySnapshot(integrationId, date) {
  const dayStart = getUtcStartOfDay(date);
  const dayEnd = getUtcEndOfDay(date);

  // === 1. CALCULATE MRR FROM MRR MOVEMENTS ===
  // Use MrrMovement records for accurate point-in-time historical MRR.
  // For each subscription, find its latest movement as of dayEnd.
  // If newMrr > 0, the subscription was active on that date.
  // This correctly handles subscriptions that have since been canceled.

  /** @type {Array<{subscriptionId: string, newMrr: number, customerId: string}>} */
  const mrrData = await prisma.$queryRaw`
    SELECT DISTINCT ON (m."subscriptionId")
      m."subscriptionId",
      m."newMrr",
      s."customerId"
    FROM "MrrMovement" m
    INNER JOIN "Subscription" s ON m."subscriptionId" = s.id
    WHERE m."integrationId" = ${integrationId}
      AND m."date" <= ${dayEnd}
    ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
  `;

  // Calculate totals from movement data
  let mrr = 0;
  const activeCustomerIds = new Set();
  let activeSubscriptionCount = 0;

  for (const row of mrrData) {
    // newMrr > 0 means subscription was active on that date
    if (row.newMrr > 0) {
      mrr += row.newMrr;
      activeCustomerIds.add(row.customerId);
      activeSubscriptionCount++;
    }
  }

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

  const yesterday = new Date(dayStart);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);

  const yesterdaySnapshot = await prisma.dailySnapshot.findUnique({
    where: {
      date_integrationId: {
        date: getUtcStartOfDay(yesterday),
        integrationId,
      },
    },
  });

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
  // New customers = customers who got their first subscription today
  // Churned customers = customers who lost their last subscription today

  let yesterdayCustomerIds = new Set();
  if (yesterdaySnapshot) {
    // Get yesterday's active customers using MrrMovement-based approach
    const yesterdayEnd = getUtcEndOfDay(yesterday);
    /** @type {Array<{subscriptionId: string, newMrr: number, customerId: string}>} */
    const yesterdayMrrData = await prisma.$queryRaw`
      SELECT DISTINCT ON (m."subscriptionId")
        m."subscriptionId",
        m."newMrr",
        s."customerId"
      FROM "MrrMovement" m
      INNER JOIN "Subscription" s ON m."subscriptionId" = s.id
      WHERE m."integrationId" = ${integrationId}
        AND m."date" <= ${yesterdayEnd}
      ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
    `;

    for (const row of yesterdayMrrData) {
      if (row.newMrr > 0) {
        yesterdayCustomerIds.add(row.customerId);
      }
    }
  }

  let newCustomers = 0;
  let churnedCustomers = 0;

  for (const customerId of activeCustomerIds) {
    if (!yesterdayCustomerIds.has(customerId)) {
      newCustomers++;
    }
  }

  for (const customerId of yesterdayCustomerIds) {
    if (!activeCustomerIds.has(customerId)) {
      churnedCustomers++;
    }
  }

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
  const yesterdayActiveCustomers = yesterdaySnapshot?.activeCustomers || 0;
  const yesterdayMrr = yesterdaySnapshot?.mrr || 0;

  const churnRate =
    yesterdayActiveCustomers > 0
      ? (churnedCustomers / yesterdayActiveCustomers) * 100
      : 0;

  const mrrChurnRate = yesterdayMrr > 0 ? (churnedMrr / yesterdayMrr) * 100 : 0;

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
  }

  // Calculate derived metrics and convert to array
  return Array.from(byDate.values()).map((agg) => {
    // Derive previous day's values by reversing today's movements
    const previousMrr = agg.mrr - agg.newMrr - agg.expansionMrr - agg.reactivationMrr + agg.contractionMrr + agg.churnedMrr;
    const previousCustomers = agg.activeCustomers + agg.churnedCustomers - agg.newCustomers;
    return {
      ...agg,
      churnRate: previousCustomers > 0
        ? (agg.churnedCustomers / previousCustomers) * 100
        : 0,
      mrrChurnRate: previousMrr > 0 ? (agg.churnedMrr / previousMrr) * 100 : 0,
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
