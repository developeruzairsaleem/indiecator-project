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
const { Prisma } = require("@prisma/client");
const prisma = require("../lib/prisma");
const { createAuthMiddleware } = require("../lib/requestAuth");
const { subDays } = require("date-fns");
const { registerPortfolioMetricsRoute } = require("./metrics/portfolio");
const { registerProjectMetricsRoute } = require("./metrics/project");
const { registerIntegrationMetricsRoute } = require("./metrics/integration");
const { registerPlanMetricsRoute } = require("./metrics/plan");
const { registerPlanSelectorRoutes } = require("./metrics/selector");
const { registerCashflowRoutes } = require("./metrics/cashflow");
const {
  projectCustomers,
  getLatestLedgerMrrMap,
  getLatestStatusMap,
  resolveCustomerStatusFlags,
} = require("../services/customerAnalytics");
const {
  getArpuAnalytics,
  buildComparison: buildArpuComparison,
} = require("../services/arpuAnalytics");
const { getLtvAnalytics } = require("../services/ltvAnalytics");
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
  coerceValidDate,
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

function parseLtvBucket(bucket) {
  if (bucket === "day" || bucket === "week" || bucket === "month") {
    return bucket;
  }
  return "month";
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

function emptyArpuResponse(reportingCurrency = "USD") {
  return {
    summary: {
      mrr: 0,
      activeCustomers: 0,
      payingCustomers: 0,
      trialingCustomers: 0,
      arpu: 0,
      arppu: 0,
    },
    comparison: {
      previousPeriodArpu: 0,
      previousPeriodArppu: 0,
      arpuDeltaPct: 0,
      arppuDeltaPct: 0,
      previousPeriodMrr: 0,
      mrrDeltaPct: 0,
    },
    history: [],
    meta: buildEmptyMetricsMetadata(reportingCurrency),
  };
}

function toValidDateOrNull(value) {
  if (value == null) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return coerceValidDate(`${value}T00:00:00.000Z`, null);
  }

  return coerceValidDate(value, null);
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

/**
 * Parse and normalize customer list filters from request query string.
 */
function parseCustomerListOptions(query = {}) {
  return {
    page: parseInt(query.page || 1),
    limit: parseInt(query.limit || 20),
    search: query.search,
    status: query.status || "all",
    state: query.state || "all",
    paying: query.paying,
    trialing: query.trialing,
    atRisk: query.atRisk,
    country: query.country,
    minMrr: query.minMrr,
    maxMrr: query.maxMrr,
    minLtv: query.minLtv,
    maxLtv: query.maxLtv,
    sort: query.sort || "mrr_desc",
    membership: query.membership || "current",
  };
}

async function getEnrichedCustomers(integrationIds, options = {}) {
  return projectCustomers(
    {
      integrationIds,
      ...options,
    },
    prisma
  );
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

router.get("/portfolio/arpu", authMiddleware, async (req, res) => {
  try {
    const reportingCurrency = req.user.reportingCurrency || "USD";
    const integrationIds = await getUserIntegrationIds(req.user.id);

    if (integrationIds.length === 0) {
      return res.json(emptyArpuResponse(reportingCurrency));
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
    const previous = await resolvePreviousDateRangeFromQuery(req.query, integrationIds);

    const [currentData, previousData] = await Promise.all([
      getArpuAnalytics({ integrationIds, start, end, reportingCurrency }, prisma),
      getArpuAnalytics(
        {
          integrationIds,
          start: previous.start,
          end: previous.end,
          reportingCurrency,
        },
        prisma
      ),
    ]);

    return res.json({
      summary: currentData.summary,
      comparison: buildArpuComparison(currentData.summary, previousData.summary),
      history: currentData.history,
      meta: currentData.meta,
    });
  } catch (error) {
    console.error("[API] Error fetching portfolio ARPU metrics:", error);
    return res.status(500).json({ error: "Failed to fetch ARPU metrics" });
  }
});

router.get("/portfolio/ltv", authMiddleware, async (req, res) => {
  try {
    const reportingCurrency = req.user.reportingCurrency || "USD";
    const { bucket = "month", page = "1", limit = "20" } = req.query;
    const integrationIds = await getUserIntegrationIds(req.user.id);
    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);

    const result = await getLtvAnalytics(
      {
        integrationIds,
        start,
        end,
        bucket: parseLtvBucket(bucket),
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        reportingCurrency,
      },
      prisma
    );

    return res.json(result);
  } catch (error) {
    console.error("[API] Error fetching portfolio LTV metrics:", error);
    return res.status(500).json({ error: "Failed to fetch LTV metrics" });
  }
});

/**
 * GET /api/metrics/portfolio/customers
 *
 * Returns customers across all user's projects with computed MRR, LTV, plan
 */
router.get("/portfolio/customers", authMiddleware, async (req, res) => {
  try {
    const options = parseCustomerListOptions(req.query);
    const integrationIds = await getUserIntegrationIds(req.user.id);

    if (integrationIds.length === 0) {
      return res.json({ customers: [], total: 0, page: options.page, limit: options.limit });
    }

    const result = await getEnrichedCustomers(integrationIds, {
      ...options,
      reportingCurrency: req.user.reportingCurrency || "USD",
    });

    res.json(result);
  } catch (error) {
    console.error("[API] Error fetching portfolio customers:", error);
    res.status(500).json({ error: "Failed to fetch customers" });
  }
});

/**
 * GET /api/metrics/portfolio/subscriptions
 *
 * Returns subscriptions across all user's projects
 */
router.get("/portfolio/subscriptions", authMiddleware, async (req, res) => {
  try {
    const { page = 1, limit = 20, status: statusFilter } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const integrationIds = await getUserIntegrationIds(req.user.id);

    if (integrationIds.length === 0) {
      return res.json({ subscriptions: [], total: 0, page: parseInt(page), limit: parseInt(limit) });
    }

    const where = {
      integrationId: { in: integrationIds },
    };

    if (statusFilter) {
      where.status = statusFilter;
    }

    const [subscriptions, total] = await Promise.all([
      prisma.subscription.findMany({
        where,
        include: {
          customer: {
            select: { email: true, name: true },
          },
          price: {
            include: {
              product: {
                select: { name: true },
              },
            },
          },
        },
        orderBy: { mrr: 'desc' },
        skip,
        take: parseInt(limit),
      }),
      prisma.subscription.count({ where }),
    ]);

    // Transform for frontend
    const transformed = subscriptions.map(sub => ({
      id: sub.id,
      platformId: sub.platformId,
      status: sub.status,
      mrr: sub.mrr,
      amount: sub.amount,
      currency: sub.currency,
      interval: sub.interval,
      customerEmail: sub.customer?.email,
      customerName: sub.customer?.name,
      planName: sub.price?.product?.name || sub.price?.nickname,
      startedAt: sub.startedAt,
      canceledAt: sub.canceledAt,
    }));

    res.json({ subscriptions: transformed, total, page: parseInt(page), limit: parseInt(limit) });
  } catch (error) {
    console.error("[API] Error fetching portfolio subscriptions:", error);
    res.status(500).json({ error: "Failed to fetch subscriptions" });
  }
});

/**
 * GET /api/metrics/project/:projectId/customers
 *
 * Returns customers for a specific project with computed MRR, LTV, plan
 */
router.get("/project/:projectId/customers", authMiddleware, async (req, res) => {
  const { projectId } = req.params;
  const options = parseCustomerListOptions(req.query);

  try {
    const project = await prisma.project.findFirst({
      where: { id: projectId, userId: req.user.id },
      include: {
        integrations: { where: { isActive: true }, select: { id: true } },
      },
    });

    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const integrationIds = project.integrations.map(i => i.id);

    if (integrationIds.length === 0) {
      return res.json({ customers: [], total: 0, page: options.page, limit: options.limit });
    }

    const result = await getEnrichedCustomers(integrationIds, {
      ...options,
      reportingCurrency: req.user.reportingCurrency || "USD",
    });

    res.json(result);
  } catch (error) {
    console.error("[API] Error fetching project customers:", error);
    res.status(500).json({ error: "Failed to fetch customers" });
  }
});

/**
 * GET /api/metrics/integration/:integrationId/customers
 *
 * Returns customers for a specific integration with computed MRR, LTV, plan
 */
router.get("/integration/:integrationId/customers", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;
  const options = parseCustomerListOptions(req.query);

  try {
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId },
      include: { project: { select: { userId: true } } },
    });

    if (!integration || integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: 'Integration not found' });
    }

    const result = await getEnrichedCustomers([integrationId], {
      ...options,
      reportingCurrency: req.user.reportingCurrency || "USD",
    });

    res.json(result);
  } catch (error) {
    console.error("[API] Error fetching integration customers:", error);
    res.status(500).json({ error: "Failed to fetch customers" });
  }
});

