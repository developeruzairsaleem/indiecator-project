"use strict";

const { getArpuAnalytics, buildComparison } = require("../../services/arpuAnalytics");

function parseIntSafe(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function buildEmptyArpuResponse(reportingCurrency, buildEmptyMetricsMetadata) {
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

function registerArpuRoutes(router, deps) {
  const {
    authMiddleware,
    prisma,
    getUserIntegrationIds,
    resolveDateRangeFromQuery,
    resolvePreviousDateRangeFromQuery,
    buildEmptyMetricsMetadata,
  } = deps;

  router.get("/portfolio/arpu", authMiddleware, async (req, res) => {
    try {
      const reportingCurrency = req.user.reportingCurrency || "USD";
      const integrationIds = await getUserIntegrationIds(req.user.id);

      if (integrationIds.length === 0) {
        return res.json(buildEmptyArpuResponse(reportingCurrency, buildEmptyMetricsMetadata));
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
        comparison: buildComparison(currentData.summary, previousData.summary),
        history: currentData.history,
        meta: currentData.meta,
      });
    } catch (error) {
      console.error("[API] Error fetching portfolio ARPU metrics:", error);
      return res.status(500).json({ error: "Failed to fetch ARPU metrics" });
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
        return res.json(buildEmptyArpuResponse(reportingCurrency, buildEmptyMetricsMetadata));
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
        comparison: buildComparison(currentData.summary, previousData.summary),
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
        comparison: buildComparison(currentData.summary, previousData.summary),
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
        comparison: buildComparison(currentData.summary, previousData.summary),
        history: currentData.history,
        meta: currentData.meta,
      });
    } catch (error) {
      console.error("[API] Error fetching plan ARPU metrics:", error);
      return res.status(500).json({ error: "Failed to fetch ARPU metrics" });
    }
  });
}

module.exports = {
  registerArpuRoutes,
};
