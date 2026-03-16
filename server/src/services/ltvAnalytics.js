"use strict";

const prisma = require("../lib/prisma");
const { getPlanCustomerIds } = require("./customerAnalytics");
const { normalizeCurrency } = require("./currency");
const {
  buildEmptyMetricsMetadata,
} = require("./reportingMetrics");
const { loadFxRateIndex, convertMinorUnitsWithIndex } = require("./fxRates");

const DAY_MS = 24 * 60 * 60 * 1000;
const TERMINAL_NON_PAYING_STATUSES = new Set([
  "canceled",
  "unpaid",
  "incomplete",
  "incomplete_expired",
  "paused",
]);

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

function toBucketKey(date, bucket = "month") {
  const d = new Date(date);

  if (bucket === "day") {
    return d.toISOString().split("T")[0];
  }

  if (bucket === "week") {
    const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = copy.getUTCDay();
    const diff = day === 0 ? -6 : 1 - day;
    copy.setUTCDate(copy.getUTCDate() + diff);
    return copy.toISOString().split("T")[0];
  }

  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function percentile(values, p) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];

  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)];
}

function safeDelta(current, previous) {
  if (!previous) {
    return current === 0 ? 0 : 100;
  }
  return ((current - previous) / previous) * 100;
}

function buildMeta(reportingCurrency, sourceCurrencies = [], missingConversionCurrencies = []) {
  const meta = buildEmptyMetricsMetadata(reportingCurrency);
  meta.sourceCurrencies = [...new Set(sourceCurrencies.map((value) => normalizeCurrency(value, "USD")))];
  meta.missingConversionCurrencies = [
    ...new Set(missingConversionCurrencies.map((value) => normalizeCurrency(value, "USD"))),
  ];
  return meta;
}

function buildEmptyResponse(page = 1, limit = 20, reportingCurrency = "USD") {
  return {
    summary: {
      averageLtv: 0,
      medianLtv: 0,
      p90Ltv: 0,
      totalLtv: 0,
      customersWithRevenue: 0,
      top10SharePct: 0,
    },
    comparison: {
      previousPeriodAverageLtv: 0,
      averageLtvDeltaPct: 0,
      previousPeriodTotalLtv: 0,
      totalLtvDeltaPct: 0,
    },
    trend: [],
    distribution: [],
    topCustomers: {
      items: [],
      page,
      limit,
      total: 0,
    },
    meta: buildMeta(reportingCurrency),
  };
}

function buildDistribution(records) {
  const bands = [
    { band: "<=0", min: null, max: 0, customers: 0, totalLtv: 0 },
    { band: "1-100", min: 1, max: 10000, customers: 0, totalLtv: 0 },
    { band: "100-500", min: 10001, max: 50000, customers: 0, totalLtv: 0 },
    { band: "500-1k", min: 50001, max: 100000, customers: 0, totalLtv: 0 },
    { band: "1k-5k", min: 100001, max: 500000, customers: 0, totalLtv: 0 },
    { band: "5k+", min: 500001, max: null, customers: 0, totalLtv: 0 },
  ];

  for (const record of records) {
    const ltv = Number(record.ltv || 0);
    const bucket = bands.find((band) => {
      if (band.max === null) return ltv >= band.min;
      if (band.min === null) return ltv <= band.max;
      return ltv >= band.min && ltv <= band.max;
    });

    if (!bucket) continue;

    bucket.customers += 1;
    bucket.totalLtv += ltv;
  }

  return bands;
}

function summarizeRecords(records) {
  const positive = records.filter((r) => r.ltv > 0);
  const ltvValues = positive.map((r) => r.ltv);

  const totalLtv = records.reduce((sum, r) => sum + Number(r.ltv || 0), 0);
  const positiveTotal = positive.reduce((sum, r) => sum + Number(r.ltv || 0), 0);

  const top10 = [...positive]
    .sort((a, b) => b.ltv - a.ltv)
    .slice(0, 10)
    .reduce((sum, r) => sum + Number(r.ltv || 0), 0);

  return {
    averageLtv:
      ltvValues.length > 0
        ? Math.round(ltvValues.reduce((sum, value) => sum + value, 0) / ltvValues.length)
        : 0,
    medianLtv: percentile(ltvValues, 50),
    p90Ltv: percentile(ltvValues, 90),
    totalLtv,
    customersWithRevenue: positive.length,
    top10SharePct: positiveTotal > 0 ? (top10 / positiveTotal) * 100 : 0,
  };
}

