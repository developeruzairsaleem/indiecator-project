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
const metricsService = require("../services/metrics");
const { subDays } = require("date-fns");
const { getChurnBreakdown } = require("../services/mrrMovement");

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
    
    // Get days from period
    const days = period === '7d' ? 7 : period === '90d' ? 90 : 30;
    
    const end = new Date();
    end.setUTCHours(23, 59, 59, 999);
    const start = subDays(end, days);
    start.setUTCHours(0, 0, 0, 0);

    // Get all user's projects
    const projects = await prisma.project.findMany({
      where: { userId: req.user.id },
      include: {
        integrations: {
          where: { isActive: true },
          select: { id: true },
        },
      },
    });

    const integrationIds = projects.flatMap(p => p.integrations.map(i => i.id));

    if (integrationIds.length === 0) {
      return res.json({
        summary: {
          mrr: 0,
          arr: 0,
          activeCustomers: 0,
          activeSubscriptions: 0,
          churnRate: 0,
          mrrChurnRate: 0,
          arpu: 0,
          netRevenue: 0,
          grossRevenue: 0,
          fees: 0,
          refunds: 0,
        },
        movement: {
          newMrr: 0,
          expansionMrr: 0,
          contractionMrr: 0,
          churnedMrr: 0,
          reactivationMrr: 0,
          netMrr: 0,
        },
        history: [],
      });
    }

    // Get latest snapshots for summary
    const latestSnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId: { in: integrationIds },
      },
      orderBy: { date: 'desc' },
      take: integrationIds.length,
      distinct: ['integrationId'],
    });

    // Aggregate summary metrics
    const summary = {
      mrr: 0,
      arr: 0,
      activeCustomers: 0,
      activeSubscriptions: 0,
      churnRate: 0,
      mrrChurnRate: 0,
      arpu: 0,
      netRevenue: 0,
      grossRevenue: 0,
      fees: 0,
      refunds: 0,
    };

    for (const snapshot of latestSnapshots) {
      summary.mrr += snapshot.mrr || 0;
      summary.arr += snapshot.arr || 0;
      summary.activeCustomers += snapshot.activeCustomers || 0;
      summary.activeSubscriptions += snapshot.activeSubscriptions || 0;
      summary.netRevenue += snapshot.netRevenue || 0;
      summary.grossRevenue += snapshot.grossRevenue || 0;
      summary.fees += snapshot.fees || 0;
      summary.refunds += snapshot.refunds || 0;
    }

    // Calculate derived metrics
    summary.arpu = summary.activeCustomers > 0 ? Math.round(summary.mrr / summary.activeCustomers) : 0;
    summary.churnRate = latestSnapshots.length > 0 
      ? latestSnapshots.reduce((sum, s) => sum + (s.churnRate || 0), 0) / latestSnapshots.length 
      : 0;
    summary.mrrChurnRate = latestSnapshots.length > 0 
      ? latestSnapshots.reduce((sum, s) => sum + (s.mrrChurnRate || 0), 0) / latestSnapshots.length 
      : 0;

    // Get MRR movement for the month
    const monthStart = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    const movementSnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId: { in: integrationIds },
        date: { gte: monthStart },
      },
    });

    const movement = {
      newMrr: 0,
      expansionMrr: 0,
      contractionMrr: 0,
      churnedMrr: 0,
      reactivationMrr: 0,
      netMrr: 0,
    };

    for (const snapshot of movementSnapshots) {
      movement.newMrr += snapshot.newMrr || 0;
      movement.expansionMrr += snapshot.expansionMrr || 0;
      movement.contractionMrr += snapshot.contractionMrr || 0;
      movement.churnedMrr += snapshot.churnedMrr || 0;
      movement.reactivationMrr += snapshot.reactivationMrr || 0;
    }
    movement.netMrr = movement.newMrr + movement.expansionMrr + movement.reactivationMrr 
                     - movement.contractionMrr - movement.churnedMrr;

    // Get history (daily snapshots aggregated)
    const historySnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId: { in: integrationIds },
        date: { gte: start, lte: end },
      },
      orderBy: { date: 'asc' },
    });

    // Group by date and aggregate
    const historyByDate = {};
    for (const snapshot of historySnapshots) {
      const dateKey = snapshot.date.toISOString().split('T')[0];
      if (!historyByDate[dateKey]) {
        historyByDate[dateKey] = {
          date: dateKey,
          mrr: 0,
          arr: 0,
          activeCustomers: 0,
          activeSubscriptions: 0,
          grossRevenue: 0,
          netRevenue: 0,
          newMrr: 0,
          expansionMrr: 0,
          contractionMrr: 0,
          churnedMrr: 0,
          reactivationMrr: 0,
        };
      }
      historyByDate[dateKey].mrr += snapshot.mrr || 0;
      historyByDate[dateKey].arr += snapshot.arr || 0;
      historyByDate[dateKey].activeCustomers += snapshot.activeCustomers || 0;
      historyByDate[dateKey].activeSubscriptions += snapshot.activeSubscriptions || 0;
      historyByDate[dateKey].grossRevenue += snapshot.grossRevenue || 0;
      historyByDate[dateKey].netRevenue += snapshot.netRevenue || 0;
      historyByDate[dateKey].newMrr += snapshot.newMrr || 0;
      historyByDate[dateKey].expansionMrr += snapshot.expansionMrr || 0;
      historyByDate[dateKey].contractionMrr += snapshot.contractionMrr || 0;
      historyByDate[dateKey].churnedMrr += snapshot.churnedMrr || 0;
      historyByDate[dateKey].reactivationMrr += snapshot.reactivationMrr || 0;
    }

    const history = Object.values(historyByDate).sort((a, b) => a.date.localeCompare(b.date));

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

    // Get all user's integrations
    const projects = await prisma.project.findMany({
      where: { userId: req.user.id },
      include: {
        integrations: {
          where: { isActive: true },
          select: { id: true },
        },
      },
    });

    const integrationIds = projects.flatMap(p => p.integrations.map(i => i.id));

    if (integrationIds.length === 0) {
      return res.json({ customers: [], total: 0, page: parseInt(page), limit: parseInt(limit) });
    }

    // Build where clause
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

    // Get all user's integrations
    const projects = await prisma.project.findMany({
      where: { userId: req.user.id },
      include: {
        integrations: {
          where: { isActive: true },
          select: { id: true },
        },
      },
    });

    const integrationIds = projects.flatMap(p => p.integrations.map(i => i.id));

    if (integrationIds.length === 0) {
      return res.json({ subscriptions: [], total: 0, page: parseInt(page), limit: parseInt(limit) });
    }

    // Build where clause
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
    
    // Get days from period
    const days = period === '7d' ? 7 : period === '90d' ? 90 : 30;
    
    const end = new Date();
    end.setUTCHours(23, 59, 59, 999);
    const start = subDays(end, days);
    start.setUTCHours(0, 0, 0, 0);

    if (integrationIds.length === 0) {
      return res.json({
        summary: {
          mrr: 0,
          arr: 0,
          activeCustomers: 0,
          activeSubscriptions: 0,
          churnRate: 0,
          mrrChurnRate: 0,
          arpu: 0,
          netRevenue: 0,
          grossRevenue: 0,
          fees: 0,
          refunds: 0,
        },
        movement: {
          newMrr: 0,
          expansionMrr: 0,
          contractionMrr: 0,
          churnedMrr: 0,
          reactivationMrr: 0,
          netMrr: 0,
        },
        history: [],
      });
    }

    // Get latest snapshots for summary
    const latestSnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId: { in: integrationIds },
      },
      orderBy: { date: 'desc' },
      take: integrationIds.length,
      distinct: ['integrationId'],
    });

    // Aggregate summary metrics
    const summary = {
      mrr: 0,
      arr: 0,
      activeCustomers: 0,
      activeSubscriptions: 0,
      churnRate: 0,
      mrrChurnRate: 0,
      arpu: 0,
      netRevenue: 0,
      grossRevenue: 0,
      fees: 0,
      refunds: 0,
    };

    for (const snapshot of latestSnapshots) {
      summary.mrr += snapshot.mrr || 0;
      summary.arr += snapshot.arr || 0;
      summary.activeCustomers += snapshot.activeCustomers || 0;
      summary.activeSubscriptions += snapshot.activeSubscriptions || 0;
      summary.netRevenue += snapshot.netRevenue || 0;
      summary.grossRevenue += snapshot.grossRevenue || 0;
      summary.fees += snapshot.fees || 0;
      summary.refunds += snapshot.refunds || 0;
    }

    // Calculate derived metrics
    summary.arpu = summary.activeCustomers > 0 ? Math.round(summary.mrr / summary.activeCustomers) : 0;
    summary.churnRate = latestSnapshots.length > 0 
      ? latestSnapshots.reduce((sum, s) => sum + (s.churnRate || 0), 0) / latestSnapshots.length 
      : 0;
    summary.mrrChurnRate = latestSnapshots.length > 0 
      ? latestSnapshots.reduce((sum, s) => sum + (s.mrrChurnRate || 0), 0) / latestSnapshots.length 
      : 0;

    // Get MRR movement for the month
    const monthStart = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    const movementSnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId: { in: integrationIds },
        date: { gte: monthStart },
      },
    });

    const movement = {
      newMrr: 0,
      expansionMrr: 0,
      contractionMrr: 0,
      churnedMrr: 0,
      reactivationMrr: 0,
      netMrr: 0,
    };

    for (const snapshot of movementSnapshots) {
      movement.newMrr += snapshot.newMrr || 0;
      movement.expansionMrr += snapshot.expansionMrr || 0;
      movement.contractionMrr += snapshot.contractionMrr || 0;
      movement.churnedMrr += snapshot.churnedMrr || 0;
      movement.reactivationMrr += snapshot.reactivationMrr || 0;
    }
    movement.netMrr = movement.newMrr + movement.expansionMrr + movement.reactivationMrr 
                     - movement.contractionMrr - movement.churnedMrr;

    // Get history (daily snapshots aggregated)
    const historySnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId: { in: integrationIds },
        date: { gte: start, lte: end },
      },
      orderBy: { date: 'asc' },
    });

    // Group by date and aggregate
    const historyByDate = {};
    for (const snapshot of historySnapshots) {
      const dateKey = snapshot.date.toISOString().split('T')[0];
      if (!historyByDate[dateKey]) {
        historyByDate[dateKey] = {
          date: dateKey,
          mrr: 0,
          arr: 0,
          activeCustomers: 0,
          activeSubscriptions: 0,
          grossRevenue: 0,
          netRevenue: 0,
          newMrr: 0,
          expansionMrr: 0,
          contractionMrr: 0,
          churnedMrr: 0,
          reactivationMrr: 0,
        };
      }
      historyByDate[dateKey].mrr += snapshot.mrr || 0;
      historyByDate[dateKey].arr += snapshot.arr || 0;
      historyByDate[dateKey].activeCustomers += snapshot.activeCustomers || 0;
      historyByDate[dateKey].activeSubscriptions += snapshot.activeSubscriptions || 0;
      historyByDate[dateKey].grossRevenue += snapshot.grossRevenue || 0;
      historyByDate[dateKey].netRevenue += snapshot.netRevenue || 0;
      historyByDate[dateKey].newMrr += snapshot.newMrr || 0;
      historyByDate[dateKey].expansionMrr += snapshot.expansionMrr || 0;
      historyByDate[dateKey].contractionMrr += snapshot.contractionMrr || 0;
      historyByDate[dateKey].churnedMrr += snapshot.churnedMrr || 0;
      historyByDate[dateKey].reactivationMrr += snapshot.reactivationMrr || 0;
    }

    const history = Object.values(historyByDate).sort((a, b) => a.date.localeCompare(b.date));

    res.json({ summary, movement, history });
  } catch (error) {
    console.error("[API] Error fetching project metrics:", error);
    res.status(500).json({ error: "Failed to fetch project metrics" });
  }
});

