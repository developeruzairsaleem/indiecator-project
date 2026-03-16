"use strict";

const { getLtvAnalytics } = require("../../services/ltvAnalytics");

function parseLtvBucket(bucket) {
  if (bucket === "day" || bucket === "week" || bucket === "month") {
    return bucket;
  }
  return "month";
}

function parseIntSafe(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function registerLtvRoutes(router, deps) {
  const {
    authMiddleware,
    prisma,
    getUserIntegrationIds,
    resolveDateRangeFromQuery,
  } = deps;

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
          page: parseIntSafe(page, 1),
          limit: parseIntSafe(limit, 20),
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
          page: parseIntSafe(page, 1),
          limit: parseIntSafe(limit, 20),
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
          page: parseIntSafe(page, 1),
          limit: parseIntSafe(limit, 20),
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
          page: parseIntSafe(page, 1),
          limit: parseIntSafe(limit, 20),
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
}

module.exports = {
  registerLtvRoutes,
};
