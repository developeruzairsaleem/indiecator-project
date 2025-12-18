/**
 * Transactions Routes
 *
 * Provides API endpoints for viewing charges (revenue transactions)
 *
 * NOTE: In our schema, we use "Charge" instead of "Transaction" because
 * charges represent actual money movement (revenue). This is clearer
 * than the generic term "transaction".
 */

const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma");

/**
 * GET /api/transactions/recent/:projectId
 *
 * Returns the most recent charges for a project
 * Query params:
 *   - limit: number of transactions (default: 20, max: 100)
 *   - type: "all" | "charges" | "refunds" (default: "all")
 */
router.get("/recent/:projectId", async (req, res) => {
  const { projectId } = req.params;
  const { limit = 20, type = "all" } = req.query;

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

    // Build where clause
    const whereClause = {
      integrationId: { in: integrationIds },
      status: "succeeded",
    };

    if (type === "charges") {
      whereClause.isRefund = false;
    } else if (type === "refunds") {
      whereClause.isRefund = true;
    }

    const charges = await prisma.charge.findMany({
      where: whereClause,
      orderBy: { chargeDate: "desc" },
      // @ts-ignore
      take: Math.min(parseInt(limit), 100),
      include: {
        customer: {
          select: {
            name: true,
            email: true,
          },
        },
        integration: {
          select: {
            provider: true,
          },
        },
      },
    });

    // Format response
    const formatted = charges.map((charge) => ({
      id: charge.id,
      type: charge.isRefund ? "refund" : "charge",
      grossAmount: charge.grossAmount,
      fee: charge.fee,
      netAmount: charge.isRefund ? -charge.netAmount : charge.netAmount, // Refunds shown as negative
      currency: charge.currency,
      status: charge.status,
      date: charge.chargeDate,
      customerName: charge.customer?.name || charge.customer?.email || "Guest",
      customerEmail: charge.customer?.email,
      provider: charge.integration?.provider,
      description: charge.description,
    }));

    res.json(formatted);
  } catch (error) {
    console.error("[API] Error fetching recent transactions:", error);
    res.status(500).json({ error: "Failed to fetch transactions" });
  }
});

/**
 * GET /api/transactions/revenue/:projectId
 *
 * Returns revenue summary for a project
 * Query params:
 *   - startDate: YYYY-MM-DD
 *   - endDate: YYYY-MM-DD
 */
router.get("/revenue/:projectId", async (req, res) => {
  const { projectId } = req.params;
  const { startDate, endDate } = req.query;

  try {
    const integrations = await prisma.integration.findMany({
      where: { projectId, isActive: true },
      select: { id: true },
    });

    if (integrations.length === 0) {
      return res.json({
        grossRevenue: 0,
        fees: 0,
        refunds: 0,
        netRevenue: 0,
        chargeCount: 0,
        refundCount: 0,
      });
    }

    const integrationIds = integrations.map((i) => i.id);

    // Build date filter
    const dateFilter = {};
    if (startDate) {
      // @ts-ignore
      const start = new Date(startDate);
      start.setUTCHours(0, 0, 0, 0);
      dateFilter.gte = start;
    }
    if (endDate) {
      // @ts-ignore
      const end = new Date(endDate);
      end.setUTCHours(23, 59, 59, 999);
      dateFilter.lte = end;
    }

    // Get charges
    const charges = await prisma.charge.findMany({
      where: {
        integrationId: { in: integrationIds },
        status: "succeeded",
        isRefund: false,
        ...(Object.keys(dateFilter).length > 0 && { chargeDate: dateFilter }),
      },
    });

    // Get refunds
    const refunds = await prisma.charge.findMany({
      where: {
        integrationId: { in: integrationIds },
        isRefund: true,
        ...(Object.keys(dateFilter).length > 0 && { chargeDate: dateFilter }),
      },
    });

    // Calculate totals
    const grossRevenue = charges.reduce((sum, c) => sum + c.grossAmount, 0);
    const fees = charges.reduce((sum, c) => sum + c.fee, 0);
    const refundAmount = refunds.reduce((sum, r) => sum + r.grossAmount, 0);
    const netRevenue = grossRevenue - fees - refundAmount;

    res.json({
      grossRevenue,
      fees,
      refunds: refundAmount,
      netRevenue,
      chargeCount: charges.length,
      refundCount: refunds.length,
    });
  } catch (error) {
    console.error("[API] Error fetching revenue:", error);
    res.status(500).json({ error: "Failed to fetch revenue" });
  }
});

/**
 * GET /api/transactions/customer/:customerId
 *
 * Returns all transactions for a specific customer
 */
router.get("/customer/:customerId", async (req, res) => {
  const { customerId } = req.params;
  const { limit = 50 } = req.query;

  try {
    const charges = await prisma.charge.findMany({
      where: { customerId },
      orderBy: { chargeDate: "desc" },
      // @ts-ignore
      take: Math.min(parseInt(limit), 100),
    });

    const formatted = charges.map((charge) => ({
      id: charge.id,
      type: charge.isRefund ? "refund" : "charge",
      grossAmount: charge.grossAmount,
      fee: charge.fee,
      netAmount: charge.isRefund ? -charge.netAmount : charge.netAmount,
      currency: charge.currency,
      status: charge.status,
      date: charge.chargeDate,
      description: charge.description,
    }));

    res.json(formatted);
  } catch (error) {
    console.error("[API] Error fetching customer transactions:", error);
    res.status(500).json({ error: "Failed to fetch customer transactions" });
  }
});

module.exports = router;