/**
 * GET /api/metrics/plan/:integrationId/:planId/customers
 *
 * Returns customers for a specific plan (price) with computed MRR, LTV, plan
 * planId is the Price table ID (internal UUID)
 */
router.get("/plan/:integrationId/:planId/customers", authMiddleware, async (req, res) => {
  const { integrationId, planId } = req.params;
  const options = parseCustomerListOptions(req.query);

  try {
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId },
      include: { project: { select: { userId: true } } },
    });

    if (!integration || integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: 'Integration not found' });
    }

    const result = await getEnrichedCustomers([integrationId], {
      ...options,
      planId,
      reportingCurrency: req.user.reportingCurrency || "USD",
    });

    res.json(result);
  } catch (error) {
    console.error("[API] Error fetching plan customers:", error);
    res.status(500).json({ error: "Failed to fetch customers" });
  }
});

router.get("/project/:projectId/arpu", authMiddleware, async (req, res) => {
  const { projectId } = req.params;

  try {
    const reportingCurrency = req.user.reportingCurrency || "USD";
    const project = await prisma.project.findFirst({
      where: { id: projectId, userId: req.user.id },
      include: {
        integrations: {
          where: { isActive: true },
          select: { id: true },
        },
      },
    });

    if (!project) {
      return res.status(404).json({ error: "Project not found" });
    }

    const integrationIds = project.integrations.map((integration) => integration.id);
    if (integrationIds.length === 0) {
      return res.json(emptyArpuResponse(reportingCurrency));
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
    const previous = await resolvePreviousDateRangeFromQuery(req.query, integrationIds);

    const [currentData, previousData] = await Promise.all([
      getArpuAnalytics({ integrationIds, start, end, reportingCurrency }, prisma),
      getArpuAnalytics(
        {
          integrationIds,
          start: previous.start,
          end: previous.end,
          reportingCurrency,
        },
        prisma
      ),
    ]);

    return res.json({
      summary: currentData.summary,
      comparison: buildArpuComparison(currentData.summary, previousData.summary),
      history: currentData.history,
      meta: currentData.meta,
    });
  } catch (error) {
    console.error("[API] Error fetching project ARPU metrics:", error);
    return res.status(500).json({ error: "Failed to fetch ARPU metrics" });
  }
});

router.get("/integration/:integrationId/arpu", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;

  try {
    const reportingCurrency = req.user.reportingCurrency || "USD";
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId },
      include: { project: { select: { userId: true } } },
    });

    if (!integration || integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: "Integration not found" });
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, [integrationId]);
    const previous = await resolvePreviousDateRangeFromQuery(req.query, [integrationId]);

    const [currentData, previousData] = await Promise.all([
      getArpuAnalytics(
        { integrationIds: [integrationId], start, end, reportingCurrency },
        prisma
      ),
      getArpuAnalytics(
        {
          integrationIds: [integrationId],
          start: previous.start,
          end: previous.end,
          reportingCurrency,
        },
        prisma
      ),
    ]);

    return res.json({
      summary: currentData.summary,
      comparison: buildArpuComparison(currentData.summary, previousData.summary),
      history: currentData.history,
      meta: currentData.meta,
    });
  } catch (error) {
    console.error("[API] Error fetching integration ARPU metrics:", error);
    return res.status(500).json({ error: "Failed to fetch ARPU metrics" });
  }
});

