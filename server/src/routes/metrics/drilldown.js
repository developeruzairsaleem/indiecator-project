"use strict";

function registerMetricsDrilldownRoutes(router, deps) {
  const {
    authMiddleware,
    prisma,
    getUserIntegrationIds,
    resolveDateRangeFromQuery,
    buildEmptyMetricsMetadata,
    getMovementDrilldown,
    getFxDrilldown,
  } = deps;

  async function sendDrilldown(res, context) {
    const {
      integrationIds,
      reportingCurrency,
      start,
      end,
      priceId = null,
    } = context;

    const [movementItems, fx] = await Promise.all([
      getMovementDrilldown(
        {
          integrationIds,
          reportingCurrency,
          start,
          end,
          priceId,
        },
        prisma
      ),
      getFxDrilldown(
        {
          integrationIds,
          reportingCurrency,
          start,
          end,
          priceId,
        },
        prisma
      ),
    ]);

    const meta = buildEmptyMetricsMetadata(reportingCurrency);
    meta.sourceCurrencies = [...new Set(fx.sourceCurrencies || [])];
    meta.conversionSource = fx.conversionSource || meta.conversionSource;
    meta.conversionDatePolicy = fx.conversionDatePolicy || meta.conversionDatePolicy;

    res.json({
      range: {
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
      meta,
      movementItems,
      fx: {
        totalAdjustmentMrr: fx.totalAdjustmentMrr || 0,
        byCurrency: fx.byCurrency || [],
      },
    });
  }

  router.get("/portfolio/drilldown", authMiddleware, async (req, res) => {
    try {
      const integrationIds = await getUserIntegrationIds(req.user.id);
      if (!integrationIds.length) {
        return sendDrilldown(res, {
          integrationIds: [],
          reportingCurrency: req.user.reportingCurrency || "USD",
          start: new Date(),
          end: new Date(),
        });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
      return sendDrilldown(res, {
        integrationIds,
        reportingCurrency: req.user.reportingCurrency || "USD",
        start,
        end,
      });
    } catch (error) {
      console.error("[API] Error fetching portfolio metrics drilldown:", error);
      res.status(500).json({ error: "Failed to fetch metrics drilldown" });
    }
  });

  router.get("/project/:projectId/drilldown", authMiddleware, async (req, res) => {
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
      return sendDrilldown(res, {
        integrationIds,
        reportingCurrency: req.user.reportingCurrency || "USD",
        start,
        end,
      });
    } catch (error) {
      console.error("[API] Error fetching project metrics drilldown:", error);
      res.status(500).json({ error: "Failed to fetch metrics drilldown" });
    }
  });

  router.get("/integration/:integrationId/drilldown", authMiddleware, async (req, res) => {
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
      return sendDrilldown(res, {
        integrationIds: [integration.id],
        reportingCurrency: req.user.reportingCurrency || "USD",
        start,
        end,
      });
    } catch (error) {
      console.error("[API] Error fetching integration metrics drilldown:", error);
      res.status(500).json({ error: "Failed to fetch metrics drilldown" });
    }
  });

  router.get("/plan/:priceId/drilldown", authMiddleware, async (req, res) => {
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
      return sendDrilldown(res, {
        integrationIds: [price.integrationId],
        reportingCurrency: req.user.reportingCurrency || "USD",
        start,
        end,
        priceId: price.id,
      });
    } catch (error) {
      console.error("[API] Error fetching plan metrics drilldown:", error);
      res.status(500).json({ error: "Failed to fetch metrics drilldown" });
    }
  });
}

module.exports = {
  registerMetricsDrilldownRoutes,
};
