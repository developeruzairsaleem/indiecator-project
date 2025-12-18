/**
 * Plans Routes
 *
 * API endpoints for viewing and managing Products and Prices (Plans).
 *
 * Plans hierarchy:
 * - Product = A plan (e.g., "Pro Plan", "Ultra Plan")
 * - Price = A pricing option for a product (e.g., "$10/month", "$100/year")
 *
 * This enables:
 * - Viewing all plans/products
 * - Seeing MRR breakdown by plan
 * - Filtering subscriptions by plan
 * - Revenue analysis by plan
 */

const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma");

/**
 * GET /api/plans/:projectId
 *
 * List all products (plans) for a project with their prices and stats.
 */
router.get("/:projectId", async (req, res) => {
  const { projectId } = req.params;

  try {
    // Get all integrations for this project
    const integrations = await prisma.integration.findMany({
      where: { projectId, isActive: true },
      select: { id: true },
    });

    if (integrations.length === 0) {
      return res.json([]);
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
          where: { isActive: true },
          orderBy: { amount: "asc" },
        },
      },
      orderBy: { name: "asc" },
    });

    // Calculate stats for each product
    const productsWithStats = await Promise.all(
      products.map(async (product) => {
        const priceIds = product.prices.map((p) => p.id);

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

        // Stats per price
        const pricesWithStats = await Promise.all(
          product.prices.map(async (price) => {
            const priceStats = await prisma.subscription.aggregate({
              where: {
                priceId: price.id,
                status: { in: ["active", "trialing"] },
              },
              _sum: { mrr: true },
              _count: { id: true },
            });

            return {
              id: price.id,
              platformId: price.platformId,
              nickname: price.nickname,
              amount: price.amount,
              currency: price.currency,
              interval: price.interval,
              intervalCount: price.intervalCount,
              subscriptionCount: priceStats._count.id,
              mrr: priceStats._sum.mrr || 0,
            };
          })
        );

        return {
          id: product.id,
          platformId: product.platformId,
          name: product.name,
          description: product.description,
          prices: pricesWithStats,
          totalMrr: subscriptionStats._sum.mrr || 0,
          totalSubscriptions: subscriptionStats._count.id,
          totalCustomers: customerCount.length,
        };
      })
    );

    res.json(productsWithStats);
  } catch (error) {
    console.error("[API] Error fetching plans:", error);
    res.status(500).json({ error: "Failed to fetch plans" });
  }
});

/**
 * GET /api/plans/:projectId/:productId
 *
 * Get a single product with detailed stats.
 */
router.get("/:projectId/:productId", async (req, res) => {
  const { projectId, productId } = req.params;

  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: {
        prices: {
          where: { isActive: true },
          orderBy: { amount: "asc" },
        },
        integration: {
          select: { projectId: true },
        },
      },
    });

    if (!product || product.integration.projectId !== projectId) {
      return res.status(404).json({ error: "Product not found" });
    }

    const priceIds = product.prices.map((p) => p.id);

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

    // Stats per price
    const pricesWithStats = await Promise.all(
      product.prices.map(async (price) => {
        const priceStats = await prisma.subscription.aggregate({
          where: {
            priceId: price.id,
            status: { in: ["active", "trialing"] },
          },
          _sum: { mrr: true },
          _count: { id: true },
        });

        return {
          id: price.id,
          platformId: price.platformId,
          nickname: price.nickname,
          amount: price.amount,
          currency: price.currency,
          interval: price.interval,
          intervalCount: price.intervalCount,
          subscriptionCount: priceStats._count.id,
          mrr: priceStats._sum.mrr || 0,
        };
      })
    );

    res.json({
      id: product.id,
      platformId: product.platformId,
      name: product.name,
      description: product.description,
      prices: pricesWithStats,
      totalMrr: subscriptionStats._sum.mrr || 0,
      totalSubscriptions: subscriptionStats._count.id,
      totalCustomers: customerCount.length,
    });
  } catch (error) {
    console.error("[API] Error fetching product:", error);
    res.status(500).json({ error: "Failed to fetch product" });
  }
});

/**
 * GET /api/plans/:projectId/:productId/subscriptions
 *
 * Get all subscriptions for a specific product/plan.
 */