router.get("/plan/:priceId/arpu", authMiddleware, async (req, res) => {
  const { priceId } = req.params;

  try {
    const reportingCurrency = req.user.reportingCurrency || "USD";
    const price = await prisma.price.findUnique({
      where: { id: priceId },
      include: {
        integration: {
          include: {
            project: { select: { userId: true } },
          },
        },
      },
    });

    if (!price || price.integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: "Plan not found" });
    }

    const integrationIds = [price.integrationId];
    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
    const previous = await resolvePreviousDateRangeFromQuery(req.query, integrationIds);

    const [currentData, previousData] = await Promise.all([
      getArpuAnalytics(
        {
          integrationIds,
          integrationId: price.integrationId,
          planId: priceId,
          start,
          end,
          reportingCurrency,
        },
        prisma
      ),
      getArpuAnalytics(
        {
          integrationIds,
          integrationId: price.integrationId,
          planId: priceId,
          start: previous.start,
          end: previous.end,
          reportingCurrency,
        },
        prisma
      ),
    ]);

    return res.json({
      summary: currentData.summary,
      comparison: buildArpuComparison(currentData.summary, previousData.summary),
      history: currentData.history,
      meta: currentData.meta,
    });
  } catch (error) {
    console.error("[API] Error fetching plan ARPU metrics:", error);
    return res.status(500).json({ error: "Failed to fetch ARPU metrics" });
  }
});

router.get("/project/:projectId/ltv", authMiddleware, async (req, res) => {
  const { projectId } = req.params;
  const { bucket = "month", page = "1", limit = "20" } = req.query;

  try {
    const reportingCurrency = req.user.reportingCurrency || "USD";
    const project = await prisma.project.findFirst({
      where: { id: projectId, userId: req.user.id },
      include: {
        integrations: {
          where: { isActive: true },
          select: { id: true },
        },
      },
    });

    if (!project) {
      return res.status(404).json({ error: "Project not found" });
    }

    const integrationIds = project.integrations.map((integration) => integration.id);
    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);

    const result = await getLtvAnalytics(
      {
        integrationIds,
        start,
        end,
        bucket: parseLtvBucket(bucket),
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        reportingCurrency,
      },
      prisma
    );

    return res.json(result);
  } catch (error) {
    console.error("[API] Error fetching project LTV metrics:", error);
    return res.status(500).json({ error: "Failed to fetch LTV metrics" });
  }
});

