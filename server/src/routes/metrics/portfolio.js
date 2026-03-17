"use strict";

function registerPortfolioMetricsRoute(router, deps) {
  const {
    authMiddleware,
    prisma,
    getUserIntegrationIds,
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

  router.get("/portfolio", authMiddleware, async (req, res) => {
    try {
      const integrationIds = await getUserIntegrationIds(req.user.id);
      const reportingCurrency = req.user.reportingCurrency || "USD";

      if (integrationIds.length === 0) {
        return res.json(emptyMetricsResponse(reportingCurrency));
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, integrationIds);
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

      const summary = {
        ...latestSummary.summary,
        churnRate: 0,
        mrrChurnRate: 0,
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

      const churnSummary = await calculateSummaryChurnRatesForRange(
        integrationIds,
        start,
        end,
        reportingCurrency
      );
      summary.churnRate = churnSummary.churnRate;
      summary.mrrChurnRate = churnSummary.mrrChurnRate;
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
      console.error("[API] Error fetching portfolio metrics:", error);
      res.status(500).json({ error: "Failed to fetch portfolio metrics" });
    }
  });
}

module.exports = {
  registerPortfolioMetricsRoute,
};