/**
 * GET /api/metrics/:projectId (LEGACY - keep for backwards compatibility)
 *
 * Returns daily metrics for a project (aggregated across all integrations)
 * Query params:
 *   - startDate: YYYY-MM-DD (default: 30 days ago)
 *   - endDate: YYYY-MM-DD (default: today)
 */
router.get("/:projectId", async (req, res) => {
  const { projectId } = req.params;
  const { startDate, endDate } = req.query;

  try {
    const end = endDate ? new Date(endDate) : new Date();
    end.setUTCHours(23, 59, 59, 999);

    const start = startDate ? new Date(startDate) : subDays(end, 30);
    start.setUTCHours(0, 0, 0, 0);

    // Use the metrics service to get aggregated metrics
    const metrics = await metricsService.getProjectMetrics(
      projectId,
      start,
      end
    );

    res.json(metrics);
  } catch (error) {
    console.error("[API] Error fetching metrics:", error);
    res.status(500).json({ error: "Failed to fetch metrics" });
  }
});

/**
 * GET /api/metrics/:projectId/summary
 *
 * Returns headline stats for today:
 * - MRR, ARR
 * - Net Revenue
 * - Active Customers
 * - Churn Rate
 * - Growth percentages vs 30 days ago
 */
router.get("/:projectId/summary", async (req, res) => {
  const { projectId } = req.params;

  try {
    // Get all integrations for this project
    const integrations = await prisma.integration.findMany({
      where: { projectId, isActive: true },
      select: { id: true },
    });

    if (integrations.length === 0) {
      return res.json({
        mrr: 0,
        mrrGrowth: 0,
        arr: 0,
        netRevenue: 0,
        revenueGrowth: 0,
        activeCustomers: 0,
        customerGrowth: 0,
        churnRate: 0,
        churnGrowth: 0,
        arpu: 0,
      });
    }

    const integrationIds = integrations.map((i) => i.id);

    // Get most recent snapshot (today or most recent day with data)
    const latestSnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId: { in: integrationIds },
      },
      orderBy: { date: "desc" },
      take: integrationIds.length, // One per integration
      distinct: ["integrationId"],
    });

    if (latestSnapshots.length === 0) {
      return res.json({
        mrr: 0,
        mrrGrowth: 0,
        arr: 0,
        netRevenue: 0,
        revenueGrowth: 0,
        activeCustomers: 0,
        customerGrowth: 0,
        churnRate: 0,
        churnGrowth: 0,
        arpu: 0,
      });
    }

    // Aggregate current metrics
    const current = {
      mrr: 0,
      arr: 0,
      netRevenue: 0,
      activeCustomers: 0,
      churnRate: 0,
    };

    for (const snapshot of latestSnapshots) {
      current.mrr += snapshot.mrr;
      current.arr += snapshot.arr;
      current.netRevenue += snapshot.netRevenue;
      current.activeCustomers += snapshot.activeCustomers;
    }

    // Calculate ARPU
    current.arpu =
      current.activeCustomers > 0
        ? Math.round(current.mrr / current.activeCustomers)
        : 0;

    // Get metrics from 30 days ago for growth calculation
    const thirtyDaysAgo = subDays(new Date(), 30);
    thirtyDaysAgo.setUTCHours(0, 0, 0, 0);

    const pastSnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId: { in: integrationIds },
        date: { lte: thirtyDaysAgo },
      },
      orderBy: { date: "desc" },
      take: integrationIds.length,
      distinct: ["integrationId"],
    });

    const past = {
      mrr: 0,
      netRevenue: 0,
      activeCustomers: 0,
      churnRate: 0,
    };

    for (const snapshot of pastSnapshots) {
      past.mrr += snapshot.mrr;
      past.netRevenue += snapshot.netRevenue;
      past.activeCustomers += snapshot.activeCustomers;
    }

    // Calculate growth percentages
    const calculateGrowth = (current, past) => {
      if (past > 0) return ((current - past) / past) * 100;
      if (current > 0) return 100;
      return 0;
    };

    const mrrGrowth = calculateGrowth(current.mrr, past.mrr);
    const revenueGrowth = calculateGrowth(current.netRevenue, past.netRevenue);
    const customerGrowth = calculateGrowth(
      current.activeCustomers,
      past.activeCustomers
    );

    // Calculate average churn rate
    const avgChurnRate =
      latestSnapshots.length > 0
        ? latestSnapshots.reduce((sum, s) => sum + s.churnRate, 0) /
          latestSnapshots.length
        : 0;
    const pastAvgChurnRate =
      pastSnapshots.length > 0
        ? pastSnapshots.reduce((sum, s) => sum + s.churnRate, 0) /
          pastSnapshots.length
        : 0;
    const churnGrowth = calculateGrowth(avgChurnRate, pastAvgChurnRate);

    res.json({
      mrr: current.mrr,
      mrrGrowth: Math.round(mrrGrowth * 10) / 10,
      arr: current.arr,
      netRevenue: current.netRevenue,
      revenueGrowth: Math.round(revenueGrowth * 10) / 10,
      activeCustomers: current.activeCustomers,
      customerGrowth: Math.round(customerGrowth * 10) / 10,
      churnRate: Math.round(avgChurnRate * 10) / 10,
      churnGrowth: Math.round(churnGrowth * 10) / 10,
      arpu: current.arpu,
    });
  } catch (error) {
    console.error("[API] Error fetching summary:", error);
    res.status(500).json({ error: "Failed to fetch summary" });
  }
});

