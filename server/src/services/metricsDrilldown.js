"use strict";

const prisma = require("../lib/prisma");
const { normalizeCurrency } = require("./currency");
const {
  loadFxRateIndex,
  convertMinorUnitsWithIndex,
  getUtcStartOfDay,
  ECB_SOURCE,
} = require("./fxRates");

function toDate(value) {
  if (!value) return null;
  return value instanceof Date ? value : new Date(value);
}

function formatDateKey(value) {
  return getUtcStartOfDay(value).toISOString().split("T")[0];
}

function buildDateRange(start, end) {
  const dates = [];
  const cursor = getUtcStartOfDay(start);
  const endDate = getUtcStartOfDay(end);

  while (cursor <= endDate) {
    dates.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
}

function getPriceLabel(price) {
  if (!price) return null;
  return price.product?.name || price.nickname || null;
}

function getActivePriceFromMovement(row) {
  if (!row) return null;
  if (Number(row.newMrr || 0) > 0) {
    return row.newPrice || row.previousPrice || null;
  }
  return row.previousPrice || row.newPrice || null;
}

function mapMovementPlan(price) {
  if (!price) return null;
  return {
    id: price.id,
    platformId: price.platformId,
    name: getPriceLabel(price),
    nickname: price.nickname || null,
    productName: price.product?.name || null,
  };
}

function buildMovementWhere({ integrationIds, priceId, start, end }) {
  const where = {
    integrationId: { in: integrationIds },
    date: {
      gte: start,
      lte: end,
    },
  };

  if (priceId) {
    where.OR = [
      { previousPriceId: priceId },
      { newPriceId: priceId },
    ];
  }

  return where;
}

async function getMovementDrilldown(
  { integrationIds, reportingCurrency, start, end, priceId = null },
  dbClient = prisma
) {
  if (!integrationIds?.length) {
    return [];
  }

  const rows = await dbClient.mrrMovement.findMany({
    where: buildMovementWhere({ integrationIds, priceId, start, end }),
    include: {
      subscription: {
        select: {
          id: true,
          platformId: true,
          customer: {
            select: {
              id: true,
              name: true,
              email: true,
              platformId: true,
            },
          },
        },
      },
      previousPrice: {
        select: {
          id: true,
          platformId: true,
          nickname: true,
          product: { select: { name: true } },
        },
      },
      newPrice: {
        select: {
          id: true,
          platformId: true,
          nickname: true,
          product: { select: { name: true } },
        },
      },
    },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });

  if (!rows.length) {
    return [];
  }

  const { index } = await loadFxRateIndex(
    [...new Set(rows.map((row) => row.currency).filter(Boolean)), reportingCurrency],
    start,
    end,
    dbClient
  );

  return rows.map((row) => {
    const converted = convertMinorUnitsWithIndex(
      Number(row.amount || 0),
      row.currency,
      reportingCurrency,
      row.date,
      index
    );
    const previousConverted = convertMinorUnitsWithIndex(
      Number(row.previousMrr || 0),
      row.currency,
      reportingCurrency,
      row.date,
      index
    );
    const newConverted = convertMinorUnitsWithIndex(
      Number(row.newMrr || 0),
      row.currency,
      reportingCurrency,
      row.date,
      index
    );

    return {
      id: row.id,
      type: row.type,
      reason: row.reason || null,
      churnReason: row.churnReason || null,
      date: row.date.toISOString(),
      currency: normalizeCurrency(row.currency, "USD"),
      nativeAmount: Number(row.amount || 0),
      reportingAmount: Number(converted.amount || 0),
      reportingRate: converted.rate,
      previousMrr: Number(row.previousMrr || 0),
      newMrr: Number(row.newMrr || 0),
      previousReportingMrr: Number(previousConverted.amount || 0),
      newReportingMrr: Number(newConverted.amount || 0),
      customer: row.subscription?.customer
        ? {
            id: row.subscription.customer.id,
            platformId: row.subscription.customer.platformId,
            name: row.subscription.customer.name || null,
            email: row.subscription.customer.email || null,
          }
        : null,
      subscription: row.subscription
        ? {
            id: row.subscription.id,
            platformId: row.subscription.platformId,
          }
        : null,
      fromPlan: mapMovementPlan(row.previousPrice),
      toPlan: mapMovementPlan(row.newPrice),
    };
  });
}

function buildStateFromMovement(row) {
  const activePrice = getActivePriceFromMovement(row);
  return {
    subscriptionId: row.subscriptionId,
    subscriptionPlatformId: row.subscription?.platformId || null,
    customerId: row.subscription?.customer?.id || null,
    customerName: row.subscription?.customer?.name || null,
    customerEmail: row.subscription?.customer?.email || null,
    currency: normalizeCurrency(row.currency, "USD"),
    mrr: Number(row.newMrr || 0),
    priceId: activePrice?.id || null,
    planName: getPriceLabel(activePrice),
  };
}

function getFilteredNativeMrr(state, priceId) {
  if (!state) return 0;
  if (priceId && state.priceId !== priceId) return 0;
  return Number(state.mrr || 0);
}

function getContributorTarget(currentState, previousState) {
  return currentState && currentState.mrr > 0 ? currentState : previousState;
}

function addByKey(map, key, buildInitial, apply) {
  if (!map.has(key)) {
    map.set(key, buildInitial());
  }
  apply(map.get(key));
}

async function getLatestMovementStates(
  { integrationIds, beforeDate = null, throughDate = null },
  dbClient = prisma
) {
  const where = {
    integrationId: { in: integrationIds },
  };

  if (beforeDate) {
    where.date = { lt: beforeDate };
  } else if (throughDate) {
    where.date = { lt: throughDate };
  }

  const rows = await dbClient.mrrMovement.findMany({
    where,
    include: {
      subscription: {
        select: {
          id: true,
          platformId: true,
          customer: {
            select: {
              id: true,
              platformId: true,
              name: true,
              email: true,
            },
          },
        },
      },
      previousPrice: {
        select: {
          id: true,
          platformId: true,
          nickname: true,
          product: { select: { name: true } },
        },
      },
      newPrice: {
        select: {
          id: true,
          platformId: true,
          nickname: true,
          product: { select: { name: true } },
        },
      },
    },
    orderBy: [
      { subscriptionId: "asc" },
      { date: "desc" },
      { createdAt: "desc" },
    ],
  });

  const latestBySubscription = new Map();
  for (const row of rows) {
    if (!latestBySubscription.has(row.subscriptionId)) {
      latestBySubscription.set(row.subscriptionId, row);
    }
  }

  return [...latestBySubscription.values()];
}

async function getMrrContributors(
  { integrationIds, reportingCurrency, asOfDate, beforeDate = null, throughDate = null, priceId = null },
  dbClient = prisma
) {
  if (!integrationIds?.length || !asOfDate) {
    return [];
  }

  const latestRows = await getLatestMovementStates(
    { integrationIds, beforeDate, throughDate },
    dbClient
  );

  if (!latestRows.length) {
    return [];
  }

  const sourceCurrencies = [
    ...new Set(latestRows.map((row) => normalizeCurrency(row.currency, "USD"))),
  ];
  const { index } = await loadFxRateIndex(
    [...sourceCurrencies, reportingCurrency],
    asOfDate,
    asOfDate,
    dbClient
  );

  return latestRows
    .map((row) => {
      const state = buildStateFromMovement(row);
      if (state.mrr <= 0) return null;
      if (priceId && state.priceId !== priceId) return null;

      const converted = convertMinorUnitsWithIndex(
        state.mrr,
        state.currency,
        reportingCurrency,
        asOfDate,
        index
      );

      return {
        subscriptionId: state.subscriptionId,
        subscriptionPlatformId: state.subscriptionPlatformId,
        customer: row.subscription?.customer
          ? {
              id: row.subscription.customer.id,
              platformId: row.subscription.customer.platformId,
              name: row.subscription.customer.name || null,
              email: row.subscription.customer.email || null,
            }
          : null,
        plan: mapMovementPlan(getActivePriceFromMovement(row)),
        currency: state.currency,
        nativeMrr: state.mrr,
        reportingAmount: Number(converted.amount || 0),
        reportingRate: converted.rate || null,
      };
    })
    .filter(Boolean)
    .sort((left, right) => right.reportingAmount - left.reportingAmount);
}

async function getFxDrilldown(
  { integrationIds, reportingCurrency, start, end, priceId = null },
  dbClient = prisma
) {
  if (!integrationIds?.length) {
    return {
      totalAdjustmentMrr: 0,
      byCurrency: [],
      byDay: [],
      topContributors: [],
      sourceCurrencies: [],
      conversionSource: ECB_SOURCE,
      conversionDatePolicy: "prior_business_day",
    };
  }

  const rows = await dbClient.mrrMovement.findMany({
    where: {
      integrationId: { in: integrationIds },
      date: { lte: end },
    },
    include: {
      subscription: {
        select: {
          id: true,
          customer: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
      previousPrice: {
        select: {
          id: true,
          nickname: true,
          product: { select: { name: true } },
        },
      },
      newPrice: {
        select: {
          id: true,
          nickname: true,
          product: { select: { name: true } },
        },
      },
    },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });

  const sourceCurrencies = [
    ...new Set(
      rows
        .map((row) => normalizeCurrency(row.currency, null))
        .filter((currency) => currency && currency !== normalizeCurrency(reportingCurrency, "USD"))
    ),
  ];

  if (!rows.length || !sourceCurrencies.length) {
    return {
      totalAdjustmentMrr: 0,
      byCurrency: [],
      byDay: [],
      topContributors: [],
      sourceCurrencies,
      conversionSource: ECB_SOURCE,
      conversionDatePolicy: "prior_business_day",
    };
  }

  const fxStart = new Date(getUtcStartOfDay(start));
  fxStart.setUTCDate(fxStart.getUTCDate() - 1);
  const { index } = await loadFxRateIndex(
    [...sourceCurrencies, reportingCurrency],
    fxStart,
    end,
    dbClient
  );

  const rowsByDate = new Map();
  for (const row of rows) {
    const dateKey = formatDateKey(row.date);
    if (!rowsByDate.has(dateKey)) {
      rowsByDate.set(dateKey, []);
    }
    rowsByDate.get(dateKey).push(row);
  }

  const stateBySubscription = new Map();
  const byCurrency = new Map();
  const byDay = new Map();
  const contributorMap = new Map();
  let totalAdjustmentMrr = 0;

  const dateRange = buildDateRange(start, end);
  const startKey = formatDateKey(start);

  for (const row of rows) {
    if (formatDateKey(row.date) >= startKey) {
      break;
    }
    stateBySubscription.set(row.subscriptionId, buildStateFromMovement(row));
  }

  for (const date of dateRange) {
    const dateKey = formatDateKey(date);
    const previousDate = new Date(date);
    previousDate.setUTCDate(previousDate.getUTCDate() - 1);

    const currentState = new Map(stateBySubscription);
    const dayRows = rowsByDate.get(dateKey) || [];
    for (const row of dayRows) {
      currentState.set(row.subscriptionId, buildStateFromMovement(row));
    }

    const subscriptionIds = new Set([
      ...stateBySubscription.keys(),
      ...currentState.keys(),
    ]);

    for (const subscriptionId of subscriptionIds) {
      const previousState = stateBySubscription.get(subscriptionId) || null;
      const nextState = currentState.get(subscriptionId) || null;
      const target = getContributorTarget(nextState, previousState);
      if (!target) continue;

      const previousNativeMrr = getFilteredNativeMrr(previousState, priceId);
      const currentNativeMrr = getFilteredNativeMrr(nextState, priceId);
      const sourceCurrency = normalizeCurrency(
        target.currency || previousState?.currency || nextState?.currency,
        "USD"
      );

      if (sourceCurrency === normalizeCurrency(reportingCurrency, "USD")) {
        continue;
      }
      if (!previousNativeMrr && !currentNativeMrr) {
        continue;
      }

      const previousReportingAmount = previousNativeMrr
        ? Number(
            convertMinorUnitsWithIndex(
              previousNativeMrr,
              sourceCurrency,
              reportingCurrency,
              previousDate,
              index
            ).amount || 0
          )
        : 0;
      const revaluedPreviousAmount = previousNativeMrr
        ? Number(
            convertMinorUnitsWithIndex(
              previousNativeMrr,
              sourceCurrency,
              reportingCurrency,
              date,
              index
            ).amount || 0
          )
        : 0;
      const currentReportingAmount = currentNativeMrr
        ? Number(
            convertMinorUnitsWithIndex(
              currentNativeMrr,
              sourceCurrency,
              reportingCurrency,
              date,
              index
            ).amount || 0
          )
        : 0;

      const fxAmount = revaluedPreviousAmount - previousReportingAmount;
      if (!fxAmount) {
        continue;
      }

      totalAdjustmentMrr += fxAmount;

      addByKey(
        byCurrency,
        sourceCurrency,
        () => ({ currency: sourceCurrency, reportingAmount: 0 }),
        (bucket) => {
          bucket.reportingAmount += fxAmount;
        }
      );

      addByKey(
        byDay,
        `${dateKey}:${sourceCurrency}`,
        () => ({
          date: dateKey,
          currency: sourceCurrency,
          reportingAmount: 0,
          previousReportingAmount: 0,
          revaluedPreviousAmount: 0,
          currentReportingAmount: 0,
          carriedNativeMrr: 0,
        }),
        (bucket) => {
          bucket.reportingAmount += fxAmount;
          bucket.previousReportingAmount += previousReportingAmount;
          bucket.revaluedPreviousAmount += revaluedPreviousAmount;
          bucket.currentReportingAmount += currentReportingAmount;
          bucket.carriedNativeMrr += previousNativeMrr;
        }
      );

      addByKey(
        contributorMap,
        subscriptionId,
        () => ({
          subscriptionId,
          customerId: target.customerId,
          customerName: target.customerName,
          customerEmail: target.customerEmail,
          currency: sourceCurrency,
          planId: target.priceId || null,
          planName: target.planName || null,
          nativeMrr: 0,
          reportingAmount: 0,
          days: 0,
          firstDate: dateKey,
          lastDate: dateKey,
        }),
        (bucket) => {
          bucket.reportingAmount += fxAmount;
          bucket.nativeMrr = currentNativeMrr || previousNativeMrr || bucket.nativeMrr;
          bucket.days += 1;
          bucket.firstDate = bucket.firstDate < dateKey ? bucket.firstDate : dateKey;
          bucket.lastDate = bucket.lastDate > dateKey ? bucket.lastDate : dateKey;
          bucket.customerId = target.customerId;
          bucket.customerName = target.customerName;
          bucket.customerEmail = target.customerEmail;
          bucket.planId = target.priceId || bucket.planId;
          bucket.planName = target.planName || bucket.planName;
        }
      );
    }

    stateBySubscription.clear();
    for (const [subscriptionId, value] of currentState.entries()) {
      stateBySubscription.set(subscriptionId, value);
    }
  }

  return {
    totalAdjustmentMrr,
    byCurrency: [...byCurrency.values()].sort(
      (left, right) => Math.abs(right.reportingAmount) - Math.abs(left.reportingAmount)
    ),
    byDay: [...byDay.values()].sort((left, right) =>
      left.date === right.date
        ? left.currency.localeCompare(right.currency)
        : left.date.localeCompare(right.date)
    ),
    topContributors: [...contributorMap.values()]
      .sort((left, right) => Math.abs(right.reportingAmount) - Math.abs(left.reportingAmount))
      .slice(0, 50),
    sourceCurrencies,
    conversionSource: ECB_SOURCE,
    conversionDatePolicy: "prior_business_day",
    seededFromDate: startKey,
  };
}

module.exports = {
  getMovementDrilldown,
  getFxDrilldown,
  getMrrContributors,
};
