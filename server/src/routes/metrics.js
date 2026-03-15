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
const { handleAuthDatabaseError } = require("../lib/authDb");
const { subDays } = require("date-fns");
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
function emptyMetricsResponse() {
  return {
    summary: {
      mrr: 0, arr: 0, activeCustomers: 0, activeSubscriptions: 0,
      payingCustomers: 0, trialingCustomers: 0, atRiskCustomers: 0,
      payingSubscriptions: 0, trialingSubscriptions: 0, atRiskSubscriptions: 0,
      churnRate: 0, mrrChurnRate: 0, arpu: 0,
      netRevenue: 0, grossRevenue: 0, fees: 0, refunds: 0,
    },
    movement: {
      newMrr: 0, expansionMrr: 0, contractionMrr: 0,
      churnedMrr: 0, reactivationMrr: 0, netMrr: 0,
    },
    history: [],
  };
}

function emptyArpuResponse() {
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
  };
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
    churnedMrr: 0, reactivationMrr: 0, netMrr: 0,
  };
  for (const s of snapshots) {
    movement.newMrr += s.newMrr || 0;
    movement.expansionMrr += s.expansionMrr || 0;
    movement.contractionMrr += s.contractionMrr || 0;
    movement.churnedMrr += s.churnedMrr || 0;
    movement.reactivationMrr += s.reactivationMrr || 0;
  }
  movement.netMrr = movement.newMrr + movement.expansionMrr + movement.reactivationMrr
    - movement.contractionMrr - movement.churnedMrr;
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

async function calculateSummaryChurnRatesForRange(integrationIds, start, end) {
  if (!integrationIds?.length) {
    return { churnRate: 0, mrrChurnRate: 0 };
  }
  return calculateChurnedMrrRateForRange(integrationIds, start, end, prisma);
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
function buildMonthlyCashflow(charges, intervalMap) {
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
    if (charge.isRefund) {
      bucket.refunds += Math.abs(charge.grossAmount || 0);
    } else {
      let interval = charge.price?.interval || null;
      if (!interval && charge.subscriptionPlatformId) {
        interval = intervalMap.get(charge.subscriptionPlatformId) || null;
      }
      if (interval === 'year') bucket.yearlyGross += charge.grossAmount || 0;
      else if (interval === 'month') bucket.monthlyGross += charge.grossAmount || 0;
      else bucket.onetimeGross += charge.grossAmount || 0;
      bucket.fees += charge.fee || 0;
    }
  }
  for (const b of monthlyMap.values()) {
    b.netCash = b.yearlyGross + b.monthlyGross + b.onetimeGross - b.fees - b.refunds;
  }
  return Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));
}

// ============================================================================
// Middleware
// ============================================================================

/**
 * Auth middleware for metrics routes
 */
async function resolveSupabaseUserFromToken(token) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseApiKey =
    process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseApiKey) {
    throw new Error(
      "Supabase auth config missing. Set SUPABASE_URL and SUPABASE_ANON_KEY/SUPABASE_SERVICE_ROLE_KEY."
    );
  }

  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: supabaseApiKey,
    },
  });

  if (!response.ok) {
    return null;
  }

  return response.json();
}

async function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ error: 'No token provided' });
  }

  let supabaseUser = null;
  try {
    supabaseUser = await resolveSupabaseUserFromToken(token);
  } catch (error) {
    console.error("[API] Failed to validate Supabase token:", error.message);
    return res.status(500).json({ error: "Auth configuration error" });
  }

  if (!supabaseUser?.id) {
    return res.status(401).json({ error: "Invalid token" });
  }

  let user = null;
  try {
    user = await prisma.user.findUnique({
      where: { supabaseId: supabaseUser.id },
    });
  } catch (error) {
    return handleAuthDatabaseError(res, "Metrics", error);
  }

  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  req.user = user;
  next();
}

/**
 * GET /api/metrics/portfolio
 *
 * Returns combined metrics across ALL user's projects
 * This is the "portfolio view" - aggregate of all connected integrations
 */
router.get("/portfolio", authMiddleware, async (req, res) => {
  try {
    const integrationIds = await getUserIntegrationIds(req.user.id);

    if (integrationIds.length === 0) {
      return res.json(emptyMetricsResponse());
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);

    // Get latest snapshots for summary (one per integration)
    const latestSnapshots = await prisma.dailySnapshot.findMany({
      where: { integrationId: { in: integrationIds } },
      orderBy: { date: 'desc' },
      take: integrationIds.length,
      distinct: ['integrationId'],
    });

    // Aggregate summary from latest snapshots
    const summary = {
      mrr: 0, arr: 0, activeCustomers: 0, activeSubscriptions: 0,
      payingCustomers: 0, trialingCustomers: 0, atRiskCustomers: 0,
      payingSubscriptions: 0, trialingSubscriptions: 0, atRiskSubscriptions: 0,
      churnRate: 0, mrrChurnRate: 0, arpu: 0,
      netRevenue: 0, grossRevenue: 0, fees: 0, refunds: 0,
    };
    for (const s of latestSnapshots) {
      summary.mrr += s.mrr || 0;
      summary.arr += s.arr || 0;
      summary.activeCustomers += s.activeCustomers || 0;
      summary.activeSubscriptions += s.activeSubscriptions || 0;
      summary.payingCustomers += s.payingCustomers || 0;
      summary.trialingCustomers += s.trialingCustomers || 0;
      summary.atRiskCustomers += s.atRiskCustomers || 0;
      summary.payingSubscriptions += s.payingSubscriptions || 0;
      summary.trialingSubscriptions += s.trialingSubscriptions || 0;
      summary.atRiskSubscriptions += s.atRiskSubscriptions || 0;
    }

    // Get history snapshots for the selected period
    const historySnapshots = await prisma.dailySnapshot.findMany({
      where: { integrationId: { in: integrationIds }, date: { gte: start, lte: end } },
      orderBy: { date: 'asc' },
    });

    // Derived metrics
    summary.arpu = summary.activeCustomers > 0 ? Math.round(summary.mrr / summary.activeCustomers) : 0;
    const { churnRate, mrrChurnRate } = await calculateSummaryChurnRatesForRange(
      integrationIds,
      start,
      end
    );
    summary.churnRate = churnRate;
    summary.mrrChurnRate = mrrChurnRate;
    Object.assign(summary, sumPeriodRevenue(historySnapshots));

    const movement = aggregateSnapshotMovements(historySnapshots);
    const history = groupSnapshotsByDate(historySnapshots, { start, end });

    res.json({ summary, movement, history });
  } catch (error) {
    console.error("[API] Error fetching portfolio metrics:", error);
    res.status(500).json({ error: "Failed to fetch portfolio metrics" });
  }
});