/**
 * GET /api/metrics/:projectId/mrr-breakdown
 *
 * Returns MRR breakdown by movement type for the current month
 * Includes both gross and net (take-home after fees) values
 * Also includes churn breakdown by reason (voluntary vs involuntary)
 */
router.get("/:projectId/mrr-breakdown", async (req, res) => {
  const { projectId } = req.params;

  try {
    const integrations = await prisma.integration.findMany({
      where: { projectId, isActive: true },
      select: { id: true },
    });

    if (integrations.length === 0) {
      return res.json({
        // Gross MRR movements
        newMrr: 0,
        expansionMrr: 0,
        contractionMrr: 0,
        churnedMrr: 0,
        reactivationMrr: 0,
        netNewMrr: 0,
        // Net MRR movements (after fees)
        newMrrNet: 0,
        expansionMrrNet: 0,
        contractionMrrNet: 0,
        churnedMrrNet: 0,
        reactivationMrrNet: 0,
        netNewMrrNet: 0,
        // Churn breakdown
        churnBreakdown: {
          voluntary: 0,
          paymentFailed: 0,
        },
      });
    }

    const integrationIds = integrations.map((i) => i.id);

    // Get this month's start
    const now = new Date();
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    );

    // Sum up MRR movements for this month
    const snapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId: { in: integrationIds },
        date: { gte: monthStart },
      },
    });

    const breakdown = {
      // Gross
      newMrr: 0,
      expansionMrr: 0,
      contractionMrr: 0,
      churnedMrr: 0,
      reactivationMrr: 0,
      // Net
      newMrrNet: 0,
      expansionMrrNet: 0,
      contractionMrrNet: 0,
      churnedMrrNet: 0,
      reactivationMrrNet: 0,
    };

    for (const snapshot of snapshots) {
      // Gross
      breakdown.newMrr += snapshot.newMrr;
      breakdown.expansionMrr += snapshot.expansionMrr;
      breakdown.contractionMrr += snapshot.contractionMrr;
      breakdown.churnedMrr += snapshot.churnedMrr;
      breakdown.reactivationMrr += snapshot.reactivationMrr;
      // Net
      breakdown.newMrrNet += snapshot.newMrrNet || 0;
      breakdown.expansionMrrNet += snapshot.expansionMrrNet || 0;
      breakdown.contractionMrrNet += snapshot.contractionMrrNet || 0;
      breakdown.churnedMrrNet += snapshot.churnedMrrNet || 0;
      breakdown.reactivationMrrNet += snapshot.reactivationMrrNet || 0;
    }

    // Net new MRR = gains - losses (gross)
    const netNewMrr =
      breakdown.newMrr +
      breakdown.expansionMrr +
      breakdown.reactivationMrr -
      breakdown.contractionMrr -
      breakdown.churnedMrr;

    // Net new MRR (after fees)
    const netNewMrrNet =
      breakdown.newMrrNet +
      breakdown.expansionMrrNet +
      breakdown.reactivationMrrNet -
      breakdown.contractionMrrNet -
      breakdown.churnedMrrNet;

    // Get churn breakdown by reason
    let churnBreakdown = {
      voluntary: 0,
      paymentFailed: 0,
    };

    // Aggregate churn breakdown from all integrations
    for (const integrationId of integrationIds) {
      const churn = await getChurnBreakdown(integrationId, monthStart, now);
      churnBreakdown.voluntary += churn.voluntary.amount;
      churnBreakdown.paymentFailed += churn.paymentFailed.amount;
    }

    res.json({
      // Gross MRR movements
      newMrr: breakdown.newMrr,
      expansionMrr: breakdown.expansionMrr,
      contractionMrr: breakdown.contractionMrr,
      churnedMrr: breakdown.churnedMrr,
      reactivationMrr: breakdown.reactivationMrr,
      netNewMrr,
      // Net MRR movements (take-home after fees)
      newMrrNet: breakdown.newMrrNet,
      expansionMrrNet: breakdown.expansionMrrNet,
      contractionMrrNet: breakdown.contractionMrrNet,
      churnedMrrNet: breakdown.churnedMrrNet,
      reactivationMrrNet: breakdown.reactivationMrrNet,
      netNewMrrNet,
      // Churn breakdown by reason
      churnBreakdown,
    });
  } catch (error) {
    console.error("[API] Error fetching MRR breakdown:", error);
    res.status(500).json({ error: "Failed to fetch MRR breakdown" });
  }
});