router.get("/integration/:integrationId/ltv", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;
  const { bucket = "month", page = "1", limit = "20" } = req.query;

  try {
    const reportingCurrency = req.user.reportingCurrency || "USD";
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId },
      include: { project: { select: { userId: true } } },
    });

    if (!integration || integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: "Integration not found" });
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, [integrationId]);

    const result = await getLtvAnalytics(
      {
        integrationIds: [integrationId],
        start,
        end,
        bucket: parseLtvBucket(bucket),
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        reportingCurrency,
      },
      prisma
    );

    return res.json(result);
  } catch (error) {
    console.error("[API] Error fetching integration LTV metrics:", error);
    return res.status(500).json({ error: "Failed to fetch LTV metrics" });
  }
});

router.get("/plan/:priceId/ltv", authMiddleware, async (req, res) => {
  const { priceId } = req.params;
  const {
    bucket = "month",
    membership = "current",
    page = "1",
    limit = "20",
  } = req.query;

  try {
    const reportingCurrency = req.user.reportingCurrency || "USD";
    const price = await prisma.price.findUnique({
      where: { id: priceId },
      include: {
        integration: {
          include: {
            project: { select: { userId: true } },
          },
        },
      },
    });

    if (!price || price.integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: "Plan not found" });
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, [price.integrationId]);
    const result = await getLtvAnalytics(
      {
        integrationIds: [price.integrationId],
        start,
        end,
        bucket: parseLtvBucket(bucket),
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        planId: priceId,
        membership: membership === "ever" ? "ever" : "current",
        reportingCurrency,
      },
      prisma
    );

    return res.json(result);
  } catch (error) {
    console.error("[API] Error fetching plan LTV metrics:", error);
    return res.status(500).json({ error: "Failed to fetch LTV metrics" });
  }
});

/**
 * GET /api/metrics/customer/:customerId
 *
 * Returns full customer detail: profile, subscriptions, charges, MRR movements
 */