router.get("/portfolio/arpu", authMiddleware, async (req, res) => {
  try {
    const integrationIds = await getUserIntegrationIds(req.user.id);

    if (integrationIds.length === 0) {
      return res.json(emptyArpuResponse());
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
    const previous = await resolvePreviousDateRangeFromQuery(req.query, integrationIds);

    const [currentData, previousData] = await Promise.all([
      getArpuAnalytics({ integrationIds, start, end }, prisma),
      getArpuAnalytics(
        {
          integrationIds,
          start: previous.start,
          end: previous.end,
        },
        prisma
      ),
    ]);

    return res.json({
      summary: currentData.summary,
      comparison: buildArpuComparison(currentData.summary, previousData.summary),
      history: currentData.history,
    });
  } catch (error) {
    console.error("[API] Error fetching portfolio ARPU metrics:", error);
    return res.status(500).json({ error: "Failed to fetch ARPU metrics" });
  }
});

router.get("/portfolio/ltv", authMiddleware, async (req, res) => {
  try {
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

    const result = await getEnrichedCustomers(integrationIds, options);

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

    const result = await getEnrichedCustomers(integrationIds, options);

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

    const result = await getEnrichedCustomers([integrationId], options);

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
      return res.json(emptyArpuResponse());
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
    const previous = await resolvePreviousDateRangeFromQuery(req.query, integrationIds);

    const [currentData, previousData] = await Promise.all([
      getArpuAnalytics({ integrationIds, start, end }, prisma),
      getArpuAnalytics(
        {
          integrationIds,
          start: previous.start,
          end: previous.end,
        },
        prisma
      ),
    ]);

    return res.json({
      summary: currentData.summary,
      comparison: buildArpuComparison(currentData.summary, previousData.summary),
      history: currentData.history,
    });
  } catch (error) {
    console.error("[API] Error fetching project ARPU metrics:", error);
    return res.status(500).json({ error: "Failed to fetch ARPU metrics" });
  }
});

router.get("/integration/:integrationId/arpu", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;

  try {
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
      getArpuAnalytics({ integrationIds: [integrationId], start, end }, prisma),
      getArpuAnalytics(
        {
          integrationIds: [integrationId],
          start: previous.start,
          end: previous.end,
        },
        prisma
      ),
    ]);

    return res.json({
      summary: currentData.summary,
      comparison: buildArpuComparison(currentData.summary, previousData.summary),
      history: currentData.history,
    });
  } catch (error) {
    console.error("[API] Error fetching integration ARPU metrics:", error);
    return res.status(500).json({ error: "Failed to fetch ARPU metrics" });
  }
});

router.get("/plan/:priceId/arpu", authMiddleware, async (req, res) => {
  const { priceId } = req.params;

  try {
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
        },
        prisma
      ),
    ]);

    return res.json({
      summary: currentData.summary,
      comparison: buildArpuComparison(currentData.summary, previousData.summary),
      history: currentData.history,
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
    const mrrMovements = subscriptionIds.length > 0 ? await prisma.mrrMovement.findMany({
      where: { subscriptionId: { in: subscriptionIds } },
      include: {
        newPrice: { include: { product: { select: { name: true } } } },
        previousPrice: { include: { product: { select: { name: true } } } },
      },
      orderBy: { date: 'desc' },
      take: limit + 1,
    }) : [];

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
        mrr,
        totalMrr: analytics.totalMrr,
        ltv,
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
        mrr: Math.max(0, Number(ledgerMrrMap.get(s.id) || 0)),
        amount: s.amount,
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
        grossAmount: c.grossAmount,
        fee: c.fee,
        netAmount: c.netAmount,
        currency: c.currency,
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
        amount: m.amount,
        previousMrr: m.previousMrr,
        newMrr: m.newMrr,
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
        total: inv.total,
        amountPaid: inv.amountPaid,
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

/**
 * GET /api/metrics/project/:projectId
 *
 * Returns metrics for a specific project (aggregated across its integrations)
 */
router.get("/project/:projectId", authMiddleware, async (req, res) => {
  const { projectId } = req.params;

  try {
    // Verify user owns this project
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
      return res.status(404).json({ error: 'Project not found' });
    }

    const integrationIds = project.integrations.map(i => i.id);
    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);

    if (integrationIds.length === 0) {
      return res.json(emptyMetricsResponse());
    }

    // Get latest snapshots for summary (one per integration)
    const latestSnapshots = await prisma.dailySnapshot.findMany({
      where: { integrationId: { in: integrationIds } },
      orderBy: { date: 'desc' },
      take: integrationIds.length,
      distinct: ['integrationId'],
    });

    // Aggregate summary from latest snapshots
    const summary = {
      mrr: 0, arr: 0, activeCustomers: 0, activeSubscriptions: 0,
      payingCustomers: 0, trialingCustomers: 0, atRiskCustomers: 0,
      payingSubscriptions: 0, trialingSubscriptions: 0, atRiskSubscriptions: 0,
      churnRate: 0, mrrChurnRate: 0, arpu: 0,
      netRevenue: 0, grossRevenue: 0, fees: 0, refunds: 0,
    };
    for (const s of latestSnapshots) {
      summary.mrr += s.mrr || 0;
      summary.arr += s.arr || 0;
      summary.activeCustomers += s.activeCustomers || 0;
      summary.activeSubscriptions += s.activeSubscriptions || 0;
      summary.payingCustomers += s.payingCustomers || 0;
      summary.trialingCustomers += s.trialingCustomers || 0;
      summary.atRiskCustomers += s.atRiskCustomers || 0;
      summary.payingSubscriptions += s.payingSubscriptions || 0;
      summary.trialingSubscriptions += s.trialingSubscriptions || 0;
      summary.atRiskSubscriptions += s.atRiskSubscriptions || 0;
    }

    // Get history snapshots for the selected period
    const historySnapshots = await prisma.dailySnapshot.findMany({
      where: { integrationId: { in: integrationIds }, date: { gte: start, lte: end } },
      orderBy: { date: 'asc' },
    });

    // Derived metrics
    summary.arpu = summary.activeCustomers > 0 ? Math.round(summary.mrr / summary.activeCustomers) : 0;
    const { churnRate, mrrChurnRate } = await calculateSummaryChurnRatesForRange(
      integrationIds,
      start,
      end
    );
    summary.churnRate = churnRate;
    summary.mrrChurnRate = mrrChurnRate;
    Object.assign(summary, sumPeriodRevenue(historySnapshots));

    const movement = aggregateSnapshotMovements(historySnapshots);
    const history = groupSnapshotsByDate(historySnapshots, { start, end });

    res.json({ summary, movement, history });
  } catch (error) {
    console.error("[API] Error fetching project metrics:", error);
    res.status(500).json({ error: "Failed to fetch project metrics" });
  }
});

/**
 * GET /api/metrics/integration/:integrationId
 *
 * Returns metrics for a specific integration
 * Useful for showing per-provider breakdown
 */