/**
 * GET /api/metrics/:projectId/by-plan
 *
 * Returns MRR breakdown by product (plan).
 * Enables "How much MRR comes from Pro vs Ultra?" analysis.
 */
router.get("/:projectId/by-plan", async (req, res) => {
  const { projectId } = req.params;

  try {
    // Get all integrations for this project
    const integrations = await prisma.integration.findMany({
      where: { projectId, isActive: true },
      select: { id: true },
    });

    if (integrations.length === 0) {
      return res.json({
        byProduct: [],
        total: { mrr: 0, subscriptionCount: 0 },
      });
    }

    const integrationIds = integrations.map((i) => i.id);

    // Get all products with their prices
    const products = await prisma.product.findMany({
      where: {
        integrationId: { in: integrationIds },
        isActive: true,
      },
      include: {
        prices: {
          select: { id: true },
        },
      },
      orderBy: { name: "asc" },
    });

    // Calculate MRR for each product
    const byProduct = await Promise.all(
      products.map(async (product) => {
        const priceIds = product.prices.map((p) => p.id);

        if (priceIds.length === 0) {
          return {
            productId: product.id,
            platformId: product.platformId,
            name: product.name,
            mrr: 0,
            subscriptionCount: 0,
            customerCount: 0,
          };
        }

        // Get subscription stats
        const subscriptionStats = await prisma.subscription.aggregate({
          where: {
            priceId: { in: priceIds },
            status: { in: ["active", "trialing"] },
          },
          _sum: { mrr: true },
          _count: { id: true },
        });

        // Get unique customer count
        const customerCount = await prisma.subscription.groupBy({
          by: ["customerId"],
          where: {
            priceId: { in: priceIds },
            status: { in: ["active", "trialing"] },
          },
        });

        return {
          productId: product.id,
          platformId: product.platformId,
          name: product.name,
          mrr: subscriptionStats._sum.mrr || 0,
          subscriptionCount: subscriptionStats._count.id,
          customerCount: customerCount.length,
        };
      })
    );

    // Calculate totals
    const total = {
      mrr: byProduct.reduce((sum, p) => sum + p.mrr, 0),
      subscriptionCount: byProduct.reduce(
        (sum, p) => sum + p.subscriptionCount,
        0
      ),
    };

    // Also include "unassigned" MRR (subscriptions without a price linked)
    const unassignedStats = await prisma.subscription.aggregate({
      where: {
        integrationId: { in: integrationIds },
        priceId: null,
        status: { in: ["active", "trialing"] },
      },
      _sum: { mrr: true },
      _count: { id: true },
    });

    if (unassignedStats._count.id > 0) {
      byProduct.push({
        productId: null,
        platformId: null,
        name: "Unassigned",
        mrr: unassignedStats._sum.mrr || 0,
        subscriptionCount: unassignedStats._count.id,
        customerCount: 0,
      });
      total.mrr += unassignedStats._sum.mrr || 0;
      total.subscriptionCount += unassignedStats._count.id;
    }

    // Sort by MRR descending
    byProduct.sort((a, b) => b.mrr - a.mrr);

    res.json({ byProduct, total });
  } catch (error) {
    console.error("[API] Error fetching MRR by plan:", error);
    res.status(500).json({ error: "Failed to fetch MRR by plan" });
  }
});