function mergeCurrencyMeta(target, sourceCurrencies = [], missingConversionCurrencies = []) {
  for (const currency of sourceCurrencies) {
    target.sourceCurrencies.add(normalizeCurrency(currency, "USD"));
  }
  for (const currency of missingConversionCurrencies) {
    target.missingConversionCurrencies.add(normalizeCurrency(currency, "USD"));
  }
}

async function resolveScopedCustomers({
  integrationIds,
  planId,
  membership,
  dbClient,
}) {
  let scopedCustomerIds = null;

  if (planId) {
    const integrationId = integrationIds[0];
    scopedCustomerIds = await getPlanCustomerIds(
      integrationId,
      planId,
      membership,
      dbClient
    );

    if (!scopedCustomerIds || scopedCustomerIds.length === 0) {
      return [];
    }
  }

  const where = {
    integrationId: { in: integrationIds },
    subscriptions: { some: {} },
  };

  if (scopedCustomerIds && scopedCustomerIds.length > 0) {
    where.id = { in: scopedCustomerIds };
  }

  return dbClient.customer.findMany({
    where,
    select: {
      id: true,
      platformId: true,
      name: true,
      email: true,
      firstChargeAt: true,
      lastChargeAt: true,
      integrationId: true,
    },
  });
}

async function loadChargeRows({
  customerIds,
  integrationIds,
  cutoff,
  planId = null,
  dbClient,
}) {
  if (!customerIds?.length) {
    return [];
  }

  const where = {
    integrationId: { in: integrationIds },
    customerId: { in: customerIds },
    chargeDate: { lte: cutoff },
    OR: [{ isRefund: true }, { isRefund: false, status: "succeeded" }],
  };

  if (planId) {
    where.priceId = planId;
  }

  return dbClient.charge.findMany({
    where,
    select: {
      customerId: true,
      chargeDate: true,
      grossAmount: true,
      currency: true,
      settlementGrossAmount: true,
      settlementCurrency: true,
      isRefund: true,
      status: true,
    },
    orderBy: [{ chargeDate: "asc" }, { createdAt: "asc" }],
  });
}

async function buildChargeLtvMaps({
  rows,
  reportingCurrency,
  currentCutoff,
  previousCutoff,
  dbClient,
}) {
  const sourceCurrencies = [
    ...new Set(
      rows
        .map((row) => row.settlementCurrency || row.currency)
        .filter(Boolean)
        .map((currency) => normalizeCurrency(currency, "USD"))
    ),
  ];

  if (!rows.length) {
    return {
      current: new Map(),
      previous: new Map(),
      sourceCurrencies,
      missingConversionCurrencies: [],
    };
  }

  const minDate = rows.reduce((earliest, row) => {
    if (!earliest) return row.chargeDate;
    return row.chargeDate < earliest ? row.chargeDate : earliest;
  }, null);
  const { index: fxIndex, unsupportedCurrencies } = await loadFxRateIndex(
    [...sourceCurrencies, reportingCurrency],
    startOfUtcDay(minDate || currentCutoff),
    startOfUtcDay(currentCutoff),
    dbClient
  );
  const missingSet = new Set(unsupportedCurrencies);

  const current = new Map();
  const previous = new Map();

  for (const row of rows) {
    const nativeCurrency = normalizeCurrency(
      row.settlementCurrency || row.currency,
      "USD"
    );
    const nativeAmount =
      row.settlementGrossAmount != null ? row.settlementGrossAmount : row.grossAmount;

    const converted = convertMinorUnitsWithIndex(
      nativeAmount,
      nativeCurrency,
      reportingCurrency,
      row.chargeDate,
      fxIndex
    );

    if (converted.missing) {
      missingSet.add(nativeCurrency);
      continue;
    }

    const signedAmount = row.isRefund
      ? -Math.abs(Number(converted.amount || 0))
      : Number(converted.amount || 0);
    const currentTotal = Number(current.get(row.customerId) || 0);
    current.set(row.customerId, currentTotal + signedAmount);

    if (row.chargeDate <= previousCutoff) {
      const previousTotal = Number(previous.get(row.customerId) || 0);
      previous.set(row.customerId, previousTotal + signedAmount);
    }
  }

  return {
    current,
    previous,
    sourceCurrencies,
    missingConversionCurrencies: [...missingSet],
  };
}