router.get("/integration/:integrationId", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;

  try {
    // Verify user owns this integration
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId },
      include: {
        project: { select: { userId: true } },
      },
    });

    if (!integration || integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: 'Integration not found' });
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, [integrationId]);

    // Get latest snapshot for summary
    const latestSnapshot = await prisma.dailySnapshot.findFirst({
      where: { integrationId },
      orderBy: { date: 'desc' },
    });

    const summary = latestSnapshot ? {
      mrr: latestSnapshot.mrr || 0,
      arr: latestSnapshot.arr || 0,
      activeCustomers: latestSnapshot.activeCustomers || 0,
      activeSubscriptions: latestSnapshot.activeSubscriptions || 0,
      payingCustomers: latestSnapshot.payingCustomers || 0,
      trialingCustomers: latestSnapshot.trialingCustomers || 0,
      atRiskCustomers: latestSnapshot.atRiskCustomers || 0,
      payingSubscriptions: latestSnapshot.payingSubscriptions || 0,
      trialingSubscriptions: latestSnapshot.trialingSubscriptions || 0,
      atRiskSubscriptions: latestSnapshot.atRiskSubscriptions || 0,
      churnRate: 0,
      mrrChurnRate: 0,
      arpu: latestSnapshot.activeCustomers > 0 ? Math.round(latestSnapshot.mrr / latestSnapshot.activeCustomers) : 0,
      netRevenue: 0, grossRevenue: 0, fees: 0, refunds: 0,
    } : {
      mrr: 0, arr: 0, activeCustomers: 0, activeSubscriptions: 0,
      payingCustomers: 0, trialingCustomers: 0, atRiskCustomers: 0,
      payingSubscriptions: 0, trialingSubscriptions: 0, atRiskSubscriptions: 0,
      churnRate: 0, mrrChurnRate: 0, arpu: 0,
      netRevenue: 0, grossRevenue: 0, fees: 0, refunds: 0,
    };

    // Get history for the selected period
    const historySnapshots = await prisma.dailySnapshot.findMany({
      where: { integrationId, date: { gte: start, lte: end } },
      orderBy: { date: 'asc' },
    });

    const { churnRate, mrrChurnRate } = await calculateSummaryChurnRatesForRange(
      [integrationId],
      start,
      end
    );
    summary.churnRate = churnRate;
    summary.mrrChurnRate = mrrChurnRate;

    // Revenue: sum across the period
    Object.assign(summary, sumPeriodRevenue(historySnapshots));

    const movement = aggregateSnapshotMovements(historySnapshots);

    // Single-integration: no need to group by date, just format
    let history = historySnapshots.map(s => ({
      date: s.date.toISOString().split('T')[0],
      mrr: s.mrr || 0, arr: s.arr || 0,
      activeCustomers: s.activeCustomers || 0, activeSubscriptions: s.activeSubscriptions || 0,
      payingCustomers: s.payingCustomers || 0,
      trialingCustomers: s.trialingCustomers || 0,
      atRiskCustomers: s.atRiskCustomers || 0,
      payingSubscriptions: s.payingSubscriptions || 0,
      trialingSubscriptions: s.trialingSubscriptions || 0,
      atRiskSubscriptions: s.atRiskSubscriptions || 0,
      grossRevenue: s.grossRevenue || 0, netRevenue: s.netRevenue || 0,
      fees: s.fees || 0, refunds: s.refunds || 0,
      newMrr: s.newMrr || 0, expansionMrr: s.expansionMrr || 0,
      contractionMrr: s.contractionMrr || 0, churnedMrr: s.churnedMrr || 0,
      reactivationMrr: s.reactivationMrr || 0,
      newSubscriptions: s.newSubscriptions || 0,
      newCustomers: s.newCustomers || 0,
      churnedCustomers: s.churnedCustomers || 0,
      churnedSubscriptions: s.churnedSubscriptions || 0,
      expansionSubscriptions: s.expansionSubscriptions || 0,
      contractionSubscriptions: s.contractionSubscriptions || 0,
      reactivationSubscriptions: s.reactivationSubscriptions || 0,
      mrrChurnRate: s.mrrChurnRate || 0,
    }));

    res.json({ summary, movement, history });
  } catch (error) {
    console.error("[API] Error fetching integration metrics:", error);
    res.status(500).json({ error: "Failed to fetch integration metrics" });
  }
});

/**
 * GET /api/metrics/plan/:priceId
 *
 * Returns metrics for a specific plan (price).
 * This enables plan-level analytics showing:
 * - MRR from this specific plan
 * - New subscriptions to this plan
 * - Expansion (upgrades TO this plan)
 * - Contraction (downgrades FROM this plan)
 * - Churn from this plan
 * - Reactivation to this plan
 */
