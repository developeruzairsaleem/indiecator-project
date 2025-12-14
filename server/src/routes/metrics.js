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

/**
 * GET /api/metrics/:projectId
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
 * Useful for understanding where MRR is coming from/going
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
        newMrr: 0,
        expansionMrr: 0,
        contractionMrr: 0,
        churnedMrr: 0,
        reactivationMrr: 0,
        netNewMrr: 0,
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
      newMrr: 0,
      expansionMrr: 0,
      contractionMrr: 0,
      churnedMrr: 0,
      reactivationMrr: 0,
    };

    for (const snapshot of snapshots) {
      breakdown.newMrr += snapshot.newMrr;
      breakdown.expansionMrr += snapshot.expansionMrr;
      breakdown.contractionMrr += snapshot.contractionMrr;
      breakdown.churnedMrr += snapshot.churnedMrr;
      breakdown.reactivationMrr += snapshot.reactivationMrr;
    }

    // Net new MRR = gains - losses
    const netNewMrr =
      breakdown.newMrr +
      breakdown.expansionMrr +
      breakdown.reactivationMrr -
      breakdown.contractionMrr -
      breakdown.churnedMrr;

    res.json({
      ...breakdown,
      netNewMrr,
    });
  } catch (error) {
    console.error("[API] Error fetching MRR breakdown:", error);
    res.status(500).json({ error: "Failed to fetch MRR breakdown" });
  }
});

/**
 * GET /api/metrics/integration/:integrationId
 *
 * Returns metrics for a specific integration
 * Useful for showing per-provider breakdown
 */
router.get("/integration/:integrationId", async (req, res) => {
  const { integrationId } = req.params;
  const { startDate, endDate } = req.query;

  try {
    const end = endDate ? new Date(endDate) : new Date();
    end.setUTCHours(23, 59, 59, 999);

    const start = startDate ? new Date(startDate) : subDays(end, 30);
    start.setUTCHours(0, 0, 0, 0);

    const snapshots = await prisma.dailySnapshot.findMany({
      where: {
        integrationId,
        date: {
          gte: start,
          lte: end,
        },
      },
      orderBy: { date: "asc" },
    });

    res.json(snapshots);
  } catch (error) {
    console.error("[API] Error fetching integration metrics:", error);
    res.status(500).json({ error: "Failed to fetch integration metrics" });
  }
});

module.exports = router;