router.get("/customer/:customerId", authMiddleware, async (req, res) => {
  const { customerId } = req.params;
  const limit = Math.min(Math.max(parseInt(req.query.limit || "50"), 1), 100);
  const reportingCurrency = req.user.reportingCurrency || "USD";

  try {
    // Fetch customer with all relations
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      include: {
        subscriptions: {
          include: {
            price: { include: { product: { select: { name: true } } } },
          },
          orderBy: { startedAt: 'desc' },
          take: limit + 1,
        },
        charges: {
          orderBy: { chargeDate: 'desc' },
          take: limit + 1,
          include: {
            price: { include: { product: { select: { name: true } } } },
          },
        },
        integration: {
          select: { id: true, project: { select: { userId: true } } },
        },
      },
    });

    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    // Verify user owns this customer's integration
    if (customer.integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const [ledgerMrrMap, statusMap, grossChargeLtv, refundChargeLtv] = await Promise.all([
      getLatestLedgerMrrMap([customer.integration.id], prisma),
      getLatestStatusMap([customer.integration.id], prisma),
      prisma.charge.aggregate({
        where: {
          customerId,
          status: "succeeded",
          isRefund: false,
        },
        _sum: { grossAmount: true },
      }),
      prisma.charge.aggregate({
        where: {
          customerId,
          isRefund: true,
        },
        _sum: { grossAmount: true },
      }),
    ]);

    // Compute enriched customer fields from ledger + status history
    const analytics = resolveCustomerStatusFlags(
      customer.subscriptions,
      ledgerMrrMap,
      statusMap
    );
    const mrr = analytics.mrr;
    const ltv =
      Number(grossChargeLtv._sum.grossAmount || 0) -
      Math.abs(Number(refundChargeLtv._sum.grossAmount || 0));
    const planName = analytics.planName;

    // Fetch MRR movements for this customer's subscriptions
    const subscriptionIds = customer.subscriptions.map(s => s.id);
    const [latestMovementCurrencies, mrrMovements] = subscriptionIds.length > 0 ? await Promise.all([
      prisma.$queryRaw`
        SELECT DISTINCT ON (m."subscriptionId")
          m."subscriptionId",
          m.currency
        FROM "MrrMovement" m
        WHERE m."subscriptionId" IN (${Prisma.join(subscriptionIds)})
        ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
      `,
      prisma.mrrMovement.findMany({
      where: { subscriptionId: { in: subscriptionIds } },
      include: {
        newPrice: { include: { product: { select: { name: true } } } },
        previousPrice: { include: { product: { select: { name: true } } } },
      },
      orderBy: { date: 'desc' },
      take: limit + 1,
      }),
    ]) : [[], []];

    // Fetch invoices with line items for this customer
    const invoices = await prisma.invoice.findMany({
      where: { customerId },
      include: {
        lineItems: {
          include: { price: { include: { product: { select: { name: true } } } } },
        },
        price: { include: { product: { select: { name: true } } } },
      },
      orderBy: { invoiceDate: 'desc' },
      take: limit + 1,
    });

    const ltvBuckets = await prisma.$queryRaw`
      SELECT
        COALESCE(NULLIF(UPPER(ch."settlementCurrency"), ''), NULLIF(UPPER(ch.currency), ''), 'USD') AS currency,
        DATE(COALESCE(ch."chargeDate", ch."createdAt")) AS "fxDate",
        SUM(
          CASE
            WHEN ch.status = 'succeeded' AND ch."isRefund" = false
              THEN COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0)
            WHEN ch."isRefund" = true
              THEN -ABS(COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0))
            ELSE 0
          END
        )::bigint AS amount
      FROM "Charge" ch
      WHERE ch."customerId" = ${customerId}
      GROUP BY
        COALESCE(NULLIF(UPPER(ch."settlementCurrency"), ''), NULLIF(UPPER(ch.currency), ''), 'USD'),
        DATE(COALESCE(ch."chargeDate", ch."createdAt"))
      HAVING SUM(
        CASE
          WHEN ch.status = 'succeeded' AND ch."isRefund" = false
            THEN COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0)
          WHEN ch."isRefund" = true
            THEN -ABS(COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0))
          ELSE 0
        END
      ) <> 0
    `;

    const latestMovementCurrencyMap = new Map(
      latestMovementCurrencies.map((row) => [row.subscriptionId, normalizeCurrency(row.currency)])
    );
    const currentDate = new Date();
    const fxDates = [
      currentDate,
      ...customer.charges.map((charge) => charge.chargeDate || charge.createdAt),
      ...mrrMovements.map((movement) => movement.date),
      ...invoices.map((invoice) => invoice.invoiceDate || invoice.periodStart || invoice.createdAt),
      ...ltvBuckets.map((bucket) => toValidDateOrNull(bucket.fxDate)),
    ]
      .map((value) => toValidDateOrNull(value))
      .filter(Boolean);
    const fxCurrencies = new Set([normalizeCurrency(reportingCurrency)]);

    for (const subscription of customer.subscriptions) {
      fxCurrencies.add(normalizeCurrency(latestMovementCurrencyMap.get(subscription.id) || subscription.currency));
    }
    for (const movement of mrrMovements) {
      fxCurrencies.add(normalizeCurrency(movement.currency));
    }
    for (const invoice of invoices) {
      fxCurrencies.add(normalizeCurrency(invoice.currency));
      for (const lineItem of invoice.lineItems) {
        fxCurrencies.add(normalizeCurrency(lineItem.currency || invoice.currency));
      }
    }
    for (const charge of customer.charges) {
      fxCurrencies.add(normalizeCurrency(charge.settlementCurrency || charge.currency));
    }
    for (const bucket of ltvBuckets) {
      fxCurrencies.add(normalizeCurrency(bucket.currency));
    }

    const minFxDate = fxDates.length ? new Date(Math.min(...fxDates.map((date) => new Date(date).getTime()))) : currentDate;
    const maxFxDate = fxDates.length ? new Date(Math.max(...fxDates.map((date) => new Date(date).getTime()))) : currentDate;
    const { index: fxIndex } = await loadFxRateIndex([...fxCurrencies], minFxDate, maxFxDate, prisma);

    const convertAmount = (amount, sourceCurrency, date = currentDate) =>
      Number(
        convertMinorUnitsWithIndex(
          amount,
          normalizeCurrency(sourceCurrency),
          reportingCurrency,
          date,
          fxIndex
        ).amount || 0
      );

    const reportingMrr = customer.subscriptions.reduce(
      (sum, subscription) =>
        sum +
        convertAmount(
          Math.max(0, Number(ledgerMrrMap.get(subscription.id) || 0)),
          latestMovementCurrencyMap.get(subscription.id) || subscription.currency,
          currentDate
        ),
      0
    );

    const reportingLtv = ltvBuckets.reduce(
      (sum, bucket) =>
        sum +
        convertAmount(
          Number(bucket.amount || 0),
          bucket.currency,
          toValidDateOrNull(bucket.fxDate) || currentDate
        ),
      0
    );

    const pagedSubscriptions = customer.subscriptions.slice(0, limit);
    const pagedCharges = customer.charges.slice(0, limit);
    const pagedMovements = mrrMovements.slice(0, limit);
    const pagedInvoices = invoices.slice(0, limit);

    // Format response
    const response = {
      customer: {
        id: customer.id,
        platformId: customer.platformId,
        email: customer.email,
        name: customer.name,
        country: customer.country,
        platformCreatedAt: customer.platformCreatedAt,
        firstChargeAt: customer.firstChargeAt,
        lastChargeAt: customer.lastChargeAt,
        churnedAt: customer.churnedAt,
        mrr: reportingMrr,
        totalMrr: reportingMrr,
        ltv: reportingLtv,
        subscriptionCount: analytics.subscriptionCount,
        payingSubscriptionCount: analytics.payingSubscriptionCount,
        trialingSubscriptionCount: analytics.trialingSubscriptionCount,
        atRiskSubscriptionCount: analytics.atRiskSubscriptionCount,
        isPaying: analytics.isPaying,
        isTrialing: analytics.isTrialing,
        isAtRisk: analytics.isAtRisk,
        hasLedgerGap: analytics.hasLedgerGap,
        planName,
        status: analytics.status,
      },
      subscriptions: pagedSubscriptions.map(s => ({
        id: s.id,
        platformId: s.platformId,
        status: statusMap.get(s.id) || s.status,
        mrr: convertAmount(
          Math.max(0, Number(ledgerMrrMap.get(s.id) || 0)),
          latestMovementCurrencyMap.get(s.id) || s.currency,
          currentDate
        ),
        amount: s.amount,
        reportingAmount: convertAmount(s.amount, s.currency, currentDate),
        currency: s.currency,
        interval: s.interval,
        intervalCount: s.intervalCount,
        quantity: s.quantity,
        planName: s.price?.product?.name || s.price?.nickname || null,
        startedAt: s.startedAt,
        canceledAt: s.canceledAt,
        endedAt: s.endedAt,
        trialStart: s.trialStart,
        trialEnd: s.trialEnd,
        currentPeriodStart: s.currentPeriodStart,
        currentPeriodEnd: s.currentPeriodEnd,
      })),
      charges: pagedCharges.map(c => ({
        id: c.id,
        type: c.isRefund ? 'refund' : 'charge',
        grossAmount: c.settlementGrossAmount ?? c.grossAmount,
        fee: c.settlementFee ?? c.fee,
        netAmount: c.settlementNetAmount ?? c.netAmount,
        reportingGrossAmount: convertAmount(
          c.settlementGrossAmount ?? c.grossAmount,
          c.settlementCurrency || c.currency,
          c.chargeDate || currentDate
        ),
        reportingFee: convertAmount(
          c.settlementFee ?? c.fee,
          c.settlementCurrency || c.currency,
          c.chargeDate || currentDate
        ),
        reportingNetAmount: convertAmount(
          c.settlementNetAmount ?? c.netAmount,
          c.settlementCurrency || c.currency,
          c.chargeDate || currentDate
        ),
        currency: c.settlementCurrency || c.currency,
        status: c.status,
        date: c.chargeDate,
        description: c.description,
        periodStart: c.periodStart,
        periodEnd: c.periodEnd,
        planName: c.price?.product?.name || c.price?.nickname || null,
        subscriptionPlatformId: c.subscriptionPlatformId || null,
      })),
      mrrMovements: pagedMovements.map(m => ({
        id: m.id,
        date: m.date,
        type: m.type,
        amount: convertAmount(m.amount, m.currency, m.date),
        previousMrr: convertAmount(m.previousMrr, m.currency, m.date),
        newMrr: convertAmount(m.newMrr, m.currency, m.date),
        currency: reportingCurrency,
        reason: m.reason,
        source: m.source,
        sourcePlatformId: m.sourcePlatformId,
        detectedAt: m.detectedAt,
        planName: m.newPrice?.product?.name || m.previousPrice?.product?.name || null,
        subscriptionId: m.subscriptionId,
        previousPlanName: m.previousPrice?.product?.name || null,
        newPlanName: m.newPrice?.product?.name || null,
        chargeId: m.chargeId || null,
      })),
      invoices: pagedInvoices.map(inv => ({
        id: inv.id,
        platformId: inv.platformId,
        billingReason: inv.billingReason,
        subscriptionPlatformId: inv.subscriptionPlatformId,
        total: convertAmount(inv.total, inv.currency, inv.invoiceDate || inv.periodStart || currentDate),
        amountPaid: convertAmount(inv.amountPaid, inv.currency, inv.invoiceDate || inv.periodStart || currentDate),
        nativeTotal: inv.total,
        nativeAmountPaid: inv.amountPaid,
        currency: inv.currency,
        status: inv.status,
        invoiceDate: inv.invoiceDate,
        periodStart: inv.periodStart,
        periodEnd: inv.periodEnd,
        hostedInvoiceUrl: inv.hostedInvoiceUrl,
        planName: inv.price?.product?.name || null,
        lineItems: inv.lineItems.map(li => ({
          id: li.id,
          description: li.description,
          amount: li.amount,
          currency: li.currency || inv.currency,
          isProration: li.isProration,
          isSubscription: li.isSubscription,
          periodStart: li.periodStart,
          periodEnd: li.periodEnd,
          planName: li.price?.product?.name || null,
        })),
      })),
      cursors: {
        subscriptions: customer.subscriptions.length > limit
          ? customer.subscriptions[limit - 1]?.startedAt || customer.subscriptions[limit - 1]?.createdAt || null
          : null,
        charges: customer.charges.length > limit
          ? customer.charges[limit - 1]?.chargeDate || null
          : null,
        mrrMovements: mrrMovements.length > limit
          ? mrrMovements[limit - 1]?.date || null
          : null,
        invoices: invoices.length > limit
          ? invoices[limit - 1]?.invoiceDate || invoices[limit - 1]?.createdAt || null
          : null,
      },
      meta: {
        reportingCurrency,
      },
    };

    res.json(response);
  } catch (error) {
    console.error("[API] Error fetching customer detail:", error);
    res.status(500).json({ error: "Failed to fetch customer detail" });
  }
});

