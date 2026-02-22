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
const { subDays } = require("date-fns");

// ============================================================================
// Shared Helpers
// ============================================================================

/** Parse period string to number of days */
function parsePeriodDays(period) {
  return period === '7d' ? 7 : period === '90d' ? 90 : period === '1y' ? 365 : period === 'all' ? 3650 : 30;
}

/** Get UTC start/end date range from a period string */
function getDateRange(period) {
  const days = parsePeriodDays(period);
  const end = new Date();
  end.setUTCHours(23, 59, 59, 999);
  const start = subDays(end, days);
  start.setUTCHours(0, 0, 0, 0);
  return { start, end };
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

/** Group snapshots by date and aggregate (for multi-integration routes) */
function groupSnapshotsByDate(snapshots) {
  const byDate = {};
  for (const s of snapshots) {
    const dateKey = s.date.toISOString().split('T')[0];
    if (!byDate[dateKey]) {
      byDate[dateKey] = {
        date: dateKey, mrr: 0, arr: 0, activeCustomers: 0, activeSubscriptions: 0,
        grossRevenue: 0, netRevenue: 0, fees: 0, refunds: 0,
        newMrr: 0, expansionMrr: 0, contractionMrr: 0, churnedMrr: 0, reactivationMrr: 0,
        newSubscriptions: 0, newCustomers: 0, churnedSubscriptions: 0, expansionSubscriptions: 0, contractionSubscriptions: 0, reactivationSubscriptions: 0,
      };
    }
    const d = byDate[dateKey];
    d.mrr += s.mrr || 0;
    d.arr += s.arr || 0;
    d.activeCustomers += s.activeCustomers || 0;
    d.activeSubscriptions += s.activeSubscriptions || 0;
    d.grossRevenue += s.grossRevenue || 0;
    d.netRevenue += s.netRevenue || 0;
    d.fees += s.fees || 0;
    d.refunds += s.refunds || 0;
    d.newMrr += s.newMrr || 0;
    d.expansionMrr += s.expansionMrr || 0;
    d.contractionMrr += s.contractionMrr || 0;
    d.churnedMrr += s.churnedMrr || 0;
    d.reactivationMrr += s.reactivationMrr || 0;
    d.newSubscriptions += s.newSubscriptions || 0;
    d.newCustomers += s.newCustomers || 0;
    d.churnedSubscriptions += s.churnedSubscriptions || 0;
    d.expansionSubscriptions += s.expansionSubscriptions || 0;
    d.contractionSubscriptions += s.contractionSubscriptions || 0;
    d.reactivationSubscriptions += s.reactivationSubscriptions || 0;
  }

  // Derive mrrChurnRate per day from aggregated values (can't sum rates across integrations)
  const result = Object.values(byDate);
  for (const d of result) {
    const previousMrr = d.mrr - d.newMrr - d.expansionMrr - d.reactivationMrr + d.contractionMrr + d.churnedMrr;
    d.mrrChurnRate = previousMrr > 0 ? (d.churnedMrr / previousMrr) * 100 : 0;
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

/** Calculate weighted churn rates from latest snapshots (for multi-integration routes) */
function calculateWeightedChurnRates(latestSnapshots) {
  const totalChurnedCustomers = latestSnapshots.reduce((sum, s) => sum + (s.churnedCustomers || 0), 0);
  const totalYesterdayActive = latestSnapshots.reduce((sum, s) => {
    return sum + (s.activeCustomers || 0) + (s.churnedCustomers || 0) - (s.newCustomers || 0);
  }, 0);
  const churnRate = totalYesterdayActive > 0
    ? (totalChurnedCustomers / totalYesterdayActive) * 100 : 0;

  const totalChurnedMrr = latestSnapshots.reduce((sum, s) => sum + (s.churnedMrr || 0), 0);
  const totalPreviousMrr = latestSnapshots.reduce((sum, s) => {
    return sum + (s.mrr || 0) - (s.newMrr || 0) - (s.expansionMrr || 0) - (s.reactivationMrr || 0)
      + (s.contractionMrr || 0) + (s.churnedMrr || 0);
  }, 0);
  const mrrChurnRate = totalPreviousMrr > 0
    ? (totalChurnedMrr / totalPreviousMrr) * 100 : 0;

  return { churnRate, mrrChurnRate };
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
async function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const supabaseId = req.headers['x-supabase-id'];

  if (!supabaseId) {
    return res.status(401).json({ error: 'User not identified' });
  }

  const user = await prisma.user.findUnique({
    where: { supabaseId },
  });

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
    const { period = '30d' } = req.query;
    const { start, end } = getDateRange(period);
    const integrationIds = await getUserIntegrationIds(req.user.id);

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
      churnRate: 0, mrrChurnRate: 0, arpu: 0,
      netRevenue: 0, grossRevenue: 0, fees: 0, refunds: 0,
    };
    for (const s of latestSnapshots) {
      summary.mrr += s.mrr || 0;
      summary.arr += s.arr || 0;
      summary.activeCustomers += s.activeCustomers || 0;
      summary.activeSubscriptions += s.activeSubscriptions || 0;
    }

    // Get history snapshots for the selected period
    const historySnapshots = await prisma.dailySnapshot.findMany({
      where: { integrationId: { in: integrationIds }, date: { gte: start, lte: end } },
      orderBy: { date: 'asc' },
    });

    // Derived metrics
    summary.arpu = summary.activeCustomers > 0 ? Math.round(summary.mrr / summary.activeCustomers) : 0;
    const { churnRate, mrrChurnRate } = calculateWeightedChurnRates(latestSnapshots);
    summary.churnRate = churnRate;
    summary.mrrChurnRate = mrrChurnRate;
    Object.assign(summary, sumPeriodRevenue(historySnapshots));

    const movement = aggregateSnapshotMovements(historySnapshots);
    const history = groupSnapshotsByDate(historySnapshots);

    res.json({ summary, movement, history });
  } catch (error) {
    console.error("[API] Error fetching portfolio metrics:", error);
    res.status(500).json({ error: "Failed to fetch portfolio metrics" });
  }
});

