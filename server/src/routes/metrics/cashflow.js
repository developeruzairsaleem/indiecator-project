"use strict";

function registerCashflowRoutes(router, deps) {
  const {
    authMiddleware,
    prisma,
    getUserIntegrationIds,
    resolveDateRangeFromQuery,
    buildEmptyMetricsMetadata,
    buildMonthlyCashflow,
    buildSubscriptionIntervalMap,
    buildReportingHistoryFromPlanSnapshots,
    getCashflowDrilldown,
  } = deps;

  async function sendCashflowDrilldown(res, context) {
    const result = await getCashflowDrilldown(context, prisma);
    res.json(result);
  }

  router.get("/portfolio/cashflow-breakdown", authMiddleware, async (req, res) => {
    try {
      const integrationIds = await getUserIntegrationIds(req.user.id);
      const reportingCurrency = req.user.reportingCurrency || "USD";

      if (integrationIds.length === 0) {
        return res.json({
          monthly: [],
          meta: buildEmptyMetricsMetadata(reportingCurrency),
        });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);

      const charges = await prisma.charge.findMany({
        where: {
          integrationId: { in: integrationIds },
          status: "succeeded",
          chargeDate: { gte: start, lte: end },
        },
        include: { price: { select: { interval: true } } },
        orderBy: { chargeDate: "asc" },
      });

      const intervalMap = await buildSubscriptionIntervalMap(charges, {
        integrationId: { in: integrationIds },
      });
      const result = await buildMonthlyCashflow(charges, intervalMap, reportingCurrency);

      res.json(result);
    } catch (error) {
      console.error("[API] Error fetching portfolio cashflow breakdown:", error);
      res.status(500).json({ error: "Failed to fetch cashflow breakdown" });
    }
  });

  router.get("/portfolio/cashflow-drilldown", authMiddleware, async (req, res) => {
    try {
      const integrationIds = await getUserIntegrationIds(req.user.id);
      const reportingCurrency = req.user.reportingCurrency || "USD";

      if (integrationIds.length === 0) {
        return sendCashflowDrilldown(res, {
          integrationIds: [],
          reportingCurrency,
          start: new Date(),
          end: new Date(),
        });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
      return sendCashflowDrilldown(res, {
        integrationIds,
        reportingCurrency,
        start,
        end,
      });
    } catch (error) {
      console.error("[API] Error fetching portfolio cashflow drilldown:", error);
      res.status(500).json({ error: "Failed to fetch cashflow drilldown" });
    }
  });

  router.get("/project/:projectId/cashflow-breakdown", authMiddleware, async (req, res) => {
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
      const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);

      if (integrationIds.length === 0) {
        return res.json({
          monthly: [],
          meta: buildEmptyMetricsMetadata(reportingCurrency),
        });
      }

      const charges = await prisma.charge.findMany({
        where: {
          integrationId: { in: integrationIds },
          status: "succeeded",
          chargeDate: { gte: start, lte: end },
        },
        include: { price: { select: { interval: true } } },
        orderBy: { chargeDate: "asc" },
      });

      const intervalMap = await buildSubscriptionIntervalMap(charges, {
        integrationId: { in: integrationIds },
      });
      const result = await buildMonthlyCashflow(charges, intervalMap, reportingCurrency);

      res.json(result);
    } catch (error) {
      console.error("[API] Error fetching project cashflow breakdown:", error);
      res.status(500).json({ error: "Failed to fetch cashflow breakdown" });
    }
  });

  router.get("/project/:projectId/cashflow-drilldown", authMiddleware, async (req, res) => {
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
      const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
      return sendCashflowDrilldown(res, {
        integrationIds,
        reportingCurrency,
        start,
        end,
      });
    } catch (error) {
      console.error("[API] Error fetching project cashflow drilldown:", error);
      res.status(500).json({ error: "Failed to fetch cashflow drilldown" });
    }
  });

  router.get("/integration/:integrationId/cashflow-breakdown", authMiddleware, async (req, res) => {
    const { integrationId } = req.params;

    try {
      const reportingCurrency = req.user.reportingCurrency || "USD";
      const integration = await prisma.integration.findFirst({
        where: { id: integrationId },
        include: {
          project: { select: { userId: true } },
        },
      });

      if (!integration || integration.project.userId !== req.user.id) {
        return res.status(404).json({ error: "Integration not found" });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, [integrationId]);

      const charges = await prisma.charge.findMany({
        where: {
          integrationId,
          status: "succeeded",
          chargeDate: { gte: start, lte: end },
        },
        include: { price: { select: { interval: true } } },
        orderBy: { chargeDate: "asc" },
      });

      const intervalMap = await buildSubscriptionIntervalMap(charges, { integrationId });
      const result = await buildMonthlyCashflow(charges, intervalMap, reportingCurrency);

      res.json(result);
    } catch (error) {
      console.error("[API] Error fetching integration cashflow breakdown:", error);
      res.status(500).json({ error: "Failed to fetch cashflow breakdown" });
    }
  });

  router.get("/integration/:integrationId/cashflow-drilldown", authMiddleware, async (req, res) => {
    const { integrationId } = req.params;

    try {
      const reportingCurrency = req.user.reportingCurrency || "USD";
      const integration = await prisma.integration.findFirst({
        where: { id: integrationId },
        include: {
          project: { select: { userId: true } },
        },
      });

      if (!integration || integration.project.userId !== req.user.id) {
        return res.status(404).json({ error: "Integration not found" });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, [integrationId]);
      return sendCashflowDrilldown(res, {
        integrationIds: [integrationId],
        reportingCurrency,
        start,
        end,
      });
    } catch (error) {
      console.error("[API] Error fetching integration cashflow drilldown:", error);
      res.status(500).json({ error: "Failed to fetch cashflow drilldown" });
    }
  });

  router.get("/plan/:planId/cashflow-breakdown", authMiddleware, async (req, res) => {
    const { planId } = req.params;

    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.set("Pragma", "no-cache");

    try {
      const reportingCurrency = req.user.reportingCurrency || "USD";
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
        return res.status(404).json({ error: "Plan not found" });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, [price.integrationId]);

      const planSnapshotRows = await prisma.planDailySnapshot.findMany({
        where: {
          priceId: planId,
          date: { gte: start, lte: end },
        },
        orderBy: [{ date: "asc" }, { currency: "asc" }],
      });

      const historyResult = await buildReportingHistoryFromPlanSnapshots(
        planSnapshotRows,
        reportingCurrency,
        { start, end },
        prisma
      );

      const monthlyMap = new Map();
      for (const row of historyResult.history) {
        const monthKey = row.date.slice(0, 7);
        if (!monthlyMap.has(monthKey)) {
          monthlyMap.set(monthKey, {
            month: monthKey,
            grossRevenue: 0,
            fees: 0,
            refunds: 0,
            netCash: 0,
          });
        }
        const bucket = monthlyMap.get(monthKey);
        bucket.grossRevenue += Number(row.grossRevenue || 0);
        bucket.fees += Number(row.fees || 0);
        bucket.refunds += Number(row.refunds || 0);
        bucket.netCash += Number(row.netRevenue || 0);
      }

      const monthly = Array.from(monthlyMap.values()).sort((a, b) =>
        a.month.localeCompare(b.month)
      );
      const meta = buildEmptyMetricsMetadata(reportingCurrency);
      meta.sourceCurrencies = [...historyResult.sourceCurrencies];
      meta.missingConversionCurrencies = [...historyResult.missingConversionCurrencies];
      res.json({ monthly, isPlanLevel: true, meta });
    } catch (error) {
      console.error("[API] Error fetching plan cashflow breakdown:", error);
      res.status(500).json({ error: "Failed to fetch cashflow breakdown" });
    }
  });

  router.get("/plan/:planId/cashflow-drilldown", authMiddleware, async (req, res) => {
    const { planId } = req.params;

    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.set("Pragma", "no-cache");

    try {
      const reportingCurrency = req.user.reportingCurrency || "USD";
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
        return res.status(404).json({ error: "Plan not found" });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, [price.integrationId]);
      return sendCashflowDrilldown(res, {
        integrationIds: [price.integrationId],
        reportingCurrency,
        start,
        end,
        priceId: price.id,
      });
    } catch (error) {
      console.error("[API] Error fetching plan cashflow drilldown:", error);
      res.status(500).json({ error: "Failed to fetch cashflow drilldown" });
    }
  });
}

module.exports = {
  registerCashflowRoutes,
};