router.get("/plan/:priceId", authMiddleware, async (req, res) => {
  const { priceId } = req.params;

  try {
    // Get the price and verify user owns it
    const price = await prisma.price.findUnique({
      where: { id: priceId },
      include: {
        product: { select: { name: true } },
        integration: {
          include: {
            project: { select: { userId: true, id: true } },
          },
        },
      },
    });

    if (!price || price.integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: 'Plan not found' });
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, [price.integrationId]);

    // Get all subscriptions for this price (to get their IDs for movement queries)
    const subscriptions = await prisma.subscription.findMany({
      where: { priceId },
      select: { id: true, status: true, customerId: true },
    });
    // Filter to get active subscription IDs for current MRR calculation
    const activeSubscriptions = subscriptions.filter(s => ['active', 'trialing', 'past_due'].includes(s.status));
    const payingSubscriptionsOnly = activeSubscriptions.filter(s => ['active', 'past_due'].includes(s.status));
    const trialingSubscriptionsOnly = activeSubscriptions.filter(s => s.status === 'trialing');
    const atRiskSubscriptionsOnly = activeSubscriptions.filter(s => s.status === 'past_due');
    const activeSubscriptionIds = activeSubscriptions.map(s => s.id);

    // Calculate currentMrr from MrrMovement table
    // Get the latest movement for each active subscription and use its newMrr value
    let currentMrr = 0;
    if (activeSubscriptionIds.length > 0) {
      // Get the latest movement for each active subscription
      const latestMovements = await prisma.mrrMovement.findMany({
        where: {
          subscriptionId: { in: activeSubscriptionIds },
        },
        orderBy: { date: 'desc' },
        distinct: ['subscriptionId'],
        select: { subscriptionId: true, newMrr: true },
      });

      // Sum the newMrr from the latest movement for each subscription
      currentMrr = latestMovements.reduce((sum, m) => sum + (m.newMrr || 0), 0);
    }

    // Get unique customer count from active subscriptions
    const payingCustomerIds = new Set(payingSubscriptionsOnly.map(s => s.customerId));
    const trialingCustomerIdsRaw = new Set(trialingSubscriptionsOnly.map(s => s.customerId));
    const trialingCustomerIds = new Set(
      [...trialingCustomerIdsRaw].filter((id) => !payingCustomerIds.has(id))
    );
    const atRiskCustomerIds = new Set(atRiskSubscriptionsOnly.map(s => s.customerId));
    const activeCustomers = payingCustomerIds.size + trialingCustomerIds.size;
    const activeSubscriptionCount = activeSubscriptions.length;

    // Build summary
    const summary = {
      mrr: currentMrr,
      arr: currentMrr * 12,
      activeCustomers,
      activeSubscriptions: activeSubscriptionCount,
      payingCustomers: payingCustomerIds.size,
      trialingCustomers: trialingCustomerIds.size,
      atRiskCustomers: atRiskCustomerIds.size,
      payingSubscriptions: payingSubscriptionsOnly.length,
      trialingSubscriptions: trialingSubscriptionsOnly.length,
      atRiskSubscriptions: atRiskSubscriptionsOnly.length,
      churnRate: 0, // Will calculate below
      mrrChurnRate: 0,
      arpu: activeCustomers > 0 ? Math.round(currentMrr / activeCustomers) : 0,
      netRevenue: 0,
      grossRevenue: 0,
      fees: 0,
      refunds: 0,
    };

    // Get revenue for this price in the period
    const revenueStats = await prisma.charge.aggregate({
      where: {
        priceId,
        status: 'succeeded',
        isRefund: false,
        chargeDate: { gte: start, lte: end },
      },
      _sum: { grossAmount: true, netAmount: true, fee: true },
    });

    summary.grossRevenue = revenueStats._sum.grossAmount || 0;
    summary.netRevenue = revenueStats._sum.netAmount || 0;
    summary.fees = revenueStats._sum.fee || 0;

    // Get refunds for this price
    const refundStats = await prisma.charge.aggregate({
      where: {
        priceId,
        isRefund: true,
        chargeDate: { gte: start, lte: end },
      },
      _sum: { grossAmount: true },
    });
    summary.refunds = Math.abs(refundStats._sum.grossAmount || 0);

    // Get all movements related to this plan in the period
    // This captures movements even from subscriptions that have since changed plans
    const historicalMovements = await prisma.mrrMovement.findMany({
      where: {
        OR: [
          { newPriceId: priceId },
          { previousPriceId: priceId },
        ],
        date: { gte: start, lte: end },
      },
      orderBy: { date: 'asc' },
    });

    // Build movement summary from individual movements using plan-level impact
    // (consistent with the per-day history calculation below)
    const movement = {
      newMrr: 0,
      expansionMrr: 0,
      contractionMrr: 0,
      churnedMrr: 0,
      reactivationMrr: 0,
      netMrr: 0,
      // Plan-specific expansion direction tracking
      expansionToMrr: 0,
      expansionFromMrr: 0,
      expansionToSubscriptions: 0,
      expansionFromSubscriptions: 0,
      // Plan-specific contraction direction tracking
      contractionToMrr: 0,
      contractionFromMrr: 0,
      contractionToSubscriptions: 0,
      contractionFromSubscriptions: 0,
    };

    for (const m of historicalMovements) {
      const isTo = m.newPriceId === priceId;
      const isFrom = m.previousPriceId === priceId;

      if (isTo && isFrom) {
        // Same-plan change (e.g., quantity change)
        if (m.newMrr > m.previousMrr) {
          movement.expansionMrr += m.newMrr - m.previousMrr;
          movement.expansionToMrr += m.newMrr - m.previousMrr;
          movement.expansionToSubscriptions += 1;
        } else {
          movement.contractionMrr += m.previousMrr - m.newMrr;
          movement.contractionFromMrr += m.previousMrr - m.newMrr;
          movement.contractionFromSubscriptions += 1;
        }
      } else if (isTo) {
        switch (m.type) {
          case 'NEW':
            movement.newMrr += m.newMrr;
            break;
          case 'REACTIVATION':
            movement.reactivationMrr += m.newMrr;
            break;
          default: // EXPANSION or CONTRACTION landing here = gain for this plan
            movement.expansionMrr += m.newMrr;
            if (m.type === 'EXPANSION') {
              movement.expansionToMrr += m.newMrr;
              movement.expansionToSubscriptions += 1;
            }
            if (m.type === 'CONTRACTION') {
              movement.contractionToMrr += m.newMrr;
              movement.contractionToSubscriptions += 1;
            }
            break;
        }
      } else if (isFrom) {
        switch (m.type) {
          case 'CHURN':
            movement.churnedMrr += m.previousMrr;
            break;
          default: // EXPANSION or CONTRACTION leaving here = loss for this plan
            movement.contractionMrr += m.previousMrr;
            if (m.type === 'EXPANSION') {
              movement.expansionFromMrr += m.previousMrr;
              movement.expansionFromSubscriptions += 1;
            }
            if (m.type === 'CONTRACTION') {
              movement.contractionFromMrr += m.previousMrr;
              movement.contractionFromSubscriptions += 1;
            }
            break;
        }
      }
    }

    movement.netMrr = movement.newMrr + movement.expansionMrr + movement.reactivationMrr
      - movement.contractionMrr - movement.churnedMrr;

    // Get historical charges for this price to populate cashflow data
    const historicalCharges = await prisma.charge.findMany({
      where: {
        priceId,
        status: 'succeeded',
        isRefund: false,
        chargeDate: { gte: start, lte: end },
      },
      select: { chargeDate: true, grossAmount: true, netAmount: true, fee: true },
    });

    // Get historical refunds for this price
    const historicalRefunds = await prisma.charge.findMany({
      where: {
        priceId,
        isRefund: true,
        chargeDate: { gte: start, lte: end },
      },
      select: { chargeDate: true, grossAmount: true },
    });

    // Calculate the plan-specific impact of each movement.
    // m.amount is the subscription-level delta (newMrr - previousMrr), but for a
    // specific plan's MRR we need to know if the movement adds or removes MRR
    // from THIS plan:
    //   - newPriceId === priceId: this plan GAINS newMrr
    //   - previousPriceId === priceId: this plan LOSES previousMrr
    //   - both match (same plan expansion/contraction): net = newMrr - previousMrr
    function getPlanImpact(m) {
      const isTo = m.newPriceId === priceId;
      const isFrom = m.previousPriceId === priceId;
      if (isTo && isFrom) return m.newMrr - m.previousMrr; // same-plan change
      if (isTo) return m.newMrr;        // gained this customer's new MRR
      if (isFrom) return -m.previousMrr; // lost this customer's previous MRR
      return 0;
    }

    // Group movements by date and calculate running MRR
    const historyByDate = {};

    // CRITICAL: Sort movements chronologically for accurate reverse calculation
    historicalMovements.sort((a, b) => a.date.getTime() - b.date.getTime());

    // Validate sorting in development mode
    if (process.env.NODE_ENV !== 'production') {
      for (let i = 1; i < historicalMovements.length; i++) {
        if (historicalMovements[i].date < historicalMovements[i - 1].date) {
          console.error('[PLAN ROUTE] Movements not sorted chronologically. This will cause incorrect MRR calculations.');
          throw new Error('Historical movements must be sorted by date');
        }
      }
    }

    // Calculate what MRR was at the start by reversing all movements
    let runningMrr = currentMrr;
    for (let i = historicalMovements.length - 1; i >= 0; i--) {
      runningMrr -= getPlanImpact(historicalMovements[i]);
    }

    // Generate date range
    const dates = [];
    const currentDate = new Date(start);
    while (currentDate <= end) {
      dates.push(currentDate.toISOString().split('T')[0]);
      currentDate.setUTCDate(currentDate.getUTCDate() + 1);
    }

    // Initialize all dates
    for (const dateKey of dates) {
      historyByDate[dateKey] = {
        date: dateKey,
        mrr: 0,
        arr: 0,
        activeCustomers: 0,
        activeSubscriptions: 0,
        payingCustomers: 0,
        trialingCustomers: 0,
        atRiskCustomers: 0,
        payingSubscriptions: 0,
        trialingSubscriptions: 0,
        atRiskSubscriptions: 0,
        grossRevenue: 0,
        netRevenue: 0,
        fees: 0,
        refunds: 0,
        newMrr: 0,
        expansionMrr: 0,
        contractionMrr: 0,
        churnedMrr: 0,
        reactivationMrr: 0,
        newSubscriptions: 0,
        newCustomers: 0,
        churnedCustomers: 0,
        churnedSubscriptions: 0,
        expansionSubscriptions: 0,
        expansionToMrr: 0,
        expansionFromMrr: 0,
        expansionToSubscriptions: 0,
        expansionFromSubscriptions: 0,
        contractionToMrr: 0,
        contractionFromMrr: 0,
        contractionToSubscriptions: 0,
        contractionFromSubscriptions: 0,
        contractionSubscriptions: 0,
        reactivationSubscriptions: 0,
        mrrChurnRate: 0,
      };
    }

    // Fill in movement data (for the per-day breakdown bars)
    // Categorize from THIS plan's perspective
    for (const m of historicalMovements) {
      const dateKey = m.date.toISOString().split('T')[0];
      if (!historyByDate[dateKey]) continue;

      const isTo = m.newPriceId === priceId;
      const isFrom = m.previousPriceId === priceId;

      if (isTo && isFrom) {
        // Same-plan change (e.g., quantity change)
        if (m.newMrr > m.previousMrr) {
          historyByDate[dateKey].expansionMrr += m.newMrr - m.previousMrr;
          historyByDate[dateKey].expansionToMrr += m.newMrr - m.previousMrr;
          historyByDate[dateKey].expansionToSubscriptions += 1;
          historyByDate[dateKey].expansionSubscriptions += 1;
        } else {
          historyByDate[dateKey].contractionMrr += m.previousMrr - m.newMrr;
          historyByDate[dateKey].contractionFromMrr += m.previousMrr - m.newMrr;
          historyByDate[dateKey].contractionFromSubscriptions += 1;
          historyByDate[dateKey].contractionSubscriptions += 1;
        }
      } else if (isTo) {
        // Movement TO this plan (gain)
        switch (m.type) {
          case 'NEW':
            historyByDate[dateKey].newMrr += m.newMrr;
            break;
          case 'REACTIVATION':
            historyByDate[dateKey].reactivationMrr += m.newMrr;
            historyByDate[dateKey].reactivationSubscriptions += 1;
            break;
          default: // EXPANSION or CONTRACTION landing here
            historyByDate[dateKey].expansionMrr += m.newMrr;
            if (m.type === 'EXPANSION') {
              historyByDate[dateKey].expansionToMrr += m.newMrr;
              historyByDate[dateKey].expansionToSubscriptions += 1;
              historyByDate[dateKey].expansionSubscriptions += 1;
            }
            if (m.type === 'CONTRACTION') {
              historyByDate[dateKey].contractionToMrr += m.newMrr;
              historyByDate[dateKey].contractionToSubscriptions += 1;
              historyByDate[dateKey].contractionSubscriptions += 1;
            }
            break;
        }
      } else if (isFrom) {
        // Movement FROM this plan (loss)
        switch (m.type) {
          case 'CHURN':
            historyByDate[dateKey].churnedMrr += m.previousMrr;
            break;
          default: // EXPANSION or CONTRACTION leaving here
            historyByDate[dateKey].contractionMrr += m.previousMrr;
            if (m.type === 'EXPANSION') {
              historyByDate[dateKey].expansionFromMrr += m.previousMrr;
              historyByDate[dateKey].expansionFromSubscriptions += 1;
            }
            if (m.type === 'CONTRACTION') {
              historyByDate[dateKey].contractionFromMrr += m.previousMrr;
              historyByDate[dateKey].contractionFromSubscriptions += 1;
              historyByDate[dateKey].contractionSubscriptions += 1;
            }
            break;
        }
      }
    }

    // Fill in charge data (cashflow: grossRevenue, netRevenue, fees)
    for (const charge of historicalCharges) {
      const dateKey = charge.chargeDate.toISOString().split('T')[0];
      if (historyByDate[dateKey]) {
        historyByDate[dateKey].grossRevenue += charge.grossAmount || 0;
        historyByDate[dateKey].netRevenue += charge.netAmount || 0;
        historyByDate[dateKey].fees += charge.fee || 0;
      }
    }

    // Fill in refund data
    for (const refund of historicalRefunds) {
      const dateKey = refund.chargeDate.toISOString().split('T')[0];
      if (historyByDate[dateKey]) {
        historyByDate[dateKey].refunds += Math.abs(refund.grossAmount || 0);
      }
    }

    // Walk forward to fill in running MRR per day
    for (const dateKey of dates) {
      const dayMovements = historicalMovements.filter(
        m => m.date.toISOString().split('T')[0] === dateKey
      );
      for (const m of dayMovements) {
        runningMrr += getPlanImpact(m);
      }
      historyByDate[dateKey].mrr = Math.max(0, runningMrr);
      historyByDate[dateKey].arr = historyByDate[dateKey].mrr * 12;

      // Derive cancellation MRR churn from this day's starting plan MRR.
      const d = historyByDate[dateKey];
      const previousMrr = d.mrr - d.newMrr - d.expansionMrr - d.reactivationMrr + d.contractionMrr + d.churnedMrr;
      d.mrrChurnRate = previousMrr > 0 ? (d.churnedMrr / previousMrr) * 100 : 0;
    }

    let history = Object.values(historyByDate).sort((a, b) => a.date.localeCompare(b.date));

    // Calculate newSubscriptions for this plan
    if (history.length > 0) {
      const historyDates = history.map(h => new Date(h.date + 'T00:00:00.000Z'));
      const minDate = new Date(Math.min(...historyDates.map(d => d.getTime())));
      const maxDate = new Date(Math.max(...historyDates.map(d => d.getTime())));
      maxDate.setUTCHours(23, 59, 59, 999);

      // First, check ALL NEW movements for this integration
      const allNewMovements = await prisma.mrrMovement.findMany({
        where: {
          integrationId: price.integrationId,
          date: { gte: minDate, lte: maxDate },
          type: 'NEW',
        },
        select: {
          date: true,
          newPriceId: true,
          subscriptionId: true,
        },
      });

      // Count NEW movements TO this plan (newPriceId = priceId)
      const movements = await prisma.mrrMovement.groupBy({
        by: ['date'],
        where: {
          integrationId: price.integrationId,
          date: { gte: minDate, lte: maxDate },
          type: 'NEW',
          newPriceId: priceId,
        },
        _count: { id: true },
      });

      const countsByDate = new Map();
      for (const m of movements) {
        const dateKey = m.date.toISOString().split('T')[0];
        const existingCount = countsByDate.get(dateKey) || 0;
        countsByDate.set(dateKey, existingCount + m._count.id);  // ← SUM instead of overwrite
      }

      history = history.map(h => ({
        ...h,
        newSubscriptions: countsByDate.get(h.date) || 0,
      }));

      // Calculate newCustomers for this plan
      const newMovementsWithCustomers = await prisma.mrrMovement.findMany({
        where: {
          integrationId: price.integrationId,
          date: { gte: minDate, lte: maxDate },
          type: 'NEW',
          newPriceId: priceId,
        },
        include: {
          subscription: {
            select: { customerId: true }
          }
        },
        orderBy: { date: 'asc' },
      });

      // Group by date and count unique customers
      const customersByDate = new Map();
      for (const m of newMovementsWithCustomers) {
        const dateKey = m.date.toISOString().split('T')[0];
        if (!customersByDate.has(dateKey)) {
          customersByDate.set(dateKey, new Set());
        }
        customersByDate.get(dateKey).add(m.subscription.customerId);
      }

      // Enrich history with newCustomers counts
      history = history.map(h => ({
        ...h,
        newCustomers: customersByDate.has(h.date) ? customersByDate.get(h.date).size : 0,
      }));

      // Calculate churnedSubscriptions for this plan
      const churnMovements = await prisma.mrrMovement.groupBy({
        by: ['date'],
        where: {
          integrationId: price.integrationId,
          date: { gte: minDate, lte: maxDate },
          type: 'CHURN',
          previousPriceId: priceId,
        },
        _count: { id: true },
      });

      const churnCountsByDate = new Map();
      for (const m of churnMovements) {
        const dateKey = m.date.toISOString().split('T')[0];
        const existingCount = churnCountsByDate.get(dateKey) || 0;
        churnCountsByDate.set(dateKey, existingCount + m._count.id);
      }

      history = history.map(h => ({
        ...h,
        churnedSubscriptions: churnCountsByDate.get(h.date) || 0,
      }));

      // Calculate churnedCustomers for this plan (unique customers per day)
      const churnMovementsWithCustomers = await prisma.mrrMovement.findMany({
        where: {
          integrationId: price.integrationId,
          date: { gte: minDate, lte: maxDate },
          type: 'CHURN',
          previousPriceId: priceId,
        },
        include: {
          subscription: {
            select: { customerId: true }
          }
        },
        orderBy: { date: 'asc' },
      });

      const churnedCustomersByDate = new Map();
      for (const m of churnMovementsWithCustomers) {
        const dateKey = m.date.toISOString().split('T')[0];
        if (!churnedCustomersByDate.has(dateKey)) {
          churnedCustomersByDate.set(dateKey, new Set());
        }
        churnedCustomersByDate.get(dateKey).add(m.subscription.customerId);
      }

      history = history.map(h => ({
        ...h,
        churnedCustomers: churnedCustomersByDate.has(h.date) ? churnedCustomersByDate.get(h.date).size : 0,
      }));

      // Calculate activeCustomers per day for this plan
      // For each day, find subscriptions on this price whose latest movement
      // as of that day has newMrr > 0, then count unique customers
      const allPlanMovements = await prisma.$queryRaw`
        SELECT m."subscriptionId", m."newMrr", m."newPriceId", m."previousPriceId",
               m."date", s."customerId"
        FROM "MrrMovement" m
        INNER JOIN "Subscription" s ON m."subscriptionId" = s.id
        WHERE m."integrationId" = ${price.integrationId}
          AND (m."newPriceId" = ${priceId} OR m."previousPriceId" = ${priceId})
          AND m."date" <= ${maxDate}
        ORDER BY m."subscriptionId", m."date" ASC, m."createdAt" ASC
      `;

      // Build a timeline of movements per subscription
      const subMovements = new Map();
      for (const m of allPlanMovements) {
        const subId = m.subscriptionId;
        if (!subMovements.has(subId)) {
          subMovements.set(subId, []);
        }
        subMovements.set(subId, [...subMovements.get(subId), m]);
      }

      // For each date, determine active customers on this plan
      const activeCustomersByDate = new Map();
      for (const dateKey of dates) {
        const dayEnd = new Date(dateKey + 'T23:59:59.999Z');
        const activeCustomerSet = new Set();

        for (const [subId, movements] of subMovements) {
          // Find the latest movement for this subscription as of dayEnd
          let latest = null;
          for (const m of movements) {
            if (m.date <= dayEnd) {
              latest = m;
            }
          }
          if (!latest) continue;

          // Check if this subscription is active on this plan as of this date
          // Active means: the latest movement's newPriceId is this plan AND newMrr > 0
          if (latest.newPriceId === priceId && latest.newMrr > 0) {
            activeCustomerSet.add(latest.customerId);
          }
        }

        activeCustomersByDate.set(dateKey, activeCustomerSet.size);
      }

      history = history.map(h => ({
        ...h,
        activeCustomers: activeCustomersByDate.get(h.date) || 0,
      }));

      // Calculate expansion subscriptions TO this plan
      const expansionToMovements = await prisma.mrrMovement.groupBy({
        by: ['date'],
        where: {
          integrationId: price.integrationId,
          date: { gte: minDate, lte: maxDate },
          type: 'EXPANSION',
          newPriceId: priceId,
        },
        _count: { id: true },
      });

      const expansionToCountsByDate = new Map();
      for (const m of expansionToMovements) {
        const dateKey = m.date.toISOString().split('T')[0];
        const existingCount = expansionToCountsByDate.get(dateKey) || 0;
        expansionToCountsByDate.set(dateKey, existingCount + m._count.id);
      }

      // Calculate expansion subscriptions FROM this plan
      const expansionFromMovements = await prisma.mrrMovement.groupBy({
        by: ['date'],
        where: {
          integrationId: price.integrationId,
          date: { gte: minDate, lte: maxDate },
          type: 'EXPANSION',
          previousPriceId: priceId,
        },
        _count: { id: true },
      });

      const expansionFromCountsByDate = new Map();
      for (const m of expansionFromMovements) {
        const dateKey = m.date.toISOString().split('T')[0];
        const existingCount = expansionFromCountsByDate.get(dateKey) || 0;
        expansionFromCountsByDate.set(dateKey, existingCount + m._count.id);
      }

      history = history.map(h => ({
        ...h,
        expansionToSubscriptions: expansionToCountsByDate.get(h.date) || 0,
        expansionFromSubscriptions: expansionFromCountsByDate.get(h.date) || 0,
        expansionSubscriptions: (expansionToCountsByDate.get(h.date) || 0) + (expansionFromCountsByDate.get(h.date) || 0),
      }));

      // Calculate contraction subscriptions TO this plan (downgraded to)
      const contractionToMovements = await prisma.mrrMovement.groupBy({
        by: ['date'],
        where: {
          integrationId: price.integrationId,
          date: { gte: minDate, lte: maxDate },
          type: 'CONTRACTION',
          newPriceId: priceId,
        },
        _count: { id: true },
      });

      const contractionToCountsByDate = new Map();
      for (const m of contractionToMovements) {
        const dateKey = m.date.toISOString().split('T')[0];
        const existingCount = contractionToCountsByDate.get(dateKey) || 0;
        contractionToCountsByDate.set(dateKey, existingCount + m._count.id);
      }

      // Calculate contraction subscriptions FROM this plan (downgraded from)
      const contractionFromMovements = await prisma.mrrMovement.groupBy({
        by: ['date'],
        where: {
          integrationId: price.integrationId,
          date: { gte: minDate, lte: maxDate },
          type: 'CONTRACTION',
          previousPriceId: priceId,
        },
        _count: { id: true },
      });

      const contractionFromCountsByDate = new Map();
      for (const m of contractionFromMovements) {
        const dateKey = m.date.toISOString().split('T')[0];
        const existingCount = contractionFromCountsByDate.get(dateKey) || 0;
        contractionFromCountsByDate.set(dateKey, existingCount + m._count.id);
      }

      history = history.map(h => ({
        ...h,
        contractionToSubscriptions: contractionToCountsByDate.get(h.date) || 0,
        contractionFromSubscriptions: contractionFromCountsByDate.get(h.date) || 0,
        contractionSubscriptions: (contractionToCountsByDate.get(h.date) || 0) + (contractionFromCountsByDate.get(h.date) || 0),
      }));
    }

    const { churnRate, mrrChurnRate } = calculatePeriodChurnRates(history);
    summary.churnRate = churnRate;
    summary.mrrChurnRate = mrrChurnRate;

    res.json({
      plan: {
        id: price.id,
        name: price.nickname || price.product?.name || 'Unknown Plan',
        productName: price.product?.name,
        amount: price.amount,
        currency: price.currency,
        interval: price.interval,
      },
      summary,
      movement,
      history,
    });
  } catch (error) {
    console.error("[API] Error fetching plan metrics:", error);
    res.status(500).json({ error: "Failed to fetch plan metrics" });
  }
});

