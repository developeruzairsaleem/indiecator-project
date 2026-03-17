"use strict";

function registerPlanMetricsRoute(router, deps) {
  const {
    authMiddleware,
    prisma,
    resolveDateRangeFromQuery,
    buildReportingHistoryFromPlanSnapshots,
    summarizeLatestPlanSnapshots,
    getLatestPlanSnapshotRowsForPrices,
    getSeedPlanSnapshotRowsForPrices,
    aggregateSnapshotMovements,
    calculatePeriodChurnRates,
    sumPeriodRevenue,
    buildEmptyMetricsMetadata,
    emptyMetricsResponse,
  } = deps;

  router.get("/plan/:priceId", authMiddleware, async (req, res) => {
    const { priceId } = req.params;

    try {
      const reportingCurrency = req.user.reportingCurrency || "USD";
      const price = await prisma.price.findUnique({
        where: { id: priceId },
        include: {
          product: { select: { name: true } },
          integration: {
            include: {
              project: { select: { userId: true, id: true } },
            },
          },
        },
      });

      if (!price || price.integration.project.userId !== req.user.id) {
        return res.status(404).json({ error: "Plan not found" });
      }

      const { start, end } = await resolveDateRangeFromQuery(req.query, [price.integrationId]);

      const [seedPlanSnapshotRows, planSnapshotRows, latestPlanSnapshotRows] = await Promise.all([
        getSeedPlanSnapshotRowsForPrices([priceId], start, prisma),
        prisma.planDailySnapshot.findMany({
          where: {
            priceId,
            date: { gte: start, lte: end },
          },
          orderBy: [{ date: "asc" }, { currency: "asc" }],
        }),
        getLatestPlanSnapshotRowsForPrices([priceId], prisma),
      ]);

      const [historyResult, latestResult] = await Promise.all([
        buildReportingHistoryFromPlanSnapshots(
          [...seedPlanSnapshotRows, ...planSnapshotRows],
          reportingCurrency,
          { start, end },
          prisma
        ),
        summarizeLatestPlanSnapshots(
          latestPlanSnapshotRows.filter((row) => row.priceId === priceId),
          reportingCurrency,
          prisma
        ),
      ]);

      const summary = {
        ...emptyMetricsResponse(reportingCurrency).summary,
        ...latestResult.summary,
      };
      const movement = aggregateSnapshotMovements(historyResult.history);
      const { churnRate, mrrChurnRate } = calculatePeriodChurnRates(historyResult.history);
      summary.churnRate = churnRate;
      summary.mrrChurnRate = mrrChurnRate;
      Object.assign(summary, sumPeriodRevenue(historyResult.history));
      summary.arpu =
        summary.activeCustomers > 0 ? Math.round(summary.mrr / summary.activeCustomers) : 0;

      const meta = buildEmptyMetricsMetadata(reportingCurrency);
      meta.sourceCurrencies = [
        ...new Set([
          ...historyResult.sourceCurrencies,
          ...latestResult.sourceCurrencies,
        ]),
      ];
      meta.missingConversionCurrencies = [
        ...new Set([
          ...historyResult.missingConversionCurrencies,
          ...latestResult.missingConversionCurrencies,
        ]),
      ];

      res.json({
        plan: {
          id: price.id,
          name: price.nickname || price.product?.name || "Unknown Plan",
          productName: price.product?.name || null,
          amount: price.amount,
          currency: price.currency,
          interval: price.interval,
        },
        summary,
        movement,
        history: historyResult.history,
        meta,
      });
    } catch (error) {
      console.error("[API] Error fetching plan metrics:", error);
      res.status(500).json({ error: "Failed to fetch plan metrics" });
    }
  });
}

module.exports = {
  registerPlanMetricsRoute,
};