/**
 * GET /api/metrics/:projectId/by-price
 *
 * Returns MRR breakdown by price (pricing tier).
 * Enables "How much MRR comes from monthly vs yearly plans?" analysis.
 */
router.get("/:projectId/by-price", async (req, res) => {
  const { projectId } = req.params;

  try {
    // Get all integrations for this project
    const integrations = await prisma.integration.findMany({
      where: { projectId, isActive: true },
      select: { id: true },
    });

    if (integrations.length === 0) {
      return res.json({ byPrice: [], total: { mrr: 0, subscriptionCount: 0 } });
    }

    const integrationIds = integrations.map((i) => i.id);

    // Get all prices with their products
    const prices = await prisma.price.findMany({
      where: {
        integrationId: { in: integrationIds },
        isActive: true,
      },
      include: {
        product: {
          select: { id: true, name: true },
        },
      },
      orderBy: { amount: "asc" },
    });

    // Calculate MRR for each price
    const byPrice = await Promise.all(
      prices.map(async (price) => {
        // Get subscription stats
        const subscriptionStats = await prisma.subscription.aggregate({
          where: {
            priceId: price.id,
            status: { in: ["active", "trialing"] },
          },
          _sum: { mrr: true },
          _count: { id: true },
        });

        // Get unique customer count
        const customerCount = await prisma.subscription.groupBy({
          by: ["customerId"],
          where: {
            priceId: price.id,
            status: { in: ["active", "trialing"] },
          },
        });

        return {
          priceId: price.id,
          platformId: price.platformId,
          nickname: price.nickname,
          amount: price.amount,
          currency: price.currency,
          interval: price.interval,
          intervalCount: price.intervalCount,
          product: {
            id: price.product.id,
            name: price.product.name,
          },
          mrr: subscriptionStats._sum.mrr || 0,
          subscriptionCount: subscriptionStats._count.id,
          customerCount: customerCount.length,
        };
      })
    );

    // Filter out prices with no subscriptions (optional, remove if you want to see all)
    const activePrices = byPrice.filter((p) => p.subscriptionCount > 0);

    // Calculate totals
    const total = {
      mrr: activePrices.reduce((sum, p) => sum + p.mrr, 0),
      subscriptionCount: activePrices.reduce(
        (sum, p) => sum + p.subscriptionCount,
        0
      ),
    };

    // Sort by MRR descending
    activePrices.sort((a, b) => b.mrr - a.mrr);

    res.json({ byPrice: activePrices, total });
  } catch (error) {
    console.error("[API] Error fetching MRR by price:", error);
    res.status(500).json({ error: "Failed to fetch MRR by price" });
  }
});

