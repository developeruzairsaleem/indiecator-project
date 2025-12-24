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