router.get("/:projectId/:productId/subscriptions", async (req, res) => {
  const { projectId, productId } = req.params;
  const { status = "active", limit = 50 } = req.query;

  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: {
        prices: { select: { id: true } },
        integration: { select: { projectId: true } },
      },
    });

    if (!product || product.integration.projectId !== projectId) {
      return res.status(404).json({ error: "Product not found" });
    }

    const priceIds = product.prices.map((p) => p.id);

    // Build status filter
    let statusFilter = {};
    if (status === "active") {
      statusFilter = { in: ["active", "trialing"] };
    } else if (status === "canceled") {
      statusFilter = "canceled";
    } else if (status === "all") {
      statusFilter = undefined;
    }

    const subscriptions = await prisma.subscription.findMany({
      where: {
        priceId: { in: priceIds },
        ...(statusFilter && { status: statusFilter }),
      },
      include: {
        customer: {
          select: { id: true, name: true, email: true },
        },
        price: {
          select: {
            id: true,
            nickname: true,
            amount: true,
            interval: true,
          },
        },
      },
      orderBy: { startedAt: "desc" },
      // @ts-ignore
      take: Math.min(parseInt(limit), 100),
    });

    const formatted = subscriptions.map((sub) => ({
      id: sub.id,
      platformId: sub.platformId,
      status: sub.status,
      mrr: sub.mrr,
      amount: sub.amount,
      interval: sub.interval,
      startedAt: sub.startedAt,
      canceledAt: sub.canceledAt,
      customer: sub.customer,
      price: sub.price,
    }));

    res.json(formatted);
  } catch (error) {
    console.error("[API] Error fetching product subscriptions:", error);
    res.status(500).json({ error: "Failed to fetch subscriptions" });
  }
});

/**
 * GET /api/plans/:projectId/:productId/customers
 *
 * Get all customers subscribed to a specific product/plan.
 */
router.get("/:projectId/:productId/customers", async (req, res) => {
  const { projectId, productId } = req.params;
  const { limit = 50 } = req.query;

  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: {
        prices: { select: { id: true } },
        integration: { select: { projectId: true } },
      },
    });

    if (!product || product.integration.projectId !== projectId) {
      return res.status(404).json({ error: "Product not found" });
    }

    const priceIds = product.prices.map((p) => p.id);

    // Get customers with active subscriptions to this product
    const subscriptions = await prisma.subscription.findMany({
      where: {
        priceId: { in: priceIds },
        status: { in: ["active", "trialing"] },
      },
      include: {
        customer: true,
        price: {
          select: { nickname: true, amount: true, interval: true },
        },
      },
      orderBy: { startedAt: "desc" },
    });

    // Group by customer (a customer might have multiple subs)
    const customerMap = new Map();
    for (const sub of subscriptions) {
      if (!customerMap.has(sub.customerId)) {
        customerMap.set(sub.customerId, {
          id: sub.customer.id,
          platformId: sub.customer.platformId,
          name: sub.customer.name,
          email: sub.customer.email,
          country: sub.customer.country,
          firstChargeAt: sub.customer.firstChargeAt,
          subscriptions: [],
          totalMrr: 0,
        });
      }
      const customerData = customerMap.get(sub.customerId);
      customerData.subscriptions.push({
        id: sub.id,
        status: sub.status,
        mrr: sub.mrr,
        price: sub.price,
      });
      customerData.totalMrr += sub.mrr;
    }

    const customers = Array.from(customerMap.values())
      .sort((a, b) => b.totalMrr - a.totalMrr)
      // @ts-ignore
      .slice(0, Math.min(parseInt(limit), 100));

    res.json(customers);
  } catch (error) {
    console.error("[API] Error fetching product customers:", error);
    res.status(500).json({ error: "Failed to fetch customers" });
  }
});

/**
 * GET /api/plans/:projectId/price/:priceId
 *
 * Get details for a specific price.
 */
router.get("/:projectId/price/:priceId", async (req, res) => {
  const { projectId, priceId } = req.params;

  try {
    const price = await prisma.price.findUnique({
      where: { id: priceId },
      include: {
        product: true,
        integration: { select: { projectId: true } },
      },
    });

    if (!price || price.integration.projectId !== projectId) {
      return res.status(404).json({ error: "Price not found" });
    }

    // Get subscription stats
    const subscriptionStats = await prisma.subscription.aggregate({
      where: {
        priceId: price.id,
        status: { in: ["active", "trialing"] },
      },
      _sum: { mrr: true },
      _count: { id: true },
    });

    // Get revenue stats (last 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const revenueStats = await prisma.charge.aggregate({
      where: {
        priceId: price.id,
        status: "succeeded",
        isRefund: false,
        chargeDate: { gte: thirtyDaysAgo },
      },
      _sum: { grossAmount: true, netAmount: true },
      _count: { id: true },
    });

    res.json({
      id: price.id,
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
      stats: {
        subscriptionCount: subscriptionStats._count.id,
        mrr: subscriptionStats._sum.mrr || 0,
        last30DaysRevenue: revenueStats._sum.grossAmount || 0,
        last30DaysNetRevenue: revenueStats._sum.netAmount || 0,
        last30DaysCharges: revenueStats._count.id,
      },
    });
  } catch (error) {
    console.error("[API] Error fetching price:", error);
    res.status(500).json({ error: "Failed to fetch price" });
  }
});

module.exports = router;
