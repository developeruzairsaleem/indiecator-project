"use strict";

function registerIntegrationMetricsRoute(router, deps) {
  const {
    authMiddleware,
    prisma,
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

  router.get("/integration/:integrationId", authMiddleware, async (req, res) => {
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

      const [latestSnapshots, seedSnapshots, historySnapshots] = await Promise.all([
        getLatestSnapshotRowsForIntegrations([integrationId], prisma),
        getSeedSnapshotRowsForIntegrations([integrationId], start, prisma),
        prisma.dailySnapshot.findMany({
          where: { integrationId, date: { gte: start, lte: end } },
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
        [integrationId],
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

      res.json({
        summary,
        movement,
        history: historyResult.history,
        meta,
      });
    } catch (error) {
      console.error("[API] Error fetching integration metrics:", error);
      res.status(500).json({ error: "Failed to fetch integration metrics" });
    }
  });
}

module.exports = {
  registerIntegrationMetricsRoute,
};