/**
 * GET /api/metrics/portfolio/customers
 *
 * Returns customers across all user's projects
 */
router.get("/portfolio/customers", authMiddleware, async (req, res) => {
  try {
    const { page = 1, limit = 20, search, status = 'all' } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const integrationIds = await getUserIntegrationIds(req.user.id);

    if (integrationIds.length === 0) {
      return res.json({ customers: [], total: 0, page: parseInt(page), limit: parseInt(limit) });
    }

    const where = {
      integrationId: { in: integrationIds },
    };

    if (search) {
      where.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (status === 'active') {
      where.churnedAt = null;
    } else if (status === 'churned') {
      where.churnedAt = { not: null };
    }

    const [customers, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        orderBy: { mrr: 'desc' },
        skip,
        take: parseInt(limit),
      }),
      prisma.customer.count({ where }),
    ]);

    res.json({ customers, total, page: parseInt(page), limit: parseInt(limit) });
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
 * GET /api/metrics/project/:projectId
 *
 * Returns metrics for a specific project (aggregated across its integrations)
 */
router.get("/project/:projectId", authMiddleware, async (req, res) => {
  const { projectId } = req.params;
  const { period = '30d' } = req.query;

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
    const { start, end } = getDateRange(period);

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
      churnRate: 0, mrrChurnRate: 0, arpu: 0,
      netRevenue: 0, grossRevenue: 0, fees: 0, refunds: 0,
    };
    for (const s of latestSnapshots) {
      summary.mrr += s.mrr || 0;
      summary.arr += s.arr || 0;
      summary.activeCustomers += s.activeCustomers || 0;
      summary.activeSubscriptions += s.activeSubscriptions || 0;
    }

    // Get history snapshots for the selected period
    const historySnapshots = await prisma.dailySnapshot.findMany({
      where: { integrationId: { in: integrationIds }, date: { gte: start, lte: end } },
      orderBy: { date: 'asc' },
    });

    // Derived metrics
    summary.arpu = summary.activeCustomers > 0 ? Math.round(summary.mrr / summary.activeCustomers) : 0;
    const { churnRate, mrrChurnRate } = calculateWeightedChurnRates(latestSnapshots);
    summary.churnRate = churnRate;
    summary.mrrChurnRate = mrrChurnRate;
    Object.assign(summary, sumPeriodRevenue(historySnapshots));

    const movement = aggregateSnapshotMovements(historySnapshots);
    const history = groupSnapshotsByDate(historySnapshots);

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
  const { period = '30d' } = req.query;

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

    const { start, end } = getDateRange(period);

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
      churnRate: latestSnapshot.churnRate || 0,
      mrrChurnRate: latestSnapshot.mrrChurnRate || 0,
      arpu: latestSnapshot.activeCustomers > 0 ? Math.round(latestSnapshot.mrr / latestSnapshot.activeCustomers) : 0,
      netRevenue: 0, grossRevenue: 0, fees: 0, refunds: 0,
    } : {
      mrr: 0, arr: 0, activeCustomers: 0, activeSubscriptions: 0,
      churnRate: 0, mrrChurnRate: 0, arpu: 0,
      netRevenue: 0, grossRevenue: 0, fees: 0, refunds: 0,
    };

    // Get history for the selected period
    const historySnapshots = await prisma.dailySnapshot.findMany({
      where: { integrationId, date: { gte: start, lte: end } },
      orderBy: { date: 'asc' },
    });

    // Revenue: sum across the period
    Object.assign(summary, sumPeriodRevenue(historySnapshots));

    const movement = aggregateSnapshotMovements(historySnapshots);

    // Single-integration: no need to group by date, just format
    let history = historySnapshots.map(s => ({
      date: s.date.toISOString().split('T')[0],
      mrr: s.mrr || 0, arr: s.arr || 0,
      activeCustomers: s.activeCustomers || 0, activeSubscriptions: s.activeSubscriptions || 0,
      grossRevenue: s.grossRevenue || 0, netRevenue: s.netRevenue || 0,
      fees: s.fees || 0, refunds: s.refunds || 0,
      newMrr: s.newMrr || 0, expansionMrr: s.expansionMrr || 0,
      contractionMrr: s.contractionMrr || 0, churnedMrr: s.churnedMrr || 0,
      reactivationMrr: s.reactivationMrr || 0,
      newSubscriptions: s.newSubscriptions || 0,
      newCustomers: s.newCustomers || 0,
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
  const { period = '30d' } = req.query;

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

    const { start, end } = getDateRange(period);

    // Get all subscriptions for this price (to get their IDs for movement queries)
    const subscriptions = await prisma.subscription.findMany({
      where: { priceId },
      select: { id: true, status: true, customerId: true },
    });
    // Filter to get active subscription IDs for current MRR calculation
    const activeSubscriptions = subscriptions.filter(s => ['active', 'trialing'].includes(s.status));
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
    const uniqueCustomerIds = new Set(activeSubscriptions.map(s => s.customerId));
    const activeCustomers = uniqueCustomerIds.size;
    const activeSubscriptionCount = activeSubscriptions.length;

    // Build summary
    const summary = {
      mrr: currentMrr,
      arr: currentMrr * 12,
      activeCustomers,
      activeSubscriptions: activeSubscriptionCount,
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

    // Calculate churn rates based on movements
    if (currentMrr > 0) {
      summary.mrrChurnRate = (movement.churnedMrr / currentMrr) * 100;
    }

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

      // Derive mrrChurnRate from this day's values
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

/**
 * GET /api/metrics/plans/:integrationId
 *
 * Returns list of plans (prices) for an integration with their MRR
 * Used by frontend to populate the plan selector
 */
router.get("/plans/:integrationId", authMiddleware, async (req, res) => {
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

    // Get all prices with their products and subscription counts
    const prices = await prisma.price.findMany({
      where: {
        integrationId,
        isActive: true,
      },
      include: {
        product: {
          select: { id: true, name: true },
        },
      },
      orderBy: { amount: 'asc' },
    });

    // Get subscription stats for each price
    const plansWithStats = await Promise.all(
      prices.map(async (price) => {
        const stats = await prisma.subscription.aggregate({
          where: {
            priceId: price.id,
            status: { in: ['active', 'trialing'] },
          },
          _sum: { mrr: true },
          _count: { id: true },
        });

        return {
          id: price.id,
          name: price.nickname || price.product?.name || `${price.amount / 100}/${price.interval}`,
          productName: price.product?.name,
          amount: price.amount,
          currency: price.currency,
          interval: price.interval,
          mrr: stats._sum.mrr || 0,
          subscriptionCount: stats._count.id,
        };
      })
    );

    // Filter to only show plans with active subscriptions or recent activity
    const activePlans = plansWithStats.filter(p => p.mrr > 0 || p.subscriptionCount > 0);

    // Diagnostic: log if we have prices but no active plans (likely a data linking issue)
    if (prices.length > 0 && activePlans.length === 0) {
      const subsWithPrice = await prisma.subscription.count({
        where: { integrationId, priceId: { not: null }, status: { in: ['active', 'trialing'] } },
      });
      const subsWithoutPrice = await prisma.subscription.count({
        where: { integrationId, priceId: null, status: { in: ['active', 'trialing'] } },
      });
      console.warn(`[Plans] Integration ${integrationId}: ${prices.length} prices found, 0 active plans. Active subs with priceId: ${subsWithPrice}, without: ${subsWithoutPrice}`);
    }

    res.json({ plans: activePlans });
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

    const charges = await prisma.charge.findMany({
      where: { integrationId: { in: integrationIds }, status: 'succeeded' },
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

    const charges = await prisma.charge.findMany({
      where: { integrationId: { in: integrationIds }, status: 'succeeded' },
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

    const charges = await prisma.charge.findMany({
      where: { integrationId, status: 'succeeded' },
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

    // Fetch charges for this specific plan (priceId)
    const charges = await prisma.charge.findMany({
      where: { priceId: planId, status: 'succeeded' },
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
