"use strict";

function getSingleQueryValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeMetric(value) {
  switch (value) {
    case "new_customers":
    case "churned_customers":
    case "active_customers":
      return value;
    default:
      return "active_customers";
  }
}

function registerCustomerPopulationDrilldownRoutes(router, deps) {
  const {
    authMiddleware,
    prisma,
    getUserIntegrationIds,
    resolveDateRangeFromQuery,
    getCustomerPopulationDrilldown,
  } = deps;

  async function sendPopulationDrilldown(res, context) {
    const result = await getCustomerPopulationDrilldown(context, prisma);
    res.json(result);
  }

  router.get("/portfolio/customer-population-drilldown", authMiddleware, async (req, res) => {
    try {
      const integrationIds = await getUserIntegrationIds(req.user.id);
      const reportingCurrency = req.user.reportingCurrency || "USD";
      const metric = normalizeMetric(getSingleQueryValue(req.query.metric));

      if (!integrationIds.length) {
        return sendPopulationDrilldown(res, {
          integrationIds: [],
          reportingCurrency,
          start: new Date(),
          end: new Date(),
          metric,
        });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
      return sendPopulationDrilldown(res, {
        integrationIds,
        reportingCurrency,
        start,
        end,
        metric,
      });
    } catch (error) {
      console.error("[API] Error fetching portfolio customer population drilldown:", error);
      res.status(500).json({ error: "Failed to fetch customer population drilldown" });
    }
  });

  router.get("/project/:projectId/customer-population-drilldown", authMiddleware, async (req, res) => {
    try {
      const project = await prisma.project.findFirst({
        where: { id: req.params.projectId, userId: req.user.id },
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
      return sendPopulationDrilldown(res, {
        integrationIds,
        reportingCurrency: req.user.reportingCurrency || "USD",
        start,
        end,
        metric: normalizeMetric(getSingleQueryValue(req.query.metric)),
      });
    } catch (error) {
      console.error("[API] Error fetching project customer population drilldown:", error);
      res.status(500).json({ error: "Failed to fetch customer population drilldown" });
    }
  });

  router.get("/integration/:integrationId/customer-population-drilldown", authMiddleware, async (req, res) => {
    try {
      const integration = await prisma.integration.findFirst({
        where: { id: req.params.integrationId },
        include: {
          project: { select: { userId: true } },
        },
      });

      if (!integration || integration.project.userId !== req.user.id) {
        return res.status(404).json({ error: "Integration not found" });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, [integration.id]);
      return sendPopulationDrilldown(res, {
        integrationIds: [integration.id],
        reportingCurrency: req.user.reportingCurrency || "USD",
        start,
        end,
        metric: normalizeMetric(getSingleQueryValue(req.query.metric)),
      });
    } catch (error) {
      console.error("[API] Error fetching integration customer population drilldown:", error);
      res.status(500).json({ error: "Failed to fetch customer population drilldown" });
    }
  });

  router.get("/plan/:priceId/customer-population-drilldown", authMiddleware, async (req, res) => {
    try {
      const price = await prisma.price.findUnique({
        where: { id: req.params.priceId },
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
      return sendPopulationDrilldown(res, {
        integrationIds: [price.integrationId],
        reportingCurrency: req.user.reportingCurrency || "USD",
        start,
        end,
        priceId: price.id,
        metric: normalizeMetric(getSingleQueryValue(req.query.metric)),
      });
    } catch (error) {
      console.error("[API] Error fetching plan customer population drilldown:", error);
      res.status(500).json({ error: "Failed to fetch customer population drilldown" });
    }
  });
}

module.exports = {
  registerCustomerPopulationDrilldownRoutes,
};
