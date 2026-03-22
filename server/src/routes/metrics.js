/**
 * Metrics Routes
 *
 * Metrics route shell. Scope-specific handlers and shared helpers live in
 * dedicated modules under ./metrics to keep this file small and navigable.
 */

const express = require("express");
const router = express.Router();
const prisma = require("../lib/prisma");
const { createAuthMiddleware } = require("../lib/requestAuth");
const { registerPortfolioMetricsRoute } = require("./metrics/portfolio");
const { registerProjectMetricsRoute } = require("./metrics/project");
const { registerIntegrationMetricsRoute } = require("./metrics/integration");
const { registerPlanMetricsRoute } = require("./metrics/plan");
const { registerMetricsDrilldownRoutes } = require("./metrics/drilldown");
const { registerPlanSelectorRoutes } = require("./metrics/selector");
const { registerCashflowRoutes } = require("./metrics/cashflow");
const { registerArpuRoutes } = require("./metrics/arpu");
const { registerLtvRoutes } = require("./metrics/ltv");
const { registerCustomerRoutes } = require("./metrics/customers");
const { registerCustomerPopulationDrilldownRoutes } = require("./metrics/population");
const {
  buildEmptyMetricsMetadata,
  buildReportingHistoryFromSnapshots,
  buildReportingHistoryFromPlanSnapshots,
  summarizeLatestSnapshots,
  summarizeLatestPlanSnapshots,
  getLatestSnapshotRowsForIntegrations,
  getSeedSnapshotRowsForIntegrations,
  getLatestPlanSnapshotRowsForPrices,
  getSeedPlanSnapshotRowsForPrices,
} = require("../services/reportingMetrics");
const {
  getMovementDrilldown,
  getFxDrilldown,
} = require("../services/metricsDrilldown");
const { getCashflowDrilldown } = require("../services/cashflowDrilldown");
const { getCustomerPopulationDrilldown } = require("../services/customerPopulationDrilldown");
const {
  getUserIntegrationIds,
  emptyMetricsResponse,
  resolveDateRangeFromQuery,
  resolvePreviousDateRangeFromQuery,
  aggregateSnapshotMovements,
  sumPeriodRevenue,
  calculatePeriodChurnRates,
  calculateSummaryChurnRatesForRange,
  buildSubscriptionIntervalMap,
  buildMonthlyCashflow,
} = require("./metrics/shared");

const authMiddleware = createAuthMiddleware("Metrics");

registerMetricsDrilldownRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
  resolveDateRangeFromQuery,
  buildEmptyMetricsMetadata,
  getMovementDrilldown,
  getFxDrilldown,
});

registerPortfolioMetricsRoute(router, {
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
});

registerProjectMetricsRoute(router, {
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
});

registerIntegrationMetricsRoute(router, {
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
});

registerPlanMetricsRoute(router, {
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
});

registerPlanSelectorRoutes(router, {
  authMiddleware,
  prisma,
  getLatestPlanSnapshotRowsForPrices,
});

registerCashflowRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
  resolveDateRangeFromQuery,
  buildEmptyMetricsMetadata,
  buildMonthlyCashflow,
  buildSubscriptionIntervalMap,
  buildReportingHistoryFromPlanSnapshots,
  getCashflowDrilldown,
});

registerArpuRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
  resolveDateRangeFromQuery,
  resolvePreviousDateRangeFromQuery,
  buildEmptyMetricsMetadata,
});

registerLtvRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
  resolveDateRangeFromQuery,
});

registerCustomerRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
});

registerCustomerPopulationDrilldownRoutes(router, {
  authMiddleware,
  prisma,
  getUserIntegrationIds,
  resolveDateRangeFromQuery,
  getCustomerPopulationDrilldown,
});

module.exports = router;