async function buildPlanSelectorPayload(userId, filters = {}) {
  const { projectId = null, integrationId = null } = filters;

  const integrationWhere = {
    project: { userId },
    ...(projectId ? { projectId } : {}),
    ...(integrationId ? { id: integrationId } : {}),
  };

  const integrations = await prisma.integration.findMany({
    where: integrationWhere,
    select: {
      id: true,
      provider: true,
      projectId: true,
      project: { select: { name: true } },
    },
  });

  if (integrations.length === 0) {
    return [];
  }

  const integrationIds = integrations.map((integration) => integration.id);
  const integrationMeta = new Map(
    integrations.map((integration) => [
      integration.id,
      {
        integrationId: integration.id,
        integrationProvider: integration.provider,
        projectId: integration.projectId,
        projectName: integration.project.name,
      },
    ])
  );

  const [prices, subscriptionStats] = await Promise.all([
    prisma.price.findMany({
      where: {
        integrationId: { in: integrationIds },
      },
      include: {
        product: {
          select: { id: true, name: true },
        },
        _count: {
          select: {
            subscriptions: true,
            invoices: true,
            invoiceLineItems: true,
          },
        },
      },
      orderBy: [{ amount: "asc" }, { createdAt: "asc" }],
    }),
    prisma.subscription.groupBy({
      by: ["priceId"],
      where: {
        integrationId: { in: integrationIds },
        priceId: { not: null },
        status: { in: ["active", "trialing"] },
      },
      _sum: { mrr: true },
      _count: { _all: true },
    }),
  ]);

  const statsByPriceId = new Map(
    subscriptionStats
      .filter((row) => row.priceId)
      .map((row) => [
        row.priceId,
        {
          mrr: row._sum.mrr || 0,
          subscriptionCount: row._count._all || 0,
        },
      ])
  );

  return prices
    .map((price) => {
      const meta = integrationMeta.get(price.integrationId);
      if (!meta) return null;

      const liveStats = statsByPriceId.get(price.id) || {
        mrr: 0,
        subscriptionCount: 0,
      };
      const hasHistory =
        price._count.subscriptions > 0 ||
        price._count.invoices > 0 ||
        price._count.invoiceLineItems > 0;

      if (!price.isActive && !hasHistory && liveStats.subscriptionCount === 0) {
        return null;
      }

      return {
        id: price.id,
        name:
          price.nickname ||
          price.product?.name ||
          `${price.amount / 100}/${price.interval}`,
        productName: price.product?.name || null,
        amount: price.amount,
        currency: price.currency,
        interval: price.interval,
        mrr: liveStats.mrr,
        subscriptionCount: liveStats.subscriptionCount,
        isActive: price.isActive,
        integrationId: meta.integrationId,
        integrationProvider: meta.integrationProvider,
        projectId: meta.projectId,
        projectName: meta.projectName,
      };
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (b.mrr !== a.mrr) return b.mrr - a.mrr;
      if (b.subscriptionCount !== a.subscriptionCount) {
        return b.subscriptionCount - a.subscriptionCount;
      }
      return a.name.localeCompare(b.name);
    });
}