/**
 * GET /api/metrics/:projectId/revenue-by-plan
 *
 * Returns revenue breakdown by product (plan) for a date range.
 * Enables "How much revenue did Pro generate this month?" analysis.
 */
router.get("/:projectId/revenue-by-plan", async (req, res) => {
  const { projectId } = req.params;
  const { startDate, endDate } = req.query;

  try {
    const end = endDate ? new Date(endDate) : new Date();
    end.setUTCHours(23, 59, 59, 999);

    const start = startDate ? new Date(startDate) : subDays(end, 30);
    start.setUTCHours(0, 0, 0, 0);

    // Get all integrations for this project
    const integrations = await prisma.integration.findMany({
      where: { projectId, isActive: true },
      select: { id: true },
    });

    if (integrations.length === 0) {
      return res.json({
        byProduct: [],
        total: { grossRevenue: 0, netRevenue: 0, chargeCount: 0 },
      });
    }

    const integrationIds = integrations.map((i) => i.id);

    // Get all products
    const products = await prisma.product.findMany({
      where: {
        integrationId: { in: integrationIds },
        isActive: true,
      },
      include: {
        prices: {
          select: { id: true },
        },
      },
    });

    // Calculate revenue for each product
    const byProduct = await Promise.all(
      products.map(async (product) => {
        const priceIds = product.prices.map((p) => p.id);

        if (priceIds.length === 0) {
          return {
            productId: product.id,
            platformId: product.platformId,
            name: product.name,
            grossRevenue: 0,
            netRevenue: 0,
            fees: 0,
            chargeCount: 0,
          };
        }

        const chargeStats = await prisma.charge.aggregate({
          where: {
            priceId: { in: priceIds },
            status: "succeeded",
            isRefund: false,
            chargeDate: { gte: start, lte: end },
          },
          _sum: { grossAmount: true, netAmount: true, fee: true },
          _count: { id: true },
        });

        return {
          productId: product.id,
          platformId: product.platformId,
          name: product.name,
          grossRevenue: chargeStats._sum.grossAmount || 0,
          netRevenue: chargeStats._sum.netAmount || 0,
          fees: chargeStats._sum.fee || 0,
          chargeCount: chargeStats._count.id,
        };
      })
    );

    // Include unassigned charges
    const unassignedStats = await prisma.charge.aggregate({
      where: {
        integrationId: { in: integrationIds },
        priceId: null,
        status: "succeeded",
        isRefund: false,
        chargeDate: { gte: start, lte: end },
      },
      _sum: { grossAmount: true, netAmount: true, fee: true },
      _count: { id: true },
    });

    if (unassignedStats._count.id > 0) {
      byProduct.push({
        productId: null,
        platformId: null,
        name: "Unassigned",
        grossRevenue: unassignedStats._sum.grossAmount || 0,
        netRevenue: unassignedStats._sum.netAmount || 0,
        fees: unassignedStats._sum.fee || 0,
        chargeCount: unassignedStats._count.id,
      });
    }

    // Calculate totals
    const total = {
      grossRevenue: byProduct.reduce((sum, p) => sum + p.grossRevenue, 0),
      netRevenue: byProduct.reduce((sum, p) => sum + p.netRevenue, 0),
      chargeCount: byProduct.reduce((sum, p) => sum + p.chargeCount, 0),
    };

    // Sort by gross revenue descending
    byProduct.sort((a, b) => b.grossRevenue - a.grossRevenue);

    res.json({ byProduct, total, dateRange: { start, end } });
  } catch (error) {
    console.error("[API] Error fetching revenue by plan:", error);
    res.status(500).json({ error: "Failed to fetch revenue by plan" });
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

    // Get days from period
    const days = period === '7d' ? 7 : period === '90d' ? 90 : 30;
    
    const end = new Date();
    end.setUTCHours(23, 59, 59, 999);
    const start = subDays(end, days);
    start.setUTCHours(0, 0, 0, 0);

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
      netRevenue: latestSnapshot.netRevenue || 0,
      grossRevenue: latestSnapshot.grossRevenue || 0,
      fees: latestSnapshot.fees || 0,
      refunds: latestSnapshot.refunds || 0,
    } : {
      mrr: 0, arr: 0, activeCustomers: 0, activeSubscriptions: 0,
      churnRate: 0, mrrChurnRate: 0, arpu: 0, netRevenue: 0,
      grossRevenue: 0, fees: 0, refunds: 0,
    };

    // Get MRR movement for the month
    const monthStart = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    const movementSnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId,
        date: { gte: monthStart },
      },
    });

    const movement = {
      newMrr: 0, expansionMrr: 0, contractionMrr: 0,
      churnedMrr: 0, reactivationMrr: 0, netMrr: 0,
    };

    for (const snapshot of movementSnapshots) {
      movement.newMrr += snapshot.newMrr || 0;
      movement.expansionMrr += snapshot.expansionMrr || 0;
      movement.contractionMrr += snapshot.contractionMrr || 0;
      movement.churnedMrr += snapshot.churnedMrr || 0;
      movement.reactivationMrr += snapshot.reactivationMrr || 0;
    }
    movement.netMrr = movement.newMrr + movement.expansionMrr + movement.reactivationMrr 
                     - movement.contractionMrr - movement.churnedMrr;

    // Get history
    const historySnapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId,
        date: { gte: start, lte: end },
      },
      orderBy: { date: "asc" },
    });

    const history = historySnapshots.map(s => ({
      date: s.date.toISOString().split('T')[0],
      mrr: s.mrr || 0,
      arr: s.arr || 0,
      activeCustomers: s.activeCustomers || 0,
      activeSubscriptions: s.activeSubscriptions || 0,
      grossRevenue: s.grossRevenue || 0,
      netRevenue: s.netRevenue || 0,
      newMrr: s.newMrr || 0,
      expansionMrr: s.expansionMrr || 0,
      contractionMrr: s.contractionMrr || 0,
      churnedMrr: s.churnedMrr || 0,
      reactivationMrr: s.reactivationMrr || 0,
    }));

    res.json({ summary, movement, history });
  } catch (error) {
    console.error("[API] Error fetching integration metrics:", error);
    res.status(500).json({ error: "Failed to fetch integration metrics" });
  }
});