async function loadOwnedCustomer(customerId, userId) {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    include: {
      integration: {
        select: {
          id: true,
          project: { select: { userId: true } },
        },
      },
    },
  });

  if (!customer || customer.integration.project.userId !== userId) {
    return null;
  }

  return customer;
}

function buildCursorWhere(field, cursor) {
  if (!cursor) return {};
  const parsed = new Date(cursor);
  if (Number.isNaN(parsed.getTime())) return {};
  return { [field]: { lt: parsed } };
}

router.get("/customer/:customerId/subscriptions", authMiddleware, async (req, res) => {
  const { customerId } = req.params;
  const limit = Math.min(Math.max(parseInt(req.query.limit || "50"), 1), 100);
  const cursor = req.query.cursor;

  try {
    const customer = await loadOwnedCustomer(customerId, req.user.id);
    if (!customer) return res.status(404).json({ error: "Customer not found" });

    const subscriptions = await prisma.subscription.findMany({
      where: {
        customerId,
        ...buildCursorWhere("startedAt", cursor),
      },
      include: {
        price: { include: { product: { select: { name: true } } } },
      },
      orderBy: { startedAt: "desc" },
      take: limit + 1,
    });

    const ledgerMrrMap = await getLatestLedgerMrrMap([customer.integration.id], prisma);
    const statusMap = await getLatestStatusMap([customer.integration.id], prisma);
    const items = subscriptions.slice(0, limit).map((sub) => ({
      id: sub.id,
      platformId: sub.platformId,
      status: statusMap.get(sub.id) || sub.status,
      mrr: Math.max(0, Number(ledgerMrrMap.get(sub.id) || 0)),
      amount: sub.amount,
      currency: sub.currency,
      interval: sub.interval,
      intervalCount: sub.intervalCount,
      quantity: sub.quantity,
      planName: sub.price?.product?.name || sub.price?.nickname || null,
      startedAt: sub.startedAt,
      canceledAt: sub.canceledAt,
      endedAt: sub.endedAt,
      trialStart: sub.trialStart,
      trialEnd: sub.trialEnd,
      currentPeriodStart: sub.currentPeriodStart,
      currentPeriodEnd: sub.currentPeriodEnd,
    }));

    const nextCursor =
      subscriptions.length > limit
        ? subscriptions[limit - 1]?.startedAt || null
        : null;

    res.json({ items, nextCursor });
  } catch (error) {
    console.error("[API] Error fetching customer subscriptions:", error);
    res.status(500).json({ error: "Failed to fetch customer subscriptions" });
  }
});

