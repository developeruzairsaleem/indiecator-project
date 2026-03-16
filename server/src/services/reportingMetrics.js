"use strict";

const prisma = require("../lib/prisma");
const { normalizeCurrency } = require("./currency");
const {
  loadFxRateIndex,
  convertMinorUnitsWithIndex,
  getUtcStartOfDay,
  ECB_SOURCE,
} = require("./fxRates");

const STATE_MONEY_FIELDS = ["mrr"];
const PERIOD_MONEY_FIELDS = [
  "grossRevenue",
  "netRevenue",
  "fees",
  "refunds",
  "newMrr",
  "expansionMrr",
  "contractionMrr",
  "churnedMrr",
  "reactivationMrr",
  "newMrrNet",
  "expansionMrrNet",
  "contractionMrrNet",
  "churnedMrrNet",
  "reactivationMrrNet",
];
const STATE_COUNT_FIELDS = [
  "activeCustomers",
  "activeSubscriptions",
  "payingCustomers",
  "trialingCustomers",
  "atRiskCustomers",
  "payingSubscriptions",
  "trialingSubscriptions",
  "atRiskSubscriptions",
];
const PERIOD_COUNT_FIELDS = [
  "newCustomers",
  "newSubscriptions",
  "churnedCustomers",
  "churnedSubscriptions",
  "expansionSubscriptions",
  "contractionSubscriptions",
  "reactivationSubscriptions",
];

function buildEmptyMetricsMetadata(reportingCurrency) {
  return {
    reportingCurrency: normalizeCurrency(reportingCurrency),
    sourceCurrencies: [],
    missingConversionCurrencies: [],
    conversionSource: ECB_SOURCE,
    conversionDatePolicy: "prior_business_day",
  };
}

function buildEmptyMetricsResponse(reportingCurrency = "USD") {
  return {
    summary: {
      mrr: 0,
      arr: 0,
      activeCustomers: 0,
      activeSubscriptions: 0,
      payingCustomers: 0,
      trialingCustomers: 0,
      atRiskCustomers: 0,
      payingSubscriptions: 0,
      trialingSubscriptions: 0,
      atRiskSubscriptions: 0,
      churnRate: 0,
      mrrChurnRate: 0,
      arpu: 0,
      netRevenue: 0,
      grossRevenue: 0,
      fees: 0,
      refunds: 0,
    },
    movement: {
      newMrr: 0,
      expansionMrr: 0,
      contractionMrr: 0,
      churnedMrr: 0,
      reactivationMrr: 0,
      fxAdjustmentMrr: 0,
      netMrr: 0,
    },
    history: [],
    meta: buildEmptyMetricsMetadata(reportingCurrency),
  };
}

function formatDateKey(date) {
  return getUtcStartOfDay(date).toISOString().split("T")[0];
}