async function buildCustomerStateMap({
  customers,
  integrationIds,
  reportingCurrency,
  asOf,
  dbClient,
}) {
  const customerIds = customers.map((customer) => customer.id);
  if (!customerIds.length) {
    return {
      flagsByCustomer: new Map(),
      sourceCurrencies: [],
      missingConversionCurrencies: [],
    };
  }

  const subscriptions = await dbClient.subscription.findMany({
    where: {
      customerId: { in: customerIds },
      integrationId: { in: integrationIds },
    },
    select: {
      id: true,
      customerId: true,
      status: true,
      currency: true,
    },
  });

  const subscriptionIds = subscriptions.map((subscription) => subscription.id);
  const [movements, statuses] = await Promise.all([
    dbClient.mrrMovement.findMany({
      where: {
        integrationId: { in: integrationIds },
        subscriptionId: { in: subscriptionIds },
        date: { lte: asOf },
      },
      select: {
        subscriptionId: true,
        date: true,
        newMrr: true,
        currency: true,
      },
      orderBy: [{ subscriptionId: "asc" }, { date: "asc" }, { createdAt: "asc" }],
    }),
    dbClient.subscriptionStatusHistory.findMany({
      where: {
        integrationId: { in: integrationIds },
        subscriptionId: { in: subscriptionIds },
        effectiveAt: { lte: asOf },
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
      subscriptions
        .map((subscription) => subscription.currency)
        .concat(movements.map((movement) => movement.currency))
        .filter(Boolean)
        .map((currency) => normalizeCurrency(currency, "USD"))
    ),
  ];

  const { index: fxIndex, unsupportedCurrencies } = await loadFxRateIndex(
    [...sourceCurrencies, reportingCurrency],
    startOfUtcDay(asOf),
    startOfUtcDay(asOf),
    dbClient
  );
  const missingSet = new Set(unsupportedCurrencies);

  const latestMovementBySubscription = new Map();
  for (const movement of movements) {
    latestMovementBySubscription.set(movement.subscriptionId, movement);
  }

  const latestStatusBySubscription = new Map();
  for (const row of statuses) {
    latestStatusBySubscription.set(row.subscriptionId, row.status);
  }

  const stateByCustomer = new Map();
  for (const customer of customers) {
    stateByCustomer.set(customer.id, {
      mrr: 0,
      hasPaying: false,
      hasTrialing: false,
      hasAtRisk: false,
    });
  }

  for (const subscription of subscriptions) {
    const latestMovement = latestMovementBySubscription.get(subscription.id);
    const latestStatus =
      latestStatusBySubscription.get(subscription.id) || subscription.status;
    const rawMrr = latestMovement ? Math.max(0, Number(latestMovement.newMrr || 0)) : 0;
    const mrrCurrency = normalizeCurrency(
      latestMovement?.currency || subscription.currency || reportingCurrency,
      "USD"
    );
    const customerState = stateByCustomer.get(subscription.customerId);
    if (!customerState) continue;

    if (latestStatus === "past_due") {
      customerState.hasAtRisk = true;
    }

    const isPayingStatus = !TERMINAL_NON_PAYING_STATUSES.has(latestStatus);

    if (rawMrr > 0 && isPayingStatus) {
      const converted = convertMinorUnitsWithIndex(
        rawMrr,
        mrrCurrency,
        reportingCurrency,
        asOf,
        fxIndex
      );
      if (converted.missing) {
        missingSet.add(mrrCurrency);
      } else {
        customerState.mrr += Number(converted.amount || 0);
      }
      customerState.hasPaying = true;
      continue;
    }

    if (latestStatus === "trialing") {
      customerState.hasTrialing = true;
    }
  }

  const flagsByCustomer = new Map();
  for (const customer of customers) {
    const state = stateByCustomer.get(customer.id) || {
      mrr: 0,
      hasPaying: false,
      hasTrialing: false,
      hasAtRisk: false,
    };

    let status = "churned";
    if (state.hasPaying && state.hasAtRisk) {
      status = "at_risk";
    } else if (state.hasPaying) {
      status = "paying";
    } else if (state.hasTrialing) {
      status = "trialing";
    }

    flagsByCustomer.set(customer.id, {
      status,
      isPaying: state.hasPaying,
      isTrialing: !state.hasPaying && state.hasTrialing,
      mrr: state.mrr,
    });
  }

  return {
    flagsByCustomer,
    sourceCurrencies,
    missingConversionCurrencies: [...missingSet],
  };
}

async function getLtvAnalytics(options = {}, dbClient = prisma) {
  const {
    integrationIds,
    start,
    end,
    bucket = "month",
    page = 1,
    limit = 20,
    planId = null,
    membership = "current",
    reportingCurrency = "USD",
  } = options;

  const startDate = toDate(start);
  const endDate = toDate(end);
  const normalizedReportingCurrency = normalizeCurrency(reportingCurrency, "USD");

  if (!integrationIds || integrationIds.length === 0 || !startDate || !endDate) {
    return buildEmptyResponse(Number(page), Number(limit), normalizedReportingCurrency);
  }

  const pageNumber = Math.max(1, Number(page) || 1);
  const limitNumber = Math.max(1, Math.min(200, Number(limit) || 20));

  const prevEnd = new Date(startOfUtcDay(startDate).getTime() - DAY_MS);

  const customers = await resolveScopedCustomers({
    integrationIds,
    planId,
    membership,
    dbClient,
  });

  if (customers.length === 0) {
    return buildEmptyResponse(pageNumber, limitNumber, normalizedReportingCurrency);
  }

  const customerIds = customers.map((c) => c.id);

  const [primaryRows, totalRows, stateResult] = await Promise.all([
    loadChargeRows({
      customerIds,
      integrationIds,
      cutoff: endOfUtcDay(endDate),
      planId,
      dbClient,
    }),
    planId
      ? loadChargeRows({
          customerIds,
          integrationIds,
          cutoff: endOfUtcDay(endDate),
          planId: null,
          dbClient,
        })
      : Promise.resolve([]),
    buildCustomerStateMap({
      customers,
      integrationIds,
      reportingCurrency: normalizedReportingCurrency,
      asOf: endOfUtcDay(endDate),
      dbClient,
    }),
  ]);

  const [primaryLtvMaps, totalLtvMaps] = await Promise.all([
    buildChargeLtvMaps({
      rows: primaryRows,
      reportingCurrency: normalizedReportingCurrency,
      currentCutoff: endOfUtcDay(endDate),
      previousCutoff: endOfUtcDay(prevEnd),
      dbClient,
    }),
    planId
      ? buildChargeLtvMaps({
          rows: totalRows,
          reportingCurrency: normalizedReportingCurrency,
          currentCutoff: endOfUtcDay(endDate),
          previousCutoff: endOfUtcDay(prevEnd),
          dbClient,
        })
      : Promise.resolve({
          current: null,
          previous: null,
          sourceCurrencies: [],
          missingConversionCurrencies: [],
        }),
  ]);

  const metaAccumulator = {
    sourceCurrencies: new Set([normalizedReportingCurrency]),
    missingConversionCurrencies: new Set(),
  };
  mergeCurrencyMeta(
    metaAccumulator,
    primaryLtvMaps.sourceCurrencies,
    primaryLtvMaps.missingConversionCurrencies
  );
  mergeCurrencyMeta(
    metaAccumulator,
    totalLtvMaps.sourceCurrencies,
    totalLtvMaps.missingConversionCurrencies
  );
  mergeCurrencyMeta(
    metaAccumulator,
    stateResult.sourceCurrencies,
    stateResult.missingConversionCurrencies
  );

  const records = customers.map((customer) => {
    const flags = stateResult.flagsByCustomer.get(customer.id) || {
      status: "churned",
      isPaying: false,
      isTrialing: false,
      mrr: 0,
    };

    const ltv = Number(primaryLtvMaps.current.get(customer.id) || 0);
    const previousLtv = Number(primaryLtvMaps.previous.get(customer.id) || 0);
    const totalLtv = planId
      ? Number(totalLtvMaps.current?.get(customer.id) || 0)
      : undefined;

    return {
      id: customer.id,
      platformId: customer.platformId,
      name: customer.name,
      email: customer.email,
      firstChargeAt: customer.firstChargeAt,
      lastChargeAt: customer.lastChargeAt,
      ltv,
      previousLtv,
      totalLtv,
      mrr: Number(flags.mrr || 0),
      status: flags.status,
      isPaying: !!flags.isPaying,
      isTrialing: !!flags.isTrialing,
    };
  });

  const summary = summarizeRecords(records);
  const previousSummary = summarizeRecords(
    records.map((record) => ({ ...record, ltv: record.previousLtv }))
  );

  const comparison = {
    previousPeriodAverageLtv: previousSummary.averageLtv,
    averageLtvDeltaPct: safeDelta(summary.averageLtv, previousSummary.averageLtv),
    previousPeriodTotalLtv: previousSummary.totalLtv,
    totalLtvDeltaPct: safeDelta(summary.totalLtv, previousSummary.totalLtv),
  };

  const trendMap = new Map();
  for (const record of records) {
    if (!record.firstChargeAt) continue;
    const firstCharge = toDate(record.firstChargeAt);
    if (!firstCharge) continue;
    if (firstCharge < startDate || firstCharge > endDate) continue;

    const key = toBucketKey(firstCharge, bucket);
    if (!trendMap.has(key)) {
      trendMap.set(key, []);
    }
    trendMap.get(key).push(record.ltv);
  }

  const trend = Array.from(trendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, values]) => {
      const total = values.reduce((sum, value) => sum + value, 0);
      const sorted = [...values].sort((a, b) => a - b);
      return {
        bucket: key,
        newCustomers: values.length,
        cohortAverageLtv: values.length > 0 ? Math.round(total / values.length) : 0,
        cohortMedianLtv: percentile(sorted, 50),
        cohortTotalLtv: total,
      };
    });

  const distribution = buildDistribution(records);

  const topSorted = [...records].sort((a, b) => {
    if (b.ltv !== a.ltv) return b.ltv - a.ltv;
    return (b.totalLtv || 0) - (a.totalLtv || 0);
  });

  const totalTop = topSorted.length;
  const offset = (pageNumber - 1) * limitNumber;
  const paged = topSorted.slice(offset, offset + limitNumber);

  return {
    summary,
    comparison,
    trend,
    distribution,
    topCustomers: {
      items: paged.map((record) => ({
        id: record.id,
        platformId: record.platformId,
        name: record.name,
        email: record.email,
        ltv: record.ltv,
        ...(planId ? { totalLtv: record.totalLtv || 0 } : {}),
        mrr: record.mrr,
        status: record.status,
        isPaying: record.isPaying,
        isTrialing: record.isTrialing,
        firstChargeAt: record.firstChargeAt,
        lastChargeAt: record.lastChargeAt,
      })),
      page: pageNumber,
      limit: limitNumber,
      total: totalTop,
    },
    meta: buildMeta(
      normalizedReportingCurrency,
      [...metaAccumulator.sourceCurrencies],
      [...metaAccumulator.missingConversionCurrencies]
    ),
  };
}

module.exports = {
  getLtvAnalytics,
};