/**
 * GET /api/metrics/plans
 *
 * Returns plans across the user's accessible integrations.
 * Optional query filters:
 * - projectId
 * - integrationId
 */
router.get("/plans", authMiddleware, async (req, res) => {
  const projectId = getSingleQueryValue(req.query.projectId) || null;
  const integrationId = getSingleQueryValue(req.query.integrationId) || null;

  try {
    const plans = await buildPlanSelectorPayload(req.user.id, {
      projectId,
      integrationId,
    });

    res.json({ plans });
  } catch (error) {
    console.error("[API] Error fetching plan selector options:", error);
    res.status(500).json({ error: "Failed to fetch plans" });
  }
});

/**
 * GET /api/metrics/plans/:integrationId
 *
 * Returns list of plans (prices) for an integration with their MRR
 * Used by frontend to populate the plan selector
 */
router.get("/plans/:integrationId", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;

  try {
    const integration = await prisma.integration.findFirst({
      where: {
        id: integrationId,
        project: { userId: req.user.id },
      },
      select: { id: true },
    });

    if (!integration) {
      return res.status(404).json({ error: 'Integration not found' });
    }

    const plans = await buildPlanSelectorPayload(req.user.id, { integrationId });
    res.json({ plans });
  } catch (error) {
    console.error("[API] Error fetching plans:", error);
    res.status(500).json({ error: "Failed to fetch plans" });
  }
});