router.get("/customer/:customerId/charges", authMiddleware, async (req, res) => {
  const { customerId } = req.params;
  const limit = Math.min(Math.max(parseInt(req.query.limit || "50"), 1), 100);
  const cursor = req.query.cursor;

  try {
    const customer = await loadOwnedCustomer(customerId, req.user.id);
    if (!customer) return res.status(404).json({ error: "Customer not found" });

    const charges = await prisma.charge.findMany({
      where: {
        customerId,
        ...buildCursorWhere("chargeDate", cursor),
      },
      include: {
        price: { include: { product: { select: { name: true } } } },
      },
      orderBy: { chargeDate: "desc" },
      take: limit + 1,
    });

    const items = charges.slice(0, limit).map((charge) => ({
      id: charge.id,
      type: charge.isRefund ? "refund" : "charge",
      grossAmount: charge.grossAmount,
      fee: charge.fee,
      netAmount: charge.netAmount,
      currency: charge.currency,
      status: charge.status,
      date: charge.chargeDate,
      description: charge.description,
      periodStart: charge.periodStart,
      periodEnd: charge.periodEnd,
      planName: charge.price?.product?.name || charge.price?.nickname || null,
      subscriptionPlatformId: charge.subscriptionPlatformId || null,
    }));

    const nextCursor =
      charges.length > limit ? charges[limit - 1]?.chargeDate || null : null;

    res.json({ items, nextCursor });
  } catch (error) {
    console.error("[API] Error fetching customer charges:", error);
    res.status(500).json({ error: "Failed to fetch customer charges" });
  }
});

