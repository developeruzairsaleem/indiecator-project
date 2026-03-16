/**
 * Metrics Routes
 *
 * Provides API endpoints for fetching business metrics.
 *
 * KEY CONCEPTS:
 * - Metrics are stored per INTEGRATION (DailySnapshot)
 * - When querying by project, we aggregate across all integrations
 * - This allows showing both combined metrics and per-integration breakdown
 */

const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma");
const { createAuthMiddleware } = require("../lib/requestAuth");
const { subDays } = require("date-fns");
const { registerPortfolioMetricsRoute } = require("./metrics/portfolio");
const { registerProjectMetricsRoute } = require("./metrics/project");
const { registerIntegrationMetricsRoute } = require("./metrics/integration");
const { registerPlanMetricsRoute } = require("./metrics/plan");
const { registerPlanSelectorRoutes } = require("./metrics/selector");
const { registerCashflowRoutes } = require("./metrics/cashflow");
const { registerArpuRoutes } = require("./metrics/arpu");
const { registerLtvRoutes } = require("./metrics/ltv");
const { registerCustomerRoutes } = require("./metrics/customers");
const { calculateChurnedMrrRateForRange } = require("../services/grossChurn");
const {
  buildEmptyMetricsResponse: createEmptyMetricsResponse,
  buildEmptyMetricsMetadata,
  buildReportingHistoryFromSnapshots,
  buildReportingHistoryFromPlanSnapshots,
  summarizeLatestSnapshots,
  summarizeLatestPlanSnapshots,
  convertChurnDataToReporting,
  getLatestSnapshotRowsForIntegrations,
  getLatestPlanSnapshotRowsForPrices,
} = require("../services/reportingMetrics");
const {
  loadFxRateIndex,
  convertMinorUnitsWithIndex,
} = require("../services/fxRates");
const { normalizeCurrency } = require("../services/currency");

// ============================================================================
// Shared Helpers
// ============================================================================

/** Parse period string to number of days */
function parsePeriodDays(period) {
  return period === '7d' ? 7 : period === '90d' ? 90 : period === '1y' ? 365 : 30;
}

function getSingleQueryValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function parseUtcDateOnly(value) {
  const normalized = getSingleQueryValue(value);
  if (!normalized || typeof normalized !== "string") {
    return null;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return null;
  }

  const parsed = new Date(`${normalized}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function getEarliestSnapshotDate(integrationIds = null) {
  const where = Array.isArray(integrationIds)
    ? integrationIds.length > 0
      ? { integrationId: { in: integrationIds } }
      : { integrationId: { in: [] } }
    : {};

  const result = await prisma.dailySnapshot.aggregate({
    where,
    _min: { date: true },
  });

  return result?._min?.date || null;
}

/** Get UTC start/end date range from a period string */
async function getDateRange(period, integrationIds = null) {
  const end = new Date();
  end.setUTCHours(23, 59, 59, 999);

  if (period === 'all') {
    const earliestSnapshotDate = await getEarliestSnapshotDate(integrationIds);
    const start = earliestSnapshotDate ? new Date(earliestSnapshotDate) : new Date(end);
    start.setUTCHours(0, 0, 0, 0);
    return { start, end };
  }

  const days = parsePeriodDays(period);
  const start = subDays(end, days);
  start.setUTCHours(0, 0, 0, 0);
  return { start, end };
}

async function resolveDateRangeFromQuery(query, integrationIds = null) {
  const startDate = parseUtcDateOnly(query.startDate);
  const endDate = parseUtcDateOnly(query.endDate);

  if (startDate && endDate && startDate.getTime() <= endDate.getTime()) {
    const start = new Date(startDate);
    start.setUTCHours(0, 0, 0, 0);

    const end = new Date(endDate);
    end.setUTCHours(23, 59, 59, 999);

    return { start, end };
  }

  const period = getSingleQueryValue(query.period) || "30d";
  return getDateRange(period, integrationIds);
}

/** Previous period range with same day-span as current period */
async function getPreviousDateRange(period, integrationIds = null) {
  const { start: currentStart, end: currentEnd } = await getDateRange(
    period,
    integrationIds
  );
  const spanDays =
    Math.max(
      1,
      Math.floor((currentEnd.getTime() - currentStart.getTime()) / 86400000) + 1
    );
  const end = new Date(currentStart.getTime() - 1);
  end.setUTCHours(23, 59, 59, 999);
  const start = subDays(end, spanDays - 1);
  start.setUTCHours(0, 0, 0, 0);
  return { start, end };
}

async function resolvePreviousDateRangeFromQuery(query, integrationIds = null) {
  const startDate = parseUtcDateOnly(query.startDate);
  const endDate = parseUtcDateOnly(query.endDate);

  if (startDate && endDate && startDate.getTime() <= endDate.getTime()) {
    const spanDays =
      Math.max(
        1,
        Math.floor((endDate.getTime() - startDate.getTime()) / 86400000) + 1
      );
    const end = new Date(startDate.getTime() - 1);
    end.setUTCHours(23, 59, 59, 999);
    const start = subDays(end, spanDays - 1);
    start.setUTCHours(0, 0, 0, 0);
    return { start, end };
  }

  const period = getSingleQueryValue(query.period) || "30d";
  return getPreviousDateRange(period, integrationIds);
}

/**
 * Validates that a date is in UTC (no timezone offset)
 * @param {Date} date - Date to validate
 * @returns {boolean} True if date is in UTC
 */
function isUTC(date) {
  if (!(date instanceof Date) || isNaN(date.getTime())) {
    return false;
  }
  // Check if date has no timezone offset (UTC = 0 offset)
  const offset = date.getTimezoneOffset();
  return offset === 0 || date.toISOString() === date.toUTCString();
}

/** Return a zeroed-out metrics response (for empty integrations) */
function emptyMetricsResponse(reportingCurrency = "USD") {
  return createEmptyMetricsResponse(reportingCurrency);
}

/** Get all active integration IDs for a user */
async function getUserIntegrationIds(userId) {
  const projects = await prisma.project.findMany({
    where: { userId },
    include: {
      integrations: {
        where: { isActive: true },
        select: { id: true },
      },
    },
  });
  return projects.flatMap(p => p.integrations.map(i => i.id));
}

/** Sum MRR movement fields from an array of snapshots */
function aggregateSnapshotMovements(snapshots) {
  const movement = {
    newMrr: 0, expansionMrr: 0, contractionMrr: 0,
    churnedMrr: 0, reactivationMrr: 0, fxAdjustmentMrr: 0, netMrr: 0,
    expansionToMrr: 0,
    expansionFromMrr: 0,
    expansionToSubscriptions: 0,
    expansionFromSubscriptions: 0,
    contractionToMrr: 0,
    contractionFromMrr: 0,
    contractionToSubscriptions: 0,
    contractionFromSubscriptions: 0,
  };
  for (const s of snapshots) {
    movement.newMrr += s.newMrr || 0;
    movement.expansionMrr += s.expansionMrr || 0;
    movement.contractionMrr += s.contractionMrr || 0;
    movement.churnedMrr += s.churnedMrr || 0;
    movement.reactivationMrr += s.reactivationMrr || 0;
    movement.fxAdjustmentMrr += s.fxAdjustmentMrr || 0;
    movement.expansionToMrr += s.expansionToMrr || 0;
    movement.expansionFromMrr += s.expansionFromMrr || 0;
    movement.expansionToSubscriptions += s.expansionToSubscriptions || 0;
    movement.expansionFromSubscriptions += s.expansionFromSubscriptions || 0;
    movement.contractionToMrr += s.contractionToMrr || 0;
    movement.contractionFromMrr += s.contractionFromMrr || 0;
    movement.contractionToSubscriptions += s.contractionToSubscriptions || 0;
    movement.contractionFromSubscriptions += s.contractionFromSubscriptions || 0;
  }
  movement.netMrr =
    movement.newMrr +
    movement.expansionMrr +
    movement.reactivationMrr -
    movement.contractionMrr -
    movement.churnedMrr +
    movement.fxAdjustmentMrr;
  return movement;
}

/** Sum revenue fields across a period's snapshots */
function sumPeriodRevenue(snapshots) {
  let grossRevenue = 0, netRevenue = 0, fees = 0, refunds = 0;
  for (const s of snapshots) {
    grossRevenue += s.grossRevenue || 0;
    netRevenue += s.netRevenue || 0;
    fees += s.fees || 0;
    refunds += s.refunds || 0;
  }
  return { grossRevenue, netRevenue, fees, refunds };
}

function buildEmptyGroupedSnapshot(dateKey) {
  return {
    date: dateKey, mrr: 0, arr: 0, activeCustomers: 0, activeSubscriptions: 0,
    payingCustomers: 0, trialingCustomers: 0, atRiskCustomers: 0,
    payingSubscriptions: 0, trialingSubscriptions: 0, atRiskSubscriptions: 0,
    grossRevenue: 0, netRevenue: 0, fees: 0, refunds: 0,
    newMrr: 0, expansionMrr: 0, contractionMrr: 0, churnedMrr: 0, reactivationMrr: 0,
    newSubscriptions: 0, newCustomers: 0, churnedCustomers: 0, churnedSubscriptions: 0, expansionSubscriptions: 0, contractionSubscriptions: 0, reactivationSubscriptions: 0,
    __startingMrrBase: 0, __grossLostMrr: 0,
  };
}

function buildDateKeys(start, end, snapshots) {
  if (!start || !end) {
    return [...new Set(snapshots.map((snapshot) => snapshot.date.toISOString().split("T")[0]))].sort();
  }

  const dateKeys = [];
  const cursor = new Date(start);
  cursor.setUTCHours(0, 0, 0, 0);
  const rangeEnd = new Date(end);
  rangeEnd.setUTCHours(0, 0, 0, 0);

  while (cursor <= rangeEnd) {
    dateKeys.push(cursor.toISOString().split("T")[0]);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dateKeys;
}

/** Group snapshots by date and aggregate (for multi-integration routes) */
function groupSnapshotsByDate(snapshots, options = {}) {
  const { start = null, end = null } = options;
  const dateKeys = buildDateKeys(start, end, snapshots);
  const result = dateKeys.map((dateKey) => buildEmptyGroupedSnapshot(dateKey));

  if (!snapshots.length) {
    return result;
  }

  const stateFields = [
    "mrr",
    "arr",
    "activeCustomers",
    "activeSubscriptions",
    "payingCustomers",
    "trialingCustomers",
    "atRiskCustomers",
    "payingSubscriptions",
    "trialingSubscriptions",
    "atRiskSubscriptions",
  ];
  const periodFields = [
    "grossRevenue",
    "netRevenue",
    "fees",
    "refunds",
    "newMrr",
    "expansionMrr",
    "contractionMrr",
    "churnedMrr",
    "reactivationMrr",
    "newSubscriptions",
    "newCustomers",
    "churnedCustomers",
    "churnedSubscriptions",
    "expansionSubscriptions",
    "contractionSubscriptions",
    "reactivationSubscriptions",
  ];

  const snapshotsByIntegration = new Map();
  for (const snapshot of snapshots) {
    const integrationId = snapshot.integrationId;
    if (!snapshotsByIntegration.has(integrationId)) {
      snapshotsByIntegration.set(integrationId, []);
    }
    snapshotsByIntegration.get(integrationId).push(snapshot);
  }

  for (const series of snapshotsByIntegration.values()) {
    series.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }

  const seriesPointers = new Map();
  const latestStateByIntegration = new Map();
  for (const integrationId of snapshotsByIntegration.keys()) {
    seriesPointers.set(integrationId, 0);
  }

  for (const day of result) {
    for (const [integrationId, series] of snapshotsByIntegration.entries()) {
      let pointer = seriesPointers.get(integrationId) || 0;
      let actualSnapshot = null;

      while (pointer < series.length) {
        const candidate = series[pointer];
        const candidateDateKey = candidate.date.toISOString().split("T")[0];
        if (candidateDateKey > day.date) break;

        latestStateByIntegration.set(integrationId, candidate);
        if (candidateDateKey === day.date) {
          actualSnapshot = candidate;
        }
        pointer += 1;
      }

      seriesPointers.set(integrationId, pointer);

      const stateSnapshot = latestStateByIntegration.get(integrationId);
      if (!stateSnapshot) continue;

      for (const field of stateFields) {
        day[field] += stateSnapshot[field] || 0;
      }

      if (actualSnapshot) {
        for (const field of periodFields) {
          day[field] += actualSnapshot[field] || 0;
        }

        const previousMrr = calculatePreviousMrrBase(actualSnapshot);
        const rate = Number(actualSnapshot.mrrChurnRate || actualSnapshot.churnRate || 0);
        day.__startingMrrBase += previousMrr;
        day.__grossLostMrr += previousMrr * (rate / 100);
      } else {
        day.__startingMrrBase += Number(stateSnapshot.mrr || 0);
      }
    }

    day.mrrChurnRate =
      day.__startingMrrBase > 0 ? (day.__grossLostMrr / day.__startingMrrBase) * 100 : 0;
    day.churnRate = day.mrrChurnRate;
    delete day.__startingMrrBase;
    delete day.__grossLostMrr;
  }

  return result;
}

function calculatePreviousMrrBase(snapshot) {
  return Math.max(
    0,
    Number(snapshot.mrr || 0) -
      Number(snapshot.newMrr || 0) -
      Number(snapshot.expansionMrr || 0) -
      Number(snapshot.reactivationMrr || 0) +
      Number(snapshot.contractionMrr || 0) +
      Number(snapshot.churnedMrr || 0)
  );
}

/** Calculate churn rates for the selected period. */
function calculatePeriodChurnRates(snapshots) {
  if (!snapshots || snapshots.length === 0) {
    return { churnRate: 0, mrrChurnRate: 0 };
  }

  const bySeries = new Map();
  for (const snapshot of snapshots) {
    const seriesKey = snapshot.integrationId || "__single__";
    if (!bySeries.has(seriesKey)) {
      bySeries.set(seriesKey, []);
    }
    bySeries.get(seriesKey).push(snapshot);
  }

  let totalLostMrr = 0;
  let totalStartingMrr = 0;

  for (const series of bySeries.values()) {
    const sortedSeries = [...series].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    totalLostMrr += sortedSeries.reduce((sum, snapshot) => {
      const previousMrr = calculatePreviousMrrBase(snapshot);
      const rate = Number(snapshot.mrrChurnRate || snapshot.churnRate || 0);
      return sum + previousMrr * (rate / 100);
    }, 0);

    const startingMrrBase = sortedSeries.length
      ? calculatePreviousMrrBase(sortedSeries[0])
      : 0;

    totalStartingMrr += startingMrrBase || 0;
  }

  const derivedMrrChurnRate =
    totalStartingMrr > 0 ? (totalLostMrr / totalStartingMrr) * 100 : 0;

  return {
    churnRate: derivedMrrChurnRate,
    mrrChurnRate: derivedMrrChurnRate,
  };
}

async function calculateSummaryChurnRatesForRange(
  integrationIds,
  start,
  end,
  reportingCurrency
) {
  if (!integrationIds?.length) {
    return {
      churnRate: 0,
      mrrChurnRate: 0,
      sourceCurrencies: [],
      missingConversionCurrencies: [],
    };
  }

  const nativeChurn = await calculateChurnedMrrRateForRange(
    integrationIds,
    start,
    end,
    prisma
  );

  return convertChurnDataToReporting(
    nativeChurn,
    reportingCurrency,
    start,
    end,
    prisma
  );
}

/** Build a map of subscriptionPlatformId -> billing interval for cashflow routes */
async function buildSubscriptionIntervalMap(charges, integrationFilter) {
  const platformIds = charges
    .filter(c => !c.priceId && c.subscriptionPlatformId)
    .map(c => c.subscriptionPlatformId);

  const map = new Map();
  if (platformIds.length > 0) {
    const subs = await prisma.subscription.findMany({
      where: { platformId: { in: platformIds }, ...integrationFilter },
      include: { price: { select: { interval: true } } },
    });
    for (const sub of subs) {
      if (sub.price?.interval) map.set(sub.platformId, sub.price.interval);
    }
  }
  return map;
}

/** Group charges into monthly cashflow buckets by subscription type */
async function buildMonthlyCashflow(charges, intervalMap, reportingCurrency) {
  const normalizedReportingCurrency = normalizeCurrency(reportingCurrency || "USD");
  const sourceCurrencies = [
    ...new Set(
      charges.map((charge) =>
        normalizeCurrency(charge.settlementCurrency || charge.currency, "USD")
      )
    ),
  ];
  const meta = buildEmptyMetricsMetadata(normalizedReportingCurrency);
  meta.sourceCurrencies = sourceCurrencies;

  if (charges.length === 0) {
    return { monthly: [], meta };
  }

  const dates = charges.map((charge) => new Date(charge.chargeDate).getTime());
  const { index, unsupportedCurrencies } = await loadFxRateIndex(
    [...sourceCurrencies, normalizedReportingCurrency],
    new Date(Math.min(...dates)),
    new Date(Math.max(...dates)),
    prisma
  );
  const missingSet = new Set(unsupportedCurrencies);

  const monthlyMap = new Map();
  for (const charge of charges) {
    const date = new Date(charge.chargeDate);
    const monthKey = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, {
        month: monthKey, yearlyGross: 0, monthlyGross: 0, onetimeGross: 0,
        fees: 0, refunds: 0, netCash: 0,
      });
    }
    const bucket = monthlyMap.get(monthKey);
    const sourceCurrency = normalizeCurrency(
      charge.settlementCurrency || charge.currency,
      "USD"
    );
    const grossAmountRaw =
      charge.settlementGrossAmount != null
        ? Number(charge.settlementGrossAmount)
        : Number(charge.grossAmount || 0);
    const feeAmountRaw =
      charge.settlementFee != null
        ? Number(charge.settlementFee)
        : Number(charge.fee || 0);

    const convertedGross = convertMinorUnitsWithIndex(
      grossAmountRaw,
      sourceCurrency,
      normalizedReportingCurrency,
      date,
      index
    );
    const convertedFee = convertMinorUnitsWithIndex(
      feeAmountRaw,
      sourceCurrency,
      normalizedReportingCurrency,
      date,
      index
    );

    if (convertedGross.missing || convertedFee.missing) {
      missingSet.add(sourceCurrency);
      continue;
    }

    if (charge.isRefund) {
      bucket.refunds += Math.abs(convertedGross.amount || 0);
    } else {
      let interval = charge.price?.interval || null;
      if (!interval && charge.subscriptionPlatformId) {
        interval = intervalMap.get(charge.subscriptionPlatformId) || null;
      }
      if (interval === 'year') bucket.yearlyGross += convertedGross.amount || 0;
      else if (interval === 'month') bucket.monthlyGross += convertedGross.amount || 0;
      else bucket.onetimeGross += convertedGross.amount || 0;
      bucket.fees += convertedFee.amount || 0;
    }
  }
  for (const b of monthlyMap.values()) {
    b.netCash = b.yearlyGross + b.monthlyGross + b.onetimeGross - b.fees - b.refunds;
  }
  meta.missingConversionCurrencies = [...missingSet];
  return {
    monthly: Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
    meta,
  };
}

// ============================================================================
// Middleware
// ============================================================================

/**
 * Auth middleware for metrics routes
 */
const authMiddleware = createAuthMiddleware("Metrics");

registerPortfolioMetricsRoute(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
  emptyMetricsResponse,
  resolveDateRangeFromQuery,
  getLatestSnapshotRowsForIntegrations,
  summarizeLatestSnapshots,
  buildReportingHistoryFromSnapshots,
  calculateSummaryChurnRatesForRange,
  sumPeriodRevenue,
  aggregateSnapshotMovements,
  buildEmptyMetricsMetadata,
});

registerProjectMetricsRoute(router, {
  authMiddleware,
  prisma,
  emptyMetricsResponse,
  resolveDateRangeFromQuery,
  getLatestSnapshotRowsForIntegrations,
  summarizeLatestSnapshots,
  buildReportingHistoryFromSnapshots,
  calculateSummaryChurnRatesForRange,
  sumPeriodRevenue,
  aggregateSnapshotMovements,
  buildEmptyMetricsMetadata,
});

registerIntegrationMetricsRoute(router, {
  authMiddleware,
  prisma,
  resolveDateRangeFromQuery,
  getLatestSnapshotRowsForIntegrations,
  summarizeLatestSnapshots,
  buildReportingHistoryFromSnapshots,
  calculateSummaryChurnRatesForRange,
  sumPeriodRevenue,
  aggregateSnapshotMovements,
  buildEmptyMetricsMetadata,
});

registerPlanMetricsRoute(router, {
  authMiddleware,
  prisma,
  resolveDateRangeFromQuery,
  buildReportingHistoryFromPlanSnapshots,
  summarizeLatestPlanSnapshots,
  getLatestPlanSnapshotRowsForPrices,
  aggregateSnapshotMovements,
  calculatePeriodChurnRates,
  sumPeriodRevenue,
  buildEmptyMetricsMetadata,
  emptyMetricsResponse,
});

registerPlanSelectorRoutes(router, {
  authMiddleware,
  prisma,
  getSingleQueryValue,
  normalizeCurrency,
  loadFxRateIndex,
  convertMinorUnitsWithIndex,
  getLatestPlanSnapshotRowsForPrices,
});

registerCashflowRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
  resolveDateRangeFromQuery,
  buildEmptyMetricsMetadata,
  buildMonthlyCashflow,
  buildSubscriptionIntervalMap,
  buildReportingHistoryFromPlanSnapshots,
});

registerArpuRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
  resolveDateRangeFromQuery,
  resolvePreviousDateRangeFromQuery,
  buildEmptyMetricsMetadata,
});

registerLtvRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
  resolveDateRangeFromQuery,
});

registerCustomerRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
});

module.exports = router;