/**
 * GET /api/metrics/portfolio/cashflow-breakdown
 *
 * Returns monthly cashflow breakdown by subscription type.
 * Used by the Cashflow Movement Chart to show:
 * - Yearly subscriptions (gross cash received)
 * - Monthly subscriptions (gross cash received)
 * - One-time charges (gross cash received)
 * - Fees (total)
 * - Refunds (total)
 */
router.get("/portfolio/cashflow-breakdown", authMiddleware, async (req, res) => {
  // Prevent caching
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');

  try {
    const integrationIds = await getUserIntegrationIds(req.user.id);

    if (integrationIds.length === 0) {
      return res.json({ monthly: [] });
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);

    const charges = await prisma.charge.findMany({
      where: {
        integrationId: { in: integrationIds },
        status: 'succeeded',
        chargeDate: { gte: start, lte: end },
      },
      include: { price: { select: { interval: true } } },
      orderBy: { chargeDate: 'asc' },
    });

    const intervalMap = await buildSubscriptionIntervalMap(charges, { integrationId: { in: integrationIds } });
    const monthly = buildMonthlyCashflow(charges, intervalMap);

    res.json({ monthly });
  } catch (error) {
    console.error("[API] Error fetching cashflow breakdown:", error);
    res.status(500).json({ error: "Failed to fetch cashflow breakdown" });
  }
});