function buildDateKeys(start, end, snapshots) {
  if (!start || !end) {
    return [...new Set(snapshots.map((snapshot) => formatDateKey(snapshot.date)))].sort();
  }

  const dateKeys = [];
  const cursor = getUtcStartOfDay(start);
  const endDate = getUtcStartOfDay(end);
  while (cursor <= endDate) {
    dateKeys.push(formatDateKey(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dateKeys;
}

function collectSnapshotCurrencies(rows = []) {
  return [...new Set(rows.map((row) => normalizeCurrency(row.currency, "USD")))];
}

function convertFieldAmount(amount, sourceCurrency, reportingCurrency, date, fxIndex, missingSet) {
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
}

async function loadFxContextForSnapshots(rows, reportingCurrency, dbClient = prisma) {
  const sourceCurrencies = collectSnapshotCurrencies(rows);
  if (!rows.length) {
    return {
      fxIndex: new Map(),
      sourceCurrencies,
      missingConversionCurrencies: [],
    };
  }

  const dates = rows.map((row) => new Date(row.date).getTime());
  const minDate = new Date(Math.min(...dates));
  const maxDate = new Date(Math.max(...dates));
  const { index, unsupportedCurrencies } = await loadFxRateIndex(
    [...sourceCurrencies, reportingCurrency],
    minDate,
    maxDate,
    dbClient
  );

  return {
    fxIndex: index,
    sourceCurrencies,
    missingConversionCurrencies: unsupportedCurrencies,
  };
}

function buildIntegrationSeries(rows) {
  const byIntegration = new Map();
  for (const row of rows) {
    if (!byIntegration.has(row.integrationId)) {
      byIntegration.set(row.integrationId, new Map());
    }
    const byDate = byIntegration.get(row.integrationId);
    const dateKey = formatDateKey(row.date);
    if (!byDate.has(dateKey)) {
      byDate.set(dateKey, []);
    }
    byDate.get(dateKey).push(row);
  }
  return byIntegration;
}

function buildEmptyGroupedSnapshot(dateKey) {
  return {
    date: dateKey,
    mrr: 0,
    arr: 0,
    activeCustomers: 0,
    activeSubscriptions: 0,
    payingCustomers: 0,
    trialingCustomers: 0,
    atRiskCustomers: 0,
    payingSubscriptions: 0,
    trialingSubscriptions: 0,
    atRiskSubscriptions: 0,
    grossRevenue: 0,
    netRevenue: 0,
    fees: 0,
    refunds: 0,
    newMrr: 0,
    expansionMrr: 0,
    contractionMrr: 0,
    churnedMrr: 0,
    reactivationMrr: 0,
    newSubscriptions: 0,
    newCustomers: 0,
    churnedCustomers: 0,
    churnedSubscriptions: 0,
    expansionSubscriptions: 0,
    contractionSubscriptions: 0,
    reactivationSubscriptions: 0,
    fxAdjustmentMrr: 0,
    churnRate: 0,
    mrrChurnRate: 0,
    arpu: 0,
    __startingMrrBase: 0,
  };
}

async function buildReportingHistoryFromSnapshots(
  rows,
  reportingCurrency,
  options = {},
  dbClient = prisma
) {
  const { start = null, end = null } = options;
  const { fxIndex, sourceCurrencies, missingConversionCurrencies } =
    await loadFxContextForSnapshots(rows, reportingCurrency, dbClient);
  const missingSet = new Set(missingConversionCurrencies);

  const dateKeys = buildDateKeys(start, end, rows);
  const byIntegration = buildIntegrationSeries(rows);
  const latestStateByIntegration = new Map();
  const latestCountByIntegration = new Map();
  const previousReportedByIntegration = new Map();

  const history = [];

  for (const dateKey of dateKeys) {
    const dayDate = new Date(`${dateKey}T00:00:00.000Z`);
    const day = buildEmptyGroupedSnapshot(dateKey);

    for (const [integrationId, rowsByDate] of byIntegration.entries()) {
      const actualRows = rowsByDate.get(dateKey) || [];
      const latestStateByCurrency =
        latestStateByIntegration.get(integrationId) || new Map();

      let integrationStartingMrr = previousReportedByIntegration.get(integrationId);
      if (integrationStartingMrr == null) {
        integrationStartingMrr = 0;
        for (const row of latestStateByCurrency.values()) {
          integrationStartingMrr += convertFieldAmount(
            row.mrr || 0,
            row.currency,
            reportingCurrency,
            dayDate,
            fxIndex,
            missingSet
          );
        }
      }
      day.__startingMrrBase += integrationStartingMrr;

      if (actualRows.length > 0) {
        for (const row of actualRows) {
          latestStateByCurrency.set(normalizeCurrency(row.currency, "USD"), row);
        }
        latestCountByIntegration.set(integrationId, actualRows[0]);
      }

      latestStateByIntegration.set(integrationId, latestStateByCurrency);

      let integrationEndingMrr = 0;
      for (const row of latestStateByCurrency.values()) {
        integrationEndingMrr += convertFieldAmount(
          row.mrr || 0,
          row.currency,
          reportingCurrency,
          dayDate,
          fxIndex,
          missingSet
        );
      }
      day.mrr += integrationEndingMrr;
      previousReportedByIntegration.set(integrationId, integrationEndingMrr);

      const latestCountRow = latestCountByIntegration.get(integrationId);
      if (latestCountRow) {
        for (const field of STATE_COUNT_FIELDS) {
          day[field] += Number(latestCountRow[field] || 0);
        }
      }

      if (actualRows.length > 0) {
        for (const row of actualRows) {
          for (const field of PERIOD_MONEY_FIELDS) {
            day[field] += convertFieldAmount(
              row[field] || 0,
              row.currency,
              reportingCurrency,
              dayDate,
              fxIndex,
              missingSet
            );
          }
        }

        for (const field of PERIOD_COUNT_FIELDS) {
          day[field] += Number(actualRows[0][field] || 0);
        }
      }
    }

    day.arr = day.mrr * 12;
    const movementNet =
      day.newMrr +
      day.expansionMrr +
      day.reactivationMrr -
      day.contractionMrr -
      day.churnedMrr;
    day.fxAdjustmentMrr = day.mrr - (day.__startingMrrBase + movementNet);
    day.mrrChurnRate =
      day.__startingMrrBase > 0
        ? (day.churnedMrr / day.__startingMrrBase) * 100
        : 0;
    day.churnRate = day.mrrChurnRate;
    day.arpu =
      day.activeCustomers > 0 ? Math.round(day.mrr / day.activeCustomers) : 0;
    delete day.__startingMrrBase;

    history.push(day);
  }

  return {
    history,
    sourceCurrencies,
    missingConversionCurrencies: [...missingSet],
  };
}

async function summarizeLatestSnapshots(
  rows,
  reportingCurrency,
  dbClient = prisma
) {
  const { fxIndex, sourceCurrencies, missingConversionCurrencies } =
    await loadFxContextForSnapshots(rows, reportingCurrency, dbClient);
  const missingSet = new Set(missingConversionCurrencies);

  const rowsByIntegration = new Map();
  for (const row of rows) {
    if (!rowsByIntegration.has(row.integrationId)) {
      rowsByIntegration.set(row.integrationId, []);
    }
    rowsByIntegration.get(row.integrationId).push(row);
  }

  const summary = {
    mrr: 0,
    arr: 0,
    activeCustomers: 0,
    activeSubscriptions: 0,
    payingCustomers: 0,
    trialingCustomers: 0,
    atRiskCustomers: 0,
    payingSubscriptions: 0,
    trialingSubscriptions: 0,
    atRiskSubscriptions: 0,
  };

  for (const integrationRows of rowsByIntegration.values()) {
    if (!integrationRows.length) continue;
    const latestDate = integrationRows[0].date;
    for (const row of integrationRows) {
      summary.mrr += convertFieldAmount(
        row.mrr || 0,
        row.currency,
        reportingCurrency,
        latestDate,
        fxIndex,
        missingSet
      );
    }

    const countRow = integrationRows[0];
    for (const field of STATE_COUNT_FIELDS) {
      summary[field] += Number(countRow[field] || 0);
    }
  }

  summary.arr = summary.mrr * 12;

  return {
    summary,
    sourceCurrencies,
    missingConversionCurrencies: [...missingSet],
  };
}

async function convertChurnDataToReporting(
  churnData,
  reportingCurrency,
  periodStart,
  periodEnd,
  dbClient = prisma
) {
  const startingMrrByCurrency = churnData?.startingMrrByCurrency || {};
  const lossEvents = Array.isArray(churnData?.lossEvents) ? churnData.lossEvents : [];
  const currencies = [
    ...Object.keys(startingMrrByCurrency),
    ...lossEvents.map((event) => normalizeCurrency(event.currency, "USD")),
    normalizeCurrency(reportingCurrency),
  ];

  const { index, unsupportedCurrencies } = await loadFxRateIndex(
    currencies,
    periodStart,
    periodEnd,
    dbClient
  );
  const missingSet = new Set(unsupportedCurrencies);

  let startingMrr = 0;
  for (const [currency, amount] of Object.entries(startingMrrByCurrency)) {
    startingMrr += convertFieldAmount(
      amount,
      currency,
      reportingCurrency,
      periodStart,
      index,
      missingSet
    );
  }

  let lostMrr = 0;
  for (const event of lossEvents) {
    lostMrr += convertFieldAmount(
      event.amount,
      event.currency,
      reportingCurrency,
      event.date,
      index,
      missingSet
    );
  }

  const rate = startingMrr > 0 ? (lostMrr / startingMrr) * 100 : 0;

  return {
    churnRate: rate,
    mrrChurnRate: rate,
    startingMrr,
    lostMrr,
    sourceCurrencies: [...new Set(currencies.map((value) => normalizeCurrency(value, "USD")))],
    missingConversionCurrencies: [...missingSet],
  };
}

async function getLatestSnapshotRowsForIntegrations(
  integrationIds,
  dbClient = prisma
) {
  if (!integrationIds?.length) {
    return [];
  }

  const latestByIntegration = await dbClient.dailySnapshot.groupBy({
    by: ["integrationId"],
    where: { integrationId: { in: integrationIds } },
    _max: { date: true },
  });

  const filters = latestByIntegration
    .filter((row) => row._max?.date)
    .map((row) => ({
      integrationId: row.integrationId,
      date: row._max.date,
    }));

  if (!filters.length) {
    return [];
  }

  return dbClient.dailySnapshot.findMany({
    where: {
      OR: filters,
    },
    orderBy: [{ integrationId: "asc" }, { currency: "asc" }],
  });
}

module.exports = {
  buildEmptyMetricsMetadata,
  buildEmptyMetricsResponse,
  buildReportingHistoryFromSnapshots,
  summarizeLatestSnapshots,
  convertChurnDataToReporting,
  getLatestSnapshotRowsForIntegrations,
};
