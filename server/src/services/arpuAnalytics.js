"use strict";

const prisma = require("../lib/prisma");
const { normalizeCurrency } = require("./currency");
const {
  buildEmptyMetricsMetadata,
  buildReportingHistoryFromSnapshots,
} = require("./reportingMetrics");
const { loadFxRateIndex, convertMinorUnitsWithIndex } = require("./fxRates");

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

function findLatestBeforeOrOn(rows, date) {
  if (!rows || rows.length === 0) return null;

  let result = null;
  const target = date.getTime();

  for (const row of rows) {
    const ts = new Date(row.date || row.effectiveAt).getTime();
    if (ts <= target) {
      result = row;
    } else {
      break;
    }
  }

  return result;
}

function resolvePlanStatusForDay(subscription, statusRows, dayEnd) {
  const latestStatus = findLatestBeforeOrOn(statusRows, dayEnd);
  return latestStatus?.status || subscription.status;
}

function resolvePlanMovementForDay(movementRows, dayEnd) {
  return findLatestBeforeOrOn(movementRows, dayEnd);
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
  const dayKeys = enumerateDayKeys(start, end);

  const subscriptions = await dbClient.subscription.findMany({
    where: {
      integrationId,
      OR: [
        { priceId: planId },
        {
          mrrMovements: {
            some: {
              OR: [{ newPriceId: planId }, { previousPriceId: planId }],
            },
          },
        },
      ],
    },
    select: {
      id: true,
      customerId: true,
      status: true,
      priceId: true,
      currency: true,
    },
  });

  if (subscriptions.length === 0) {
    return {
      history: dayKeys.map((date) =>
        normalizeArpuPoint({
          date,
          mrr: 0,
          activeCustomers: 0,
          payingCustomers: 0,
          trialingCustomers: 0,
        })
      ),
      meta: buildMeta(reportingCurrency),
    };
  }

  const subscriptionIds = subscriptions.map((s) => s.id);

  const [movements, statuses] = await Promise.all([
    dbClient.mrrMovement.findMany({
      where: {
        integrationId,
        subscriptionId: { in: subscriptionIds },
        date: { lte: endOfUtcDay(end) },
      },
      select: {
        subscriptionId: true,
        date: true,
        newMrr: true,
        newPriceId: true,
        currency: true,
      },
      orderBy: [{ subscriptionId: "asc" }, { date: "asc" }, { createdAt: "asc" }],
    }),
    dbClient.subscriptionStatusHistory.findMany({
      where: {
        integrationId,
        subscriptionId: { in: subscriptionIds },
        effectiveAt: { lte: endOfUtcDay(end) },
      },
      select: {
        subscriptionId: true,
        status: true,
        effectiveAt: true,
      },
      orderBy: [{ subscriptionId: "asc" }, { effectiveAt: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const sourceCurrencies = [
    ...new Set(
      [
        reportingCurrency,
        ...subscriptions.map((row) => row.currency),
        ...movements.map((row) => row.currency),
      ]
        .filter(Boolean)
        .map((value) => normalizeCurrency(value, "USD"))
    ),
  ];
  const { index: fxIndex, unsupportedCurrencies } = await loadFxRateIndex(
    sourceCurrencies,
    startOfUtcDay(start),
    startOfUtcDay(end),
    dbClient
  );
  const missingSet = new Set(unsupportedCurrencies);

  const movementsBySubscription = new Map();
  for (const movement of movements) {
    if (!movementsBySubscription.has(movement.subscriptionId)) {
      movementsBySubscription.set(movement.subscriptionId, []);
    }
    movementsBySubscription.get(movement.subscriptionId).push(movement);
  }

  const statusesBySubscription = new Map();
  for (const row of statuses) {
    if (!statusesBySubscription.has(row.subscriptionId)) {
      statusesBySubscription.set(row.subscriptionId, []);
    }
    statusesBySubscription.get(row.subscriptionId).push(row);
  }

  const convertAmount = (amount, sourceCurrency, date) => {
    const converted = convertMinorUnitsWithIndex(
      amount,
      sourceCurrency,
      reportingCurrency,
      date,
      fxIndex
    );
    if (converted.missing) {
      missingSet.add(normalizeCurrency(sourceCurrency, "USD"));
      return 0;
    }
    return Number(converted.amount || 0);
  };

  const history = [];

  for (const date of dayKeys) {
    const dayEnd = endOfUtcDay(new Date(`${date}T00:00:00.000Z`));

    const payingCustomerIds = new Set();
    const trialingCustomerIds = new Set();

    let mrr = 0;

    for (const subscription of subscriptions) {
      const movementRows = movementsBySubscription.get(subscription.id) || [];
      const statusRows = statusesBySubscription.get(subscription.id) || [];

      const latestMovement = resolvePlanMovementForDay(movementRows, dayEnd);
      const latestStatus = resolvePlanStatusForDay(subscription, statusRows, dayEnd);

      const fallbackOnPlan = !latestMovement && subscription.priceId === planId;
      const onPlan =
        (latestMovement && latestMovement.newPriceId === planId) || fallbackOnPlan;

      if (!onPlan) {
        continue;
      }

      const ledgerMrr = latestMovement ? Math.max(0, Number(latestMovement.newMrr || 0)) : 0;
      const ledgerCurrency =
        latestMovement?.currency || subscription.currency || reportingCurrency;

      if (ledgerMrr > 0) {
        mrr += convertAmount(ledgerMrr, ledgerCurrency, dayEnd);
        payingCustomerIds.add(subscription.customerId);
        continue;
      }

      if (latestStatus === "trialing") {
        trialingCustomerIds.add(subscription.customerId);
      }
    }

    for (const customerId of payingCustomerIds) {
      trialingCustomerIds.delete(customerId);
    }

    history.push(
      normalizeArpuPoint({
        date,
        mrr,
        activeCustomers: payingCustomerIds.size + trialingCustomerIds.size,
        payingCustomers: payingCustomerIds.size,
        trialingCustomers: trialingCustomerIds.size,
      })
    );
  }

  return {
    history,
    meta: buildMeta(reportingCurrency, sourceCurrencies, [...missingSet]),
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
