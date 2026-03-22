"use strict";

const prisma = require("../../lib/prisma");
const { subDays } = require("date-fns");
const { calculateChurnedMrrRateForRange } = require("../../services/grossChurn");
const {
  buildEmptyMetricsResponse: createEmptyMetricsResponse,
  convertChurnDataToReporting,
  buildEmptyMetricsMetadata,
} = require("../../services/reportingMetrics");
const {
  loadFxRateIndex,
  convertMinorUnitsWithIndex,
} = require("../../services/fxRates");
const { normalizeCurrency } = require("../../services/currency");

function parsePeriodDays(period) {
  return period === "7d" ? 7 : period === "90d" ? 90 : period === "1y" ? 365 : 30;
}

function getSingleQueryValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function parseUtcDateOnly(value) {
  const normalized = getSingleQueryValue(value);
  if (!normalized || typeof normalized !== "string") {
    return null;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return null;
  }

  const parsed = new Date(`${normalized}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function getEarliestSnapshotDate(integrationIds = null) {
  const where = Array.isArray(integrationIds)
    ? integrationIds.length > 0
      ? { integrationId: { in: integrationIds } }
      : { integrationId: { in: [] } }
    : {};

  const result = await prisma.dailySnapshot.aggregate({
    where,
    _min: { date: true },
  });

  return result?._min?.date || null;
}

async function getDateRange(period, integrationIds = null) {
  const end = new Date();
  end.setUTCHours(23, 59, 59, 999);

  if (period === "all") {
    const earliestSnapshotDate = await getEarliestSnapshotDate(integrationIds);
    const start = earliestSnapshotDate ? new Date(earliestSnapshotDate) : new Date(end);
    start.setUTCHours(0, 0, 0, 0);
    return { start, end };
  }

  const days = parsePeriodDays(period);
  const start = subDays(end, days);
  start.setUTCHours(0, 0, 0, 0);
  return { start, end };
}

async function resolveDateRangeFromQuery(query, integrationIds = null) {
  const startDate = parseUtcDateOnly(query.startDate);
  const endDate = parseUtcDateOnly(query.endDate);

  if (startDate && endDate && startDate.getTime() <= endDate.getTime()) {
    const start = new Date(startDate);
    start.setUTCHours(0, 0, 0, 0);

    const end = new Date(endDate);
    end.setUTCHours(23, 59, 59, 999);

    return { start, end };
  }

  const period = getSingleQueryValue(query.period) || "30d";
  return getDateRange(period, integrationIds);
}

async function getPreviousDateRange(period, integrationIds = null) {
  const { start: currentStart, end: currentEnd } = await getDateRange(period, integrationIds);
  const spanDays = Math.max(
    1,
    Math.floor((currentEnd.getTime() - currentStart.getTime()) / 86400000) + 1
  );
  const end = new Date(currentStart.getTime() - 1);
  end.setUTCHours(23, 59, 59, 999);
  const start = subDays(end, spanDays - 1);
  start.setUTCHours(0, 0, 0, 0);
  return { start, end };
}

async function resolvePreviousDateRangeFromQuery(query, integrationIds = null) {
  const startDate = parseUtcDateOnly(query.startDate);
  const endDate = parseUtcDateOnly(query.endDate);

  if (startDate && endDate && startDate.getTime() <= endDate.getTime()) {
    const spanDays = Math.max(
      1,
      Math.floor((endDate.getTime() - startDate.getTime()) / 86400000) + 1
    );
    const end = new Date(startDate.getTime() - 1);
    end.setUTCHours(23, 59, 59, 999);
    const start = subDays(end, spanDays - 1);
    start.setUTCHours(0, 0, 0, 0);
    return { start, end };
  }

  const period = getSingleQueryValue(query.period) || "30d";
  return getPreviousDateRange(period, integrationIds);
}

function emptyMetricsResponse(reportingCurrency = "USD") {
  return createEmptyMetricsResponse(reportingCurrency);
}

async function getUserIntegrationIds(userId) {
  const projects = await prisma.project.findMany({
    where: { userId },
    include: {
      integrations: {
        where: { isActive: true },
        select: { id: true },
      },
    },
  });
  return projects.flatMap((project) => project.integrations.map((integration) => integration.id));
}

function aggregateSnapshotMovements(snapshots) {
  const movement = {
    newMrr: 0,
    expansionMrr: 0,
    contractionMrr: 0,
    churnedMrr: 0,
    reactivationMrr: 0,
    billingSuspendedMrr: 0,
    billingResumedMrr: 0,
    fxAdjustmentMrr: 0,
    netMrr: 0,
    expansionToMrr: 0,
    expansionFromMrr: 0,
    expansionToSubscriptions: 0,
    expansionFromSubscriptions: 0,
    contractionToMrr: 0,
    contractionFromMrr: 0,
    contractionToSubscriptions: 0,
    contractionFromSubscriptions: 0,
  };

  for (const snapshot of snapshots) {
    movement.newMrr += snapshot.newMrr || 0;
    movement.expansionMrr += snapshot.expansionMrr || 0;
    movement.contractionMrr += snapshot.contractionMrr || 0;
    movement.churnedMrr += snapshot.churnedMrr || 0;
    movement.reactivationMrr += snapshot.reactivationMrr || 0;
    movement.billingSuspendedMrr += snapshot.billingSuspendedMrr || 0;
    movement.billingResumedMrr += snapshot.billingResumedMrr || 0;
    movement.fxAdjustmentMrr += snapshot.fxAdjustmentMrr || 0;
    movement.expansionToMrr += snapshot.expansionToMrr || 0;
    movement.expansionFromMrr += snapshot.expansionFromMrr || 0;
    movement.expansionToSubscriptions += snapshot.expansionToSubscriptions || 0;
    movement.expansionFromSubscriptions += snapshot.expansionFromSubscriptions || 0;
    movement.contractionToMrr += snapshot.contractionToMrr || 0;
    movement.contractionFromMrr += snapshot.contractionFromMrr || 0;
    movement.contractionToSubscriptions += snapshot.contractionToSubscriptions || 0;
    movement.contractionFromSubscriptions += snapshot.contractionFromSubscriptions || 0;
  }

  movement.netMrr =
    movement.newMrr +
    movement.expansionMrr +
    movement.reactivationMrr -
    movement.billingSuspendedMrr +
    movement.billingResumedMrr -
    movement.contractionMrr -
    movement.churnedMrr +
    movement.fxAdjustmentMrr;

  return movement;
}

function sumPeriodRevenue(snapshots) {
  let grossRevenue = 0;
  let netRevenue = 0;
  let fees = 0;
  let refunds = 0;

  for (const snapshot of snapshots) {
    grossRevenue += snapshot.grossRevenue || 0;
    netRevenue += snapshot.netRevenue || 0;
    fees += snapshot.fees || 0;
    refunds += snapshot.refunds || 0;
  }

  return { grossRevenue, netRevenue, fees, refunds };
}

function calculatePreviousMrrBase(snapshot) {
  return Math.max(
    0,
    Number(snapshot.mrr || 0) -
      Number(snapshot.newMrr || 0) -
      Number(snapshot.expansionMrr || 0) -
      Number(snapshot.reactivationMrr || 0) +
      Number(snapshot.billingSuspendedMrr || 0) -
      Number(snapshot.billingResumedMrr || 0) +
      Number(snapshot.contractionMrr || 0) +
      Number(snapshot.churnedMrr || 0) -
      Number(snapshot.fxAdjustmentMrr || 0)
  );
}

function calculatePeriodChurnRates(snapshots) {
  if (!snapshots || snapshots.length === 0) {
    return { churnRate: 0, mrrChurnRate: 0 };
  }

  const bySeries = new Map();
  for (const snapshot of snapshots) {
    const seriesKey = snapshot.integrationId || "__single__";
    if (!bySeries.has(seriesKey)) {
      bySeries.set(seriesKey, []);
    }
    bySeries.get(seriesKey).push(snapshot);
  }

  let totalLostMrr = 0;
  let totalStartingMrr = 0;

  for (const series of bySeries.values()) {
    const sortedSeries = [...series].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    totalLostMrr += sortedSeries.reduce((sum, snapshot) => {
      const previousMrr = calculatePreviousMrrBase(snapshot);
      const rate = Number(snapshot.mrrChurnRate || snapshot.churnRate || 0);
      return sum + previousMrr * (rate / 100);
    }, 0);

    const startingMrrBase = sortedSeries.length
      ? calculatePreviousMrrBase(sortedSeries[0])
      : 0;

    totalStartingMrr += startingMrrBase || 0;
  }

  const derivedMrrChurnRate =
    totalStartingMrr > 0 ? (totalLostMrr / totalStartingMrr) * 100 : 0;

  return {
    churnRate: derivedMrrChurnRate,
    mrrChurnRate: derivedMrrChurnRate,
  };
}

async function calculateSummaryChurnRatesForRange(
  integrationIds,
  start,
  end,
  reportingCurrency
) {
  if (!integrationIds?.length) {
    return {
      churnRate: 0,
      mrrChurnRate: 0,
      sourceCurrencies: [],
      missingConversionCurrencies: [],
    };
  }

  const nativeChurn = await calculateChurnedMrrRateForRange(
    integrationIds,
    start,
    end,
    prisma
  );

  return convertChurnDataToReporting(
    nativeChurn,
    reportingCurrency,
    start,
    end,
    prisma
  );
}

async function buildSubscriptionIntervalMap(charges, integrationFilter) {
  const platformIds = charges
    .filter((charge) => !charge.priceId && charge.subscriptionPlatformId)
    .map((charge) => charge.subscriptionPlatformId);

  const map = new Map();
  if (platformIds.length > 0) {
    const subscriptions = await prisma.subscription.findMany({
      where: { platformId: { in: platformIds }, ...integrationFilter },
      include: { price: { select: { interval: true } } },
    });
    for (const subscription of subscriptions) {
      if (subscription.price?.interval) map.set(subscription.platformId, subscription.price.interval);
    }
  }
  return map;
}

async function buildMonthlyCashflow(charges, intervalMap, reportingCurrency) {
  const normalizedReportingCurrency = normalizeCurrency(reportingCurrency || "USD");
  const sourceCurrencies = [
    ...new Set(
      charges.map((charge) =>
        normalizeCurrency(charge.settlementCurrency || charge.currency, "USD")
      )
    ),
  ];
  const meta = buildEmptyMetricsMetadata(normalizedReportingCurrency);
  meta.sourceCurrencies = sourceCurrencies;

  if (charges.length === 0) {
    return { monthly: [], meta };
  }

  const dates = charges.map((charge) => new Date(charge.chargeDate).getTime());
  const { index, unsupportedCurrencies } = await loadFxRateIndex(
    [...sourceCurrencies, normalizedReportingCurrency],
    new Date(Math.min(...dates)),
    new Date(Math.max(...dates)),
    prisma
  );
  const missingSet = new Set(unsupportedCurrencies);

  const monthlyMap = new Map();
  for (const charge of charges) {
    const date = new Date(charge.chargeDate);
    const monthKey = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, {
        month: monthKey,
        yearlyGross: 0,
        monthlyGross: 0,
        onetimeGross: 0,
        fees: 0,
        refunds: 0,
        netCash: 0,
      });
    }
    const bucket = monthlyMap.get(monthKey);
    const sourceCurrency = normalizeCurrency(
      charge.settlementCurrency || charge.currency,
      "USD"
    );
    const grossAmountRaw =
      charge.settlementGrossAmount != null
        ? Number(charge.settlementGrossAmount)
        : Number(charge.grossAmount || 0);
    const feeAmountRaw =
      charge.settlementFee != null
        ? Number(charge.settlementFee)
        : Number(charge.fee || 0);

    const convertedGross = convertMinorUnitsWithIndex(
      grossAmountRaw,
      sourceCurrency,
      normalizedReportingCurrency,
      date,
      index
    );
    const convertedFee = convertMinorUnitsWithIndex(
      feeAmountRaw,
      sourceCurrency,
      normalizedReportingCurrency,
      date,
      index
    );

    if (convertedGross.missing || convertedFee.missing) {
      missingSet.add(sourceCurrency);
      continue;
    }

    if (charge.isRefund) {
      bucket.refunds += Math.abs(convertedGross.amount || 0);
    } else {
      let interval = charge.price?.interval || null;
      if (!interval && charge.subscriptionPlatformId) {
        interval = intervalMap.get(charge.subscriptionPlatformId) || null;
      }
      if (interval === "year") bucket.yearlyGross += convertedGross.amount || 0;
      else if (interval === "month") bucket.monthlyGross += convertedGross.amount || 0;
      else bucket.onetimeGross += convertedGross.amount || 0;
      bucket.fees += convertedFee.amount || 0;
    }
  }
  for (const bucket of monthlyMap.values()) {
    bucket.netCash = bucket.yearlyGross + bucket.monthlyGross + bucket.onetimeGross - bucket.fees - bucket.refunds;
  }
  meta.missingConversionCurrencies = [...missingSet];
  return {
    monthly: Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
    meta,
  };
}

module.exports = {
  getSingleQueryValue,
  parseUtcDateOnly,
  getDateRange,
  resolveDateRangeFromQuery,
  getPreviousDateRange,
  resolvePreviousDateRangeFromQuery,
  emptyMetricsResponse,
  getUserIntegrationIds,
  aggregateSnapshotMovements,
  sumPeriodRevenue,
  calculatePeriodChurnRates,
  calculateSummaryChurnRatesForRange,
  buildSubscriptionIntervalMap,
  buildMonthlyCashflow,
};