/**
 * GET /api/metrics/project/:projectId/cashflow-breakdown
 *
 * Returns monthly cashflow breakdown for a specific project
 */
router.get("/project/:projectId/cashflow-breakdown", authMiddleware, async (req, res) => {
  const { projectId } = req.params;

  try {
    const integrations = await prisma.integration.findMany({
      where: { projectId, isActive: true },
      select: { id: true },
    });

    if (integrations.length === 0) {
      return res.json({ monthly: [] });
    }

    const integrationIds = integrations.map(i => i.id);
    const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);

    const charges = await prisma.charge.findMany({
      where: {
        integrationId: { in: integrationIds },
        status: 'succeeded',
        chargeDate: { gte: start, lte: end },
      },
      include: { price: { select: { interval: true } } },
      orderBy: { chargeDate: 'asc' },
    });

    const intervalMap = await buildSubscriptionIntervalMap(charges, { integrationId: { in: integrationIds } });
    const monthly = buildMonthlyCashflow(charges, intervalMap);

    res.json({ monthly });
  } catch (error) {
    console.error("[API] Error fetching project cashflow breakdown:", error);
    res.status(500).json({ error: "Failed to fetch cashflow breakdown" });
  }
});

/**
 * GET /api/metrics/integration/:integrationId/cashflow-breakdown
 *
 * Returns monthly cashflow breakdown for a specific integration
 */
router.get("/integration/:integrationId/cashflow-breakdown", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;

  try {
    // Verify user owns this integration
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId },
      include: {
        project: { select: { userId: true } },
      },
    });

    if (!integration || integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: 'Integration not found' });
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, [integrationId]);

    const charges = await prisma.charge.findMany({
      where: {
        integrationId,
        status: 'succeeded',
        chargeDate: { gte: start, lte: end },
      },
      include: { price: { select: { interval: true } } },
      orderBy: { chargeDate: 'asc' },
    });

    const intervalMap = await buildSubscriptionIntervalMap(charges, { integrationId });
    const monthly = buildMonthlyCashflow(charges, intervalMap);

    res.json({ monthly });
  } catch (error) {
    console.error("[API] Error fetching integration cashflow breakdown:", error);
    res.status(500).json({ error: "Failed to fetch cashflow breakdown" });
  }
});

/**
 * GET /api/metrics/plan/:planId/cashflow-breakdown
 *
 * Returns monthly cashflow breakdown for a specific plan (price).
 * For plan level, we show:
 * - grossRevenue: Total cash received for this plan
 * - fees: Payment processing fees
 * - refunds: Refunded amounts
 * - netCash: grossRevenue - fees - refunds
 */
router.get("/plan/:planId/cashflow-breakdown", authMiddleware, async (req, res) => {
  const { planId } = req.params;

  // Prevent caching
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');

  try {
    // Verify user owns this plan (price) via integration -> project -> user
    const price = await prisma.price.findFirst({
      where: { id: planId },
      include: {
        integration: {
          include: {
            project: { select: { userId: true } },
          },
        },
      },
    });

    if (!price || price.integration.project.userId !== req.user.id) {
      return res.status(404).json({ error: 'Plan not found' });
    }

    const { start, end } = await resolveDateRangeFromQuery(req.query, [price.integrationId]);

    // Fetch charges for this specific plan (priceId)
    const charges = await prisma.charge.findMany({
      where: {
        priceId: planId,
        status: 'succeeded',
        chargeDate: { gte: start, lte: end },
      },
      orderBy: { chargeDate: 'asc' },
    });

    // Plan-level cashflow uses grossRevenue instead of yearly/monthly/onetime
    const monthlyMap = new Map();
    for (const charge of charges) {
      const date = new Date(charge.chargeDate);
      const monthKey = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
      if (!monthlyMap.has(monthKey)) {
        monthlyMap.set(monthKey, { month: monthKey, grossRevenue: 0, fees: 0, refunds: 0, netCash: 0 });
      }
      const bucket = monthlyMap.get(monthKey);
      if (charge.isRefund) {
        bucket.refunds += Math.abs(charge.grossAmount || 0);
      } else {
        bucket.grossRevenue += charge.grossAmount || 0;
        bucket.fees += charge.fee || 0;
      }
    }
    for (const b of monthlyMap.values()) {
      b.netCash = b.grossRevenue - b.fees - b.refunds;
    }

    const monthly = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));
    res.json({ monthly, isPlanLevel: true });
  } catch (error) {
    console.error("[API] Error fetching plan cashflow breakdown:", error);
    res.status(500).json({ error: "Failed to fetch cashflow breakdown" });
  }
});

module.exports = router;
