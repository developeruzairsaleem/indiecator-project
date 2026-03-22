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
  "billingSuspendedMrr",
  "billingResumedMrr",
  "newMrrNet",
  "expansionMrrNet",
  "contractionMrrNet",
  "churnedMrrNet",
  "reactivationMrrNet",
  "billingSuspendedMrrNet",
  "billingResumedMrrNet",
];
const PLAN_PERIOD_MONEY_FIELDS = [
  ...PERIOD_MONEY_FIELDS,
  "expansionToMrr",
  "expansionFromMrr",
  "contractionToMrr",
  "contractionFromMrr",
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
const PLAN_PERIOD_COUNT_FIELDS = [
  ...PERIOD_COUNT_FIELDS,
  "expansionToSubscriptions",
  "expansionFromSubscriptions",
  "contractionToSubscriptions",
  "contractionFromSubscriptions",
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
      billingSuspendedMrr: 0,
      billingResumedMrr: 0,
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

function buildSeriesByKey(rows, keyField = "integrationId") {
  const bySeries = new Map();
  for (const row of rows) {
    const seriesKey = row[keyField];
    if (!seriesKey) continue;
    if (!bySeries.has(seriesKey)) {
      bySeries.set(seriesKey, new Map());
    }
    const byDate = bySeries.get(seriesKey);
    const dateKey = formatDateKey(row.date);
    if (!byDate.has(dateKey)) {
      byDate.set(dateKey, []);
    }
      byDate.get(dateKey).push(row);
  }

  for (const rowsByDate of bySeries.values()) {
    for (const rowsForDate of rowsByDate.values()) {
      rowsForDate.sort(
        (left, right) =>
          new Date(left.date).getTime() - new Date(right.date).getTime() ||
          String(left.currency || "").localeCompare(String(right.currency || ""))
      );
    }
  }

  return bySeries;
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
    billingSuspendedMrr: 0,
    billingResumedMrr: 0,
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

function buildEmptyPlanGroupedSnapshot(dateKey) {
  return {
    ...buildEmptyGroupedSnapshot(dateKey),
    expansionToMrr: 0,
    expansionFromMrr: 0,
    contractionToMrr: 0,
    contractionFromMrr: 0,
    expansionToSubscriptions: 0,
    expansionFromSubscriptions: 0,
    contractionToSubscriptions: 0,
    contractionFromSubscriptions: 0,
  };
}

async function buildReportingHistoryFromRows(
  rows,
  reportingCurrency,
  options = {},
  dbClient = prisma
) {
  const {
    start = null,
    end = null,
    keyField = "integrationId",
    stateCountFields = STATE_COUNT_FIELDS,
    periodMoneyFields = PERIOD_MONEY_FIELDS,
    periodCountFields = PERIOD_COUNT_FIELDS,
    buildEmptySnapshot = buildEmptyGroupedSnapshot,
  } = options;
  const { fxIndex, sourceCurrencies, missingConversionCurrencies } =
    await loadFxContextForSnapshots(rows, reportingCurrency, dbClient);
  const missingSet = new Set(missingConversionCurrencies);

  const dateKeys = buildDateKeys(start, end, rows);
  const bySeries = buildSeriesByKey(rows, keyField);
  const latestStateBySeries = new Map();
  const latestCountBySeries = new Map();
  const previousReportedBySeries = new Map();

  if (start) {
    const normalizedStart = getUtcStartOfDay(start);

    for (const [seriesKey, rowsByDate] of bySeries.entries()) {
      const seedRows = [];

      for (const rowsForDate of rowsByDate.values()) {
        if (!rowsForDate.length) continue;
        const rowDate = getUtcStartOfDay(rowsForDate[0].date);
        if (rowDate < normalizedStart) {
          seedRows.push(...rowsForDate);
        }
      }

      if (!seedRows.length) {
        continue;
      }

      seedRows.sort(
        (left, right) =>
          new Date(left.date).getTime() - new Date(right.date).getTime() ||
          String(left.currency || "").localeCompare(String(right.currency || ""))
      );

      const latestSeedStateByCurrency = new Map();
      let latestCountRow = null;
      let latestCountRowTime = -Infinity;

      for (const row of seedRows) {
        latestSeedStateByCurrency.set(normalizeCurrency(row.currency, "USD"), row);
        const rowTime = new Date(row.date).getTime();
        if (rowTime >= latestCountRowTime) {
          latestCountRowTime = rowTime;
          latestCountRow = row;
        }
      }

      latestStateBySeries.set(seriesKey, latestSeedStateByCurrency);
      if (latestCountRow) {
        latestCountBySeries.set(seriesKey, latestCountRow);
      }
    }
  }

  const history = [];

  for (const dateKey of dateKeys) {
    const dayDate = new Date(`${dateKey}T00:00:00.000Z`);
    const day = buildEmptySnapshot(dateKey);

    for (const [seriesKey, rowsByDate] of bySeries.entries()) {
      const actualRows = rowsByDate.get(dateKey) || [];
      const latestStateByCurrency =
        latestStateBySeries.get(seriesKey) || new Map();

      let seriesStartingMrr = previousReportedBySeries.get(seriesKey);
      if (seriesStartingMrr == null) {
        seriesStartingMrr = 0;
        for (const row of latestStateByCurrency.values()) {
          seriesStartingMrr += convertFieldAmount(
            row.mrr || 0,
            row.currency,
            reportingCurrency,
            dayDate,
            fxIndex,
            missingSet
          );
        }
      }
      day.__startingMrrBase += seriesStartingMrr;

      if (actualRows.length > 0) {
        for (const row of actualRows) {
          latestStateByCurrency.set(normalizeCurrency(row.currency, "USD"), row);
        }
        latestCountBySeries.set(seriesKey, actualRows[0]);
      }

      latestStateBySeries.set(seriesKey, latestStateByCurrency);

      let seriesEndingMrr = 0;
      for (const row of latestStateByCurrency.values()) {
        seriesEndingMrr += convertFieldAmount(
          row.mrr || 0,
          row.currency,
          reportingCurrency,
          dayDate,
          fxIndex,
          missingSet
        );
      }
      day.mrr += seriesEndingMrr;
      previousReportedBySeries.set(seriesKey, seriesEndingMrr);

      const latestCountRow = latestCountBySeries.get(seriesKey);
      if (latestCountRow) {
        for (const field of stateCountFields) {
          day[field] += Number(latestCountRow[field] || 0);
        }
      }

      if (actualRows.length > 0) {
        for (const row of actualRows) {
          for (const field of periodMoneyFields) {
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

        for (const field of periodCountFields) {
          day[field] += Number(actualRows[0][field] || 0);
        }
      }
    }

    day.arr = day.mrr * 12;
    const movementNet =
      day.newMrr +
      day.expansionMrr +
      day.reactivationMrr -
      day.billingSuspendedMrr +
      day.billingResumedMrr -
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

async function buildReportingHistoryFromSnapshots(
  rows,
  reportingCurrency,
  options = {},
  dbClient = prisma
) {
  return buildReportingHistoryFromRows(rows, reportingCurrency, options, dbClient);
}

async function buildReportingHistoryFromPlanSnapshots(
  rows,
  reportingCurrency,
  options = {},
  dbClient = prisma
) {
  return buildReportingHistoryFromRows(
    rows,
    reportingCurrency,
    {
      ...options,
      periodMoneyFields: PLAN_PERIOD_MONEY_FIELDS,
      periodCountFields: PLAN_PERIOD_COUNT_FIELDS,
      buildEmptySnapshot: buildEmptyPlanGroupedSnapshot,
    },
    dbClient
  );
}

async function summarizeLatestRows(
  rows,
  reportingCurrency,
  options = {},
  dbClient = prisma
) {
  const {
    keyField = "integrationId",
    stateCountFields = STATE_COUNT_FIELDS,
  } = options;
  const { fxIndex, sourceCurrencies, missingConversionCurrencies } =
    await loadFxContextForSnapshots(rows, reportingCurrency, dbClient);
  const missingSet = new Set(missingConversionCurrencies);

  const rowsBySeries = new Map();
  for (const row of rows) {
    const seriesKey = row[keyField];
    if (!seriesKey) continue;
    if (!rowsBySeries.has(seriesKey)) {
      rowsBySeries.set(seriesKey, []);
    }
    rowsBySeries.get(seriesKey).push(row);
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

  for (const seriesRows of rowsBySeries.values()) {
    if (!seriesRows.length) continue;
    const latestDate = seriesRows[0].date;
    for (const row of seriesRows) {
      summary.mrr += convertFieldAmount(
        row.mrr || 0,
        row.currency,
        reportingCurrency,
        latestDate,
        fxIndex,
        missingSet
      );
    }

    const countRow = seriesRows[0];
    for (const field of stateCountFields) {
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

async function summarizeLatestSnapshots(
  rows,
  reportingCurrency,
  dbClient = prisma
) {
  return summarizeLatestRows(rows, reportingCurrency, {}, dbClient);
}

async function summarizeLatestPlanSnapshots(
  rows,
  reportingCurrency,
  dbClient = prisma
) {
  return summarizeLatestRows(rows, reportingCurrency, { keyField: "priceId" }, dbClient);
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

async function getSeedSnapshotRowsForIntegrations(
  integrationIds,
  start,
  dbClient = prisma
) {
  if (!integrationIds?.length || !start) {
    return [];
  }

  const seedByIntegrationCurrency = await dbClient.dailySnapshot.groupBy({
    by: ["integrationId", "currency"],
    where: {
      integrationId: { in: integrationIds },
      date: { lt: start },
    },
    _max: { date: true },
  });

  const filters = seedByIntegrationCurrency
    .filter((row) => row._max?.date)
    .map((row) => ({
      integrationId: row.integrationId,
      currency: row.currency,
      date: row._max.date,
    }));

  if (!filters.length) {
    return [];
  }

  return dbClient.dailySnapshot.findMany({
    where: {
      OR: filters,
    },
    orderBy: [{ integrationId: "asc" }, { date: "asc" }, { currency: "asc" }],
  });
}

async function getLatestPlanSnapshotRowsForPrices(priceIds, dbClient = prisma) {
  if (!priceIds?.length) {
    return [];
  }

  const latestByPrice = await dbClient.planDailySnapshot.groupBy({
    by: ["priceId"],
    where: { priceId: { in: priceIds } },
    _max: { date: true },
  });

  const filters = latestByPrice
    .filter((row) => row._max?.date)
    .map((row) => ({
      priceId: row.priceId,
      date: row._max.date,
    }));

  if (!filters.length) {
    return [];
  }

  return dbClient.planDailySnapshot.findMany({
    where: {
      OR: filters,
    },
    orderBy: [{ priceId: "asc" }, { currency: "asc" }],
  });
}

async function getSeedPlanSnapshotRowsForPrices(priceIds, start, dbClient = prisma) {
  if (!priceIds?.length || !start) {
    return [];
  }

  const seedByPriceCurrency = await dbClient.planDailySnapshot.groupBy({
    by: ["priceId", "currency"],
    where: {
      priceId: { in: priceIds },
      date: { lt: start },
    },
    _max: { date: true },
  });

  const filters = seedByPriceCurrency
    .filter((row) => row._max?.date)
    .map((row) => ({
      priceId: row.priceId,
      currency: row.currency,
      date: row._max.date,
    }));

  if (!filters.length) {
    return [];
  }

  return dbClient.planDailySnapshot.findMany({
    where: {
      OR: filters,
    },
    orderBy: [{ priceId: "asc" }, { date: "asc" }, { currency: "asc" }],
  });
}

module.exports = {
  buildEmptyMetricsMetadata,
  buildEmptyMetricsResponse,
  buildReportingHistoryFromSnapshots,
  buildReportingHistoryFromPlanSnapshots,
  summarizeLatestSnapshots,
  summarizeLatestPlanSnapshots,
  convertChurnDataToReporting,
  getLatestSnapshotRowsForIntegrations,
  getSeedSnapshotRowsForIntegrations,
  getLatestPlanSnapshotRowsForPrices,
  getSeedPlanSnapshotRowsForPrices,
};