/**
 * GET /api/metrics/:projectId/daily-by-price
 *
 * Returns daily metrics broken down by price (pricing tier).
 * Enables "How did Pro Monthly vs Pro Yearly perform over time?" analysis.
 *
 * Query params:
 *   - startDate: YYYY-MM-DD (default: 30 days ago)
 *   - endDate: YYYY-MM-DD (default: today)
 *   - priceIds: comma-separated price IDs (optional filter)
 *
 * Returns:
 *   - prices: array of price objects with daily metrics
 *   - totals: aggregated totals across all prices
 */
router.get("/:projectId/daily-by-price", async (req, res) => {
  const { projectId } = req.params;
  const { startDate, endDate, priceIds } = req.query;

  try {
    // Parse date range
    const end = endDate ? new Date(endDate) : new Date();
    end.setUTCHours(23, 59, 59, 999);

    const start = startDate ? new Date(startDate) : subDays(end, 30);
    start.setUTCHours(0, 0, 0, 0);

    // Get all integrations for this project
    const integrations = await prisma.integration.findMany({
      where: { projectId, isActive: true },
      select: { id: true },
    });

    if (integrations.length === 0) {
      return res.json({
        dateRange: {
          start: start.toISOString().split("T")[0],
          end: end.toISOString().split("T")[0],
        },
        prices: [],
        totals: { mrr: 0, activeSubscriptions: 0, activeCustomers: 0 },
      });
    }

    const integrationIds = integrations.map((i) => i.id);

    // Parse optional priceIds filter
    const priceIdFilter = priceIds
      ? priceIds.split(",").map((id) => id.trim())
      : null;

    // Get all prices for these integrations (with product info)
    const pricesQuery = {
      where: {
        integrationId: { in: integrationIds },
        isActive: true,
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            platformId: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    };

    // Apply price filter if specified
    if (priceIdFilter) {
      pricesQuery.where.id = { in: priceIdFilter };
    }

    const prices = await prisma.price.findMany(pricesQuery);

    if (prices.length === 0) {
      return res.json({
        dateRange: {
          start: start.toISOString().split("T")[0],
          end: end.toISOString().split("T")[0],
        },
        prices: [],
        totals: { mrr: 0, activeSubscriptions: 0, activeCustomers: 0 },
      });
    }

    // Import the mrrMovement functions
    const {
      aggregateMovementsByPrice,
      calculateHistoricalMrrByPrice,
      getSubscriptionCountsByPrice,
    } = require("../services/mrrMovement");

    // Generate array of dates in the range
    const dates = [];
    const currentDate = new Date(start);
    while (currentDate <= end) {
      dates.push(new Date(currentDate));
      currentDate.setUTCDate(currentDate.getUTCDate() + 1);
    }

    // Build response for each price
    const priceResults = await Promise.all(
      prices.map(async (price) => {
        const dailyData = [];

        for (const date of dates) {
          const dayStart = new Date(date);
          dayStart.setUTCHours(0, 0, 0, 0);
          const dayEnd = new Date(date);
          dayEnd.setUTCHours(23, 59, 59, 999);

          // Get MRR for this price as of end of day
          const mrrData = await calculateHistoricalMrrByPrice(
            price.integrationId,
            dayEnd
          );

          // Get movements for this day
          const movements = await aggregateMovementsByPrice(
            price.integrationId,
            dayStart,
            dayEnd
          );

          // Get subscription counts
          const subCounts = await getSubscriptionCountsByPrice(
            price.integrationId,
            dayEnd
          );

          const priceMovements = movements[price.id] || {
            newMrr: 0,
            expansionMrr: 0,
            contractionMrr: 0,
            churnedMrr: 0,
            reactivationMrr: 0,
            newCount: 0,
            expansionCount: 0,
            contractionCount: 0,
            churnCount: 0,
            reactivationCount: 0,
          };

          const priceMrr = mrrData.byPrice[price.id] || 0;
          const priceCustomers = mrrData.customerCountsByPrice[price.id] || 0;
          const priceSubscriptions = subCounts[price.id] || 0;

          // Calculate churn rates
          // MRR churn rate = churned MRR / previous day's MRR * 100
          const previousDayMrr =
            dailyData.length > 0
              ? dailyData[dailyData.length - 1].mrr
              : priceMrr;
          const mrrChurnRate =
            previousDayMrr > 0
              ? (priceMovements.churnedMrr / previousDayMrr) * 100
              : 0;

          // Customer churn rate = churned customers / previous day's customers * 100
          const previousDayCustomers =
            dailyData.length > 0
              ? dailyData[dailyData.length - 1].activeCustomers
              : priceCustomers;
          const churnRate =
            previousDayCustomers > 0
              ? (priceMovements.churnCount / previousDayCustomers) * 100
              : 0;

          dailyData.push({
            date: dayStart.toISOString().split("T")[0],
            mrr: priceMrr,
            activeSubscriptions: priceSubscriptions,
            activeCustomers: priceCustomers,
            newMrr: priceMovements.newMrr,
            expansionMrr: priceMovements.expansionMrr,
            contractionMrr: priceMovements.contractionMrr,
            churnedMrr: priceMovements.churnedMrr,
            reactivationMrr: priceMovements.reactivationMrr,
            churnRate: Math.round(churnRate * 100) / 100,
            mrrChurnRate: Math.round(mrrChurnRate * 100) / 100,
          });
        }

        return {
          priceId: price.id,
          platformId: price.platformId,
          priceName:
            price.nickname || `${price.amount / 100}/${price.interval}`,
          productId: price.product?.id || null,
          productName: price.product?.name || "Unknown Product",
          interval: price.interval,
          intervalCount: price.intervalCount,
          amount: price.amount,
          currency: price.currency,
          daily: dailyData,
        };
      })
    );

    // Calculate totals (sum across all prices for the last day)
    const lastDay = dates[dates.length - 1];
    const lastDayEnd = new Date(lastDay);
    lastDayEnd.setUTCHours(23, 59, 59, 999);

    let totalMrr = 0;
    let totalSubscriptions = 0;
    let totalCustomers = new Set();

    for (const integrationId of integrationIds) {
      const mrrData = await calculateHistoricalMrrByPrice(
        integrationId,
        lastDayEnd
      );
      totalMrr += mrrData.total;

      const subCounts = await getSubscriptionCountsByPrice(
        integrationId,
        lastDayEnd
      );
      for (const count of Object.values(subCounts)) {
        totalSubscriptions += count;
      }
    }

    // Filter out prices with no activity if they have no MRR and no movements
    const activePrices = priceResults.filter((p) => {
      const hasMrr = p.daily.some((d) => d.mrr > 0);
      const hasMovements = p.daily.some(
        (d) =>
          d.newMrr > 0 ||
          d.expansionMrr > 0 ||
          d.contractionMrr > 0 ||
          d.churnedMrr > 0 ||
          d.reactivationMrr > 0
      );
      return hasMrr || hasMovements;
    });

    res.json({
      dateRange: {
        start: start.toISOString().split("T")[0],
        end: end.toISOString().split("T")[0],
      },
      prices: activePrices,
      totals: {
        mrr: totalMrr,
        activeSubscriptions: totalSubscriptions,
      },
    });
  } catch (error) {
    console.error("[API] Error fetching daily metrics by price:", error);
    res.status(500).json({ error: "Failed to fetch daily metrics by price" });
  }
});

module.exports = router;
