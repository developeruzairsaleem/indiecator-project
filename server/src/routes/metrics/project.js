"use strict";

function registerProjectMetricsRoute(router, deps) {
  const {
    authMiddleware,
    prisma,
    emptyMetricsResponse,
    resolveDateRangeFromQuery,
    getLatestSnapshotRowsForIntegrations,
    getSeedSnapshotRowsForIntegrations,
    summarizeLatestSnapshots,
    buildReportingHistoryFromSnapshots,
    calculateSummaryChurnRatesForRange,
    sumPeriodRevenue,
    aggregateSnapshotMovements,
    buildEmptyMetricsMetadata,
  } = deps;

  router.get("/project/:projectId", authMiddleware, async (req, res) => {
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
        return res.json(emptyMetricsResponse(reportingCurrency));
      }

      const [latestSnapshots, seedSnapshots, historySnapshots] = await Promise.all([
        getLatestSnapshotRowsForIntegrations(integrationIds, prisma),
        getSeedSnapshotRowsForIntegrations(integrationIds, start, prisma),
        prisma.dailySnapshot.findMany({
          where: { integrationId: { in: integrationIds }, date: { gte: start, lte: end } },
          orderBy: [{ integrationId: "asc" }, { date: "asc" }, { currency: "asc" }],
        }),
      ]);

      const latestSummary = await summarizeLatestSnapshots(
        latestSnapshots,
        reportingCurrency,
        prisma
      );
      const historyResult = await buildReportingHistoryFromSnapshots(
        [...seedSnapshots, ...historySnapshots],
        reportingCurrency,
        { start, end },
        prisma
      );
      const churnSummary = await calculateSummaryChurnRatesForRange(
        integrationIds,
        start,
        end,
        reportingCurrency
      );

      const summary = {
        ...latestSummary.summary,
        churnRate: churnSummary.churnRate,
        mrrChurnRate: churnSummary.mrrChurnRate,
        arpu:
          latestSummary.summary.activeCustomers > 0
            ? Math.round(
                latestSummary.summary.mrr / latestSummary.summary.activeCustomers
              )
            : 0,
        netRevenue: 0,
        grossRevenue: 0,
        fees: 0,
        refunds: 0,
      };
      Object.assign(summary, sumPeriodRevenue(historyResult.history));

      const movement = aggregateSnapshotMovements(historyResult.history);
      const meta = buildEmptyMetricsMetadata(reportingCurrency);
      meta.sourceCurrencies = [
        ...new Set([
          ...latestSummary.sourceCurrencies,
          ...historyResult.sourceCurrencies,
          ...churnSummary.sourceCurrencies,
        ]),
      ];
      meta.missingConversionCurrencies = [
        ...new Set([
          ...latestSummary.missingConversionCurrencies,
          ...historyResult.missingConversionCurrencies,
          ...churnSummary.missingConversionCurrencies,
        ]),
      ];

      res.json({ summary, movement, history: historyResult.history, meta });
    } catch (error) {
      console.error("[API] Error fetching project metrics:", error);
      res.status(500).json({ error: "Failed to fetch project metrics" });
    }
  });
}

module.exports = {
  registerProjectMetricsRoute,
};
