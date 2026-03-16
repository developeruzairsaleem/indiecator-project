"use strict";

const prisma = require("../lib/prisma");
const { normalizeCurrency } = require("./currency");
const {
  buildEmptyMetricsMetadata,
  buildReportingHistoryFromSnapshots,
  buildReportingHistoryFromPlanSnapshots,
} = require("./reportingMetrics");

function toDate(value) {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function startOfUtcDay(date) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function endOfUtcDay(date) {
  const d = new Date(date);
  d.setUTCHours(23, 59, 59, 999);
  return d;
}

function toDayKey(date) {
  return new Date(date).toISOString().split("T")[0];
}

function enumerateDayKeys(start, end) {
  const days = [];
  const current = startOfUtcDay(start);
  const last = startOfUtcDay(end);

  while (current <= last) {
    days.push(toDayKey(current));
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return days;
}

function calculateArpu(mrr, activeCustomers) {
  if (!activeCustomers || activeCustomers <= 0) return 0;
  return Math.round(mrr / activeCustomers);
}

function calculateArppu(mrr, payingCustomers) {
  if (!payingCustomers || payingCustomers <= 0) return 0;
  return Math.round(mrr / payingCustomers);
}

function normalizeArpuPoint(point) {
  const mrr = Number(point.mrr || 0);
  const activeCustomers = Number(point.activeCustomers || 0);
  const payingCustomers = Number(point.payingCustomers || 0);
  const trialingCustomers = Number(point.trialingCustomers || 0);

  return {
    date: point.date,
    mrr,
    activeCustomers,
    payingCustomers,
    trialingCustomers,
    arpu: calculateArpu(mrr, activeCustomers),
    arppu: calculateArppu(mrr, payingCustomers),
  };
}

function buildMeta(reportingCurrency, sourceCurrencies = [], missingConversionCurrencies = []) {
  const meta = buildEmptyMetricsMetadata(reportingCurrency);
  meta.sourceCurrencies = [...new Set(sourceCurrencies.map((value) => normalizeCurrency(value, "USD")))];
  meta.missingConversionCurrencies = [
    ...new Set(missingConversionCurrencies.map((value) => normalizeCurrency(value, "USD"))),
  ];
  return meta;
}

async function buildNonPlanHistory({ integrationIds, start, end, reportingCurrency, dbClient }) {
  if (!integrationIds || integrationIds.length === 0) {
    return {
      history: [],
      meta: buildMeta(reportingCurrency),
    };
  }

  const snapshots = await dbClient.dailySnapshot.findMany({
    where: {
      integrationId: { in: integrationIds },
      date: { gte: startOfUtcDay(start), lte: endOfUtcDay(end) },
    },
    orderBy: [{ integrationId: "asc" }, { date: "asc" }, { currency: "asc" }],
  });

  const result = await buildReportingHistoryFromSnapshots(
    snapshots,
    reportingCurrency,
    { start: startOfUtcDay(start), end: startOfUtcDay(end) },
    dbClient
  );

  return {
    history: result.history.map((point) => normalizeArpuPoint(point)),
    meta: buildMeta(
      reportingCurrency,
      result.sourceCurrencies,
      result.missingConversionCurrencies
    ),
  };
}

async function buildPlanHistory({
  integrationId,
  planId,
  start,
  end,
  reportingCurrency,
  dbClient,
}) {
  const snapshots = await dbClient.planDailySnapshot.findMany({
    where: {
      integrationId,
      priceId: planId,
      date: { gte: startOfUtcDay(start), lte: endOfUtcDay(end) },
    },
    orderBy: [{ date: "asc" }, { currency: "asc" }],
  });

  const result = await buildReportingHistoryFromPlanSnapshots(
    snapshots,
    reportingCurrency,
    { start: startOfUtcDay(start), end: startOfUtcDay(end) },
    dbClient
  );

  return {
    history: result.history.map((point) => normalizeArpuPoint(point)),
    meta: buildMeta(
      reportingCurrency,
      result.sourceCurrencies,
      result.missingConversionCurrencies
    ),
  };
}

function buildSummaryFromHistory(history) {
  if (!history || history.length === 0) {
    return {
      mrr: 0,
      activeCustomers: 0,
      payingCustomers: 0,
      trialingCustomers: 0,
      arpu: 0,
      arppu: 0,
    };
  }

  const latest = history[history.length - 1];
  return {
    mrr: latest.mrr,
    activeCustomers: latest.activeCustomers,
    payingCustomers: latest.payingCustomers,
    trialingCustomers: latest.trialingCustomers,
    arpu: latest.arpu,
    arppu: latest.arppu,
  };
}

function safeDelta(current, previous) {
  if (!previous) {
    return current === 0 ? 0 : 100;
  }
  return ((current - previous) / previous) * 100;
}

function buildComparison(currentSummary, previousSummary) {
  return {
    previousPeriodArpu: Number(previousSummary.arpu || 0),
    previousPeriodArppu: Number(previousSummary.arppu || 0),
    arpuDeltaPct: safeDelta(
      Number(currentSummary.arpu || 0),
      Number(previousSummary.arpu || 0)
    ),
    arppuDeltaPct: safeDelta(
      Number(currentSummary.arppu || 0),
      Number(previousSummary.arppu || 0)
    ),
    previousPeriodMrr: Number(previousSummary.mrr || 0),
    mrrDeltaPct: safeDelta(
      Number(currentSummary.mrr || 0),
      Number(previousSummary.mrr || 0)
    ),
  };
}

async function getArpuAnalytics(options = {}, dbClient = prisma) {
  const {
    integrationIds,
    start,
    end,
    planId = null,
    integrationId = null,
    reportingCurrency = "USD",
  } = options;

  const startDate = toDate(start);
  const endDate = toDate(end);
  const normalizedReportingCurrency = normalizeCurrency(reportingCurrency, "USD");

  if (!startDate || !endDate) {
    throw new Error("Invalid date range for ARPU analytics");
  }

  let result;

  if (planId) {
    const resolvedIntegrationId =
      integrationId || (Array.isArray(integrationIds) ? integrationIds[0] : null);

    if (!resolvedIntegrationId) {
      throw new Error("Plan ARPU analytics requires an integration ID");
    }

    result = await buildPlanHistory({
      integrationId: resolvedIntegrationId,
      planId,
      start: startDate,
      end: endDate,
      reportingCurrency: normalizedReportingCurrency,
      dbClient,
    });
  } else {
    result = await buildNonPlanHistory({
      integrationIds: integrationIds || [],
      start: startDate,
      end: endDate,
      reportingCurrency: normalizedReportingCurrency,
      dbClient,
    });
  }

  return {
    summary: buildSummaryFromHistory(result.history),
    history: result.history,
    meta: result.meta,
  };
}

module.exports = {
  getArpuAnalytics,
  buildComparison,
};