router.get("/customer/:customerId/invoices", authMiddleware, async (req, res) => {
  const { customerId } = req.params;
  const limit = Math.min(Math.max(parseInt(req.query.limit || "50"), 1), 100);
  const cursor = req.query.cursor;

  try {
    const customer = await loadOwnedCustomer(customerId, req.user.id);
    if (!customer) return res.status(404).json({ error: "Customer not found" });

    const invoices = await prisma.invoice.findMany({
      where: {
        customerId,
        ...buildCursorWhere("invoiceDate", cursor),
      },
      include: {
        lineItems: {
          include: { price: { include: { product: { select: { name: true } } } } },
        },
        price: { include: { product: { select: { name: true } } } },
      },
      orderBy: { invoiceDate: "desc" },
      take: limit + 1,
    });

    const items = invoices.slice(0, limit).map((inv) => ({
      id: inv.id,
      platformId: inv.platformId,
      billingReason: inv.billingReason,
      subscriptionPlatformId: inv.subscriptionPlatformId,
      total: inv.total,
      amountPaid: inv.amountPaid,
      currency: inv.currency,
      status: inv.status,
      invoiceDate: inv.invoiceDate,
      periodStart: inv.periodStart,
      periodEnd: inv.periodEnd,
      hostedInvoiceUrl: inv.hostedInvoiceUrl,
      planName: inv.price?.product?.name || null,
      lineItems: inv.lineItems.map((lineItem) => ({
        id: lineItem.id,
        description: lineItem.description,
        amount: lineItem.amount,
        isProration: lineItem.isProration,
        isSubscription: lineItem.isSubscription,
        periodStart: lineItem.periodStart,
        periodEnd: lineItem.periodEnd,
        planName: lineItem.price?.product?.name || null,
      })),
    }));

    const nextCursor =
      invoices.length > limit ? invoices[limit - 1]?.invoiceDate || null : null;

    res.json({ items, nextCursor });
  } catch (error) {
    console.error("[API] Error fetching customer invoices:", error);
    res.status(500).json({ error: "Failed to fetch customer invoices" });
  }
});

router.get("/customer/:customerId/activities", authMiddleware, async (req, res) => {
  const { customerId } = req.params;
  const limit = Math.min(Math.max(parseInt(req.query.limit || "50"), 1), 100);
  const cursor = req.query.cursor;

  try {
    const customer = await loadOwnedCustomer(customerId, req.user.id);
    if (!customer) return res.status(404).json({ error: "Customer not found" });

    const beforeDate = cursor ? new Date(cursor) : null;
    const dateFilter = beforeDate && !Number.isNaN(beforeDate.getTime())
      ? { lt: beforeDate }
      : undefined;

    const subscriptionIds = await prisma.subscription.findMany({
      where: { customerId },
      select: { id: true },
    });
    const subIdList = subscriptionIds.map((sub) => sub.id);

    const [movements, charges, invoices] = await Promise.all([
      subIdList.length
        ? prisma.mrrMovement.findMany({
            where: {
              subscriptionId: { in: subIdList },
              ...(dateFilter ? { date: dateFilter } : {}),
            },
            orderBy: { date: "desc" },
            take: limit,
            include: {
              newPrice: { include: { product: { select: { name: true } } } },
              previousPrice: { include: { product: { select: { name: true } } } },
            },
          })
        : [],
      prisma.charge.findMany({
        where: {
          customerId,
          ...(dateFilter ? { chargeDate: dateFilter } : {}),
        },
        orderBy: { chargeDate: "desc" },
        take: limit,
      }),
      prisma.invoice.findMany({
        where: {
          customerId,
          ...(dateFilter ? { invoiceDate: dateFilter } : {}),
        },
        orderBy: { invoiceDate: "desc" },
        take: limit,
      }),
    ]);

    const activityItems = [
      ...movements.map((movement) => ({
        type: "movement",
        date: movement.date,
        payload: {
          id: movement.id,
          movementType: movement.type,
          amount: movement.amount,
          previousMrr: movement.previousMrr,
          newMrr: movement.newMrr,
          reason: movement.reason,
          source: movement.source,
          sourcePlatformId: movement.sourcePlatformId,
          detectedAt: movement.detectedAt,
          previousPlanName: movement.previousPrice?.product?.name || null,
          newPlanName: movement.newPrice?.product?.name || null,
          subscriptionId: movement.subscriptionId,
        },
      })),
      ...charges.map((charge) => ({
        type: "charge",
        date: charge.chargeDate,
        payload: {
          id: charge.id,
          chargeType: charge.isRefund ? "refund" : "charge",
          grossAmount: charge.grossAmount,
          fee: charge.fee,
          netAmount: charge.netAmount,
          currency: charge.currency,
          status: charge.status,
          description: charge.description,
        },
      })),
      ...invoices.map((invoice) => ({
        type: "invoice",
        date: invoice.invoiceDate || invoice.createdAt,
        payload: {
          id: invoice.id,
          platformId: invoice.platformId,
          billingReason: invoice.billingReason,
          total: invoice.total,
          amountPaid: invoice.amountPaid,
          currency: invoice.currency,
          status: invoice.status,
        },
      })),
    ]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, limit);

    const nextCursor =
      activityItems.length === limit
        ? activityItems[activityItems.length - 1]?.date || null
        : null;

    res.json({ items: activityItems, nextCursor });
  } catch (error) {
    console.error("[API] Error fetching customer activities:", error);
    res.status(500).json({ error: "Failed to fetch customer activities" });
  }
});

module.exports = router;
