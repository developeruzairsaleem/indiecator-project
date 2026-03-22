"use strict";

const { Prisma } = require("@prisma/client");
const prisma = require("../lib/prisma");
const { buildEmptyMetricsMetadata } = require("./reportingMetrics");
const { normalizeCurrency } = require("./currency");
const {
  loadFxRateIndex,
  convertMinorUnitsWithIndex,
} = require("./fxRates");
const { loadSubscriptionBillabilityMap } = require("./subscription-billability");
const {
  getLatestStatusesAsOf,
  buildStatusStateMap,
} = require("./subscriptionStatusHistory");
const { resolveSubscriptionStatusFallback } = require("./metrics-state");
const { resolveCustomerStatusFlags } = require("./customer-analytics-core");

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getPriceLabel(price) {
  if (!price) return null;
  return price.product?.name || price.nickname || null;
}

function mapCustomer(customer) {
  if (!customer) return null;
  return {
    id: customer.id,
    platformId: customer.platformId || null,
    name: customer.name || null,
    email: customer.email || null,
    detailPath: customer.id ? `/dashboard/customers/${customer.id}` : null,
  };
}

function buildMovementWhere({ integrationIds, start, end, priceId, metric }) {
  const type = metric === "new_customers" ? "NEW" : "CHURN";
  const where = {
    integrationId: { in: integrationIds },
    type,
    date: {
      gte: start,
      lte: end,
    },
  };

  if (priceId) {
    if (metric === "new_customers") {
      where.newPriceId = priceId;
    } else {
      where.previousPriceId = priceId;
    }
  }

  return where;
}

function createMovementSummary() {
  return {
    count: 0,
    reportingAmount: 0,
    subscriptionCount: 0,
    movementCount: 0,
    payingCustomers: 0,
    trialingCustomers: 0,
    atRiskCustomers: 0,
  };
}

async function getMovementCustomerPopulation(
  { integrationIds, reportingCurrency, start, end, priceId = null, metric },
  dbClient = prisma
) {
  const meta = buildEmptyMetricsMetadata(reportingCurrency);

  if (!integrationIds?.length) {
    return {
      range: {
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
      meta,
      metric,
      summary: createMovementSummary(),
      customers: [],
    };
  }

  const rows = await dbClient.mrrMovement.findMany({
    where: buildMovementWhere({ integrationIds, start, end, priceId, metric }),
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
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });

  const sourceCurrencies = [...new Set(rows.map((row) => normalizeCurrency(row.currency, "USD")))];
  meta.sourceCurrencies = sourceCurrencies;

  if (!rows.length) {
    return {
      range: {
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
      meta,
      metric,
      summary: createMovementSummary(),
      customers: [],
    };
  }

  const { index } = await loadFxRateIndex(
    [...sourceCurrencies, reportingCurrency],
    start,
    end,
    dbClient
  );

  const customerMap = new Map();

  for (const row of rows) {
    const customer = row.subscription?.customer || null;
    if (!customer?.id) {
      continue;
    }

    const key = customer.id;
    const movementCurrency = normalizeCurrency(row.currency, "USD");
    const converted = convertMinorUnitsWithIndex(
      Math.abs(Number(row.amount || 0)),
      movementCurrency,
      reportingCurrency,
      row.date,
      index
    );
    const plan = metric === "new_customers" ? row.newPrice : row.previousPrice;

    if (!customerMap.has(key)) {
      customerMap.set(key, {
        customer: mapCustomer(customer),
        eventDate: row.date,
        reportingAmount: 0,
        subscriptionIds: new Set(),
        movementCount: 0,
        planNames: new Set(),
        churnReasons: new Set(),
        nativeTotals: new Map(),
      });
    }

    const entry = customerMap.get(key);
    if (metric === "new_customers") {
      if (row.date < entry.eventDate) entry.eventDate = row.date;
    } else if (row.date > entry.eventDate) {
      entry.eventDate = row.date;
    }

    entry.reportingAmount += Number(converted.amount || 0);
    entry.movementCount += 1;
    if (row.subscription?.id) entry.subscriptionIds.add(row.subscription.id);
    if (plan) entry.planNames.add(getPriceLabel(plan) || "Unknown plan");
    if (row.churnReason) entry.churnReasons.add(row.churnReason);
    entry.nativeTotals.set(
      movementCurrency,
      (entry.nativeTotals.get(movementCurrency) || 0) + Math.abs(Number(row.amount || 0))
    );
  }

  const customers = Array.from(customerMap.values())
    .map((entry) => ({
      ...entry.customer,
      eventDate: entry.eventDate.toISOString(),
      reportingAmount: Math.round(entry.reportingAmount),
      subscriptionCount: entry.subscriptionIds.size,
      movementCount: entry.movementCount,
      planName: Array.from(entry.planNames)[0] || null,
      planNames: Array.from(entry.planNames),
      churnReasons: Array.from(entry.churnReasons),
      nativeTotals: Array.from(entry.nativeTotals.entries()).map(([currency, amount]) => ({
        currency,
        amount,
      })),
    }))
    .sort((left, right) => {
      if (right.reportingAmount !== left.reportingAmount) {
        return right.reportingAmount - left.reportingAmount;
      }
      return (left.name || left.email || left.platformId || "").localeCompare(
        right.name || right.email || right.platformId || ""
      );
    });

  const summary = customers.reduce(
    (acc, customer) => {
      acc.count += 1;
      acc.reportingAmount += customer.reportingAmount;
      acc.subscriptionCount += customer.subscriptionCount;
      acc.movementCount += customer.movementCount;
      return acc;
    },
    createMovementSummary()
  );

  return {
    range: {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
    },
    meta,
    metric,
    summary,
    customers,
  };
}

async function loadPriceMap(priceIds, dbClient = prisma) {
  const scopedIds = [...new Set((priceIds || []).filter(Boolean))];
  if (!scopedIds.length) {
    return new Map();
  }

  const prices = await dbClient.price.findMany({
    where: { id: { in: scopedIds } },
    select: {
      id: true,
      platformId: true,
      nickname: true,
      product: { select: { name: true } },
    },
  });

  return new Map(prices.map((price) => [price.id, price]));
}

async function getHistoricalActiveCustomerPopulation(
  { integrationIds, reportingCurrency, start, end, priceId = null },
  dbClient = prisma
) {
  const meta = buildEmptyMetricsMetadata(reportingCurrency);
  const asOf = end;

  if (!integrationIds?.length) {
    return {
      range: {
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
      meta,
      metric: "active_customers",
      summary: createMovementSummary(),
      customers: [],
    };
  }

  const [mrrRows, statusRows, subscriptions] = await Promise.all([
    dbClient.$queryRaw`
      SELECT DISTINCT ON (m."subscriptionId")
        m."subscriptionId",
        m."newMrr",
        m.currency,
        m."newPriceId",
        s."customerId"
      FROM "MrrMovement" m
      INNER JOIN "Subscription" s ON m."subscriptionId" = s.id
      WHERE m."integrationId" IN (${Prisma.join(integrationIds)})
        AND m."date" <= ${asOf}
      ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
    `,
    getLatestStatusesAsOf(integrationIds, asOf, dbClient),
    dbClient.subscription.findMany({
      where: {
        integrationId: { in: integrationIds },
        OR: [
          { createdAt: { lte: asOf } },
          { startedAt: { lte: asOf } },
          { currentPeriodStart: { lte: asOf } },
          { trialStart: { lte: asOf } },
          { trialEnd: { lte: asOf } },
          { canceledAt: { lte: asOf } },
          { endedAt: { lte: asOf } },
        ],
      },
      select: {
        id: true,
        customerId: true,
        integrationId: true,
        platformId: true,
        priceId: true,
        currency: true,
        status: true,
        pauseCollectionBehavior: true,
        pauseCollectionResumesAt: true,
        createdAt: true,
        startedAt: true,
        currentPeriodStart: true,
        currentPeriodEnd: true,
        trialStart: true,
        trialEnd: true,
        canceledAt: true,
        endedAt: true,
        customer: {
          select: {
            id: true,
            platformId: true,
            name: true,
            email: true,
          },
        },
      },
    }),
  ]);

  const statusMap = buildStatusStateMap(statusRows);
  const latestMovementBySubscription = new Map();
  const ledgerMrrMap = new Map();
  const currentPriceIds = new Set();
  const sourceCurrencies = new Set([normalizeCurrency(reportingCurrency, "USD")]);

  for (const row of mrrRows) {
    latestMovementBySubscription.set(row.subscriptionId, row);
    ledgerMrrMap.set(row.subscriptionId, Number(row.newMrr || 0));
    if (row.newPriceId) currentPriceIds.add(row.newPriceId);
    if (row.currency) sourceCurrencies.add(normalizeCurrency(row.currency, "USD"));
  }

  for (const subscription of subscriptions) {
    if (subscription.priceId) currentPriceIds.add(subscription.priceId);
    if (subscription.currency) sourceCurrencies.add(normalizeCurrency(subscription.currency, "USD"));
  }

  meta.sourceCurrencies = Array.from(sourceCurrencies).filter((currency) => currency !== reportingCurrency);

  const [billabilityMap, priceMap, fxContext] = await Promise.all([
    loadSubscriptionBillabilityMap(subscriptions, {
      asOf,
      dbClient,
      ledgerMrrMap,
      statusMap,
    }),
    loadPriceMap(Array.from(currentPriceIds), dbClient),
    loadFxRateIndex(Array.from(sourceCurrencies), asOf, asOf, dbClient),
  ]);

  const customerEntries = new Map();
  const adaptedSubscriptionsByCustomer = new Map();

  for (const subscription of subscriptions) {
    const latestMovement = latestMovementBySubscription.get(subscription.id);
    const currentPriceId = latestMovement?.newPriceId || subscription.priceId || null;
    if (priceId && currentPriceId !== priceId) {
      continue;
    }

    const statusEntry = statusMap.get(subscription.id);
    const resolvedStatus =
      (typeof statusEntry === "string" ? statusEntry : statusEntry?.status) ||
      resolveSubscriptionStatusFallback(subscription, asOf);
    const billability = billabilityMap.get(subscription.id) || null;
    const movementMrr = Number(latestMovement?.newMrr || 0);
    const movementCurrency = normalizeCurrency(
      latestMovement?.currency || subscription.currency || "USD",
      "USD"
    );
    const countsTowardMrr = Boolean(billability?.countsTowardMrr);
    const isTrialingOnly = resolvedStatus === "trialing" && !countsTowardMrr;

    if (!countsTowardMrr && !isTrialingOnly) {
      continue;
    }

    const customer = subscription.customer;
    if (!customer?.id) {
      continue;
    }

    const convertedMrr = countsTowardMrr
      ? Number(
          convertMinorUnitsWithIndex(
            movementMrr,
            movementCurrency,
            reportingCurrency,
            asOf,
            fxContext.index
          ).amount || 0
        )
      : 0;

    if (!customerEntries.has(customer.id)) {
      customerEntries.set(customer.id, {
        customer: mapCustomer(customer),
        reportingAmount: 0,
        subscriptionCount: 0,
        payingSubscriptionCount: 0,
        trialingSubscriptionCount: 0,
        atRiskSubscriptionCount: 0,
        topPlanName: null,
        topPlanMrr: -1,
      });
      adaptedSubscriptionsByCustomer.set(customer.id, []);
    }

    const entry = customerEntries.get(customer.id);
    entry.reportingAmount += convertedMrr;
    entry.subscriptionCount += 1;
    if (countsTowardMrr) entry.payingSubscriptionCount += 1;
    if (isTrialingOnly) entry.trialingSubscriptionCount += 1;
    if (billability?.isAtRisk) entry.atRiskSubscriptionCount += 1;

    const plan = priceMap.get(currentPriceId) || null;
    if ((countsTowardMrr ? movementMrr : 0) > entry.topPlanMrr) {
      entry.topPlanMrr = countsTowardMrr ? movementMrr : 0;
      entry.topPlanName = getPriceLabel(plan) || entry.topPlanName;
    }

    adaptedSubscriptionsByCustomer.get(customer.id).push({
      ...subscription,
      status: resolvedStatus,
      price: plan,
    });
  }

  const customers = Array.from(customerEntries.entries())
    .map(([customerId, entry]) => {
      const subscriptionRows = adaptedSubscriptionsByCustomer.get(customerId) || [];
      const analytics = resolveCustomerStatusFlags(
        subscriptionRows,
        ledgerMrrMap,
        statusMap,
        billabilityMap
      );

      return {
        ...entry.customer,
        status: analytics.status,
        isPaying: analytics.isPaying,
        isTrialing: analytics.isTrialing,
        isAtRisk: analytics.isAtRisk,
        planName: entry.topPlanName || analytics.planName || null,
        reportingAmount: Math.round(entry.reportingAmount),
        subscriptionCount: entry.subscriptionCount,
        payingSubscriptionCount: entry.payingSubscriptionCount,
        trialingSubscriptionCount: entry.trialingSubscriptionCount,
        atRiskSubscriptionCount: entry.atRiskSubscriptionCount,
        movementCount: 0,
        eventDate: null,
        planNames: entry.topPlanName ? [entry.topPlanName] : [],
        churnReasons: [],
        nativeTotals: [],
      };
    })
    .sort((left, right) => {
      if (right.reportingAmount !== left.reportingAmount) {
        return right.reportingAmount - left.reportingAmount;
      }
      return (left.name || left.email || left.platformId || "").localeCompare(
        right.name || right.email || right.platformId || ""
      );
    });

  const summary = customers.reduce(
    (acc, customer) => {
      acc.count += 1;
      acc.reportingAmount += customer.reportingAmount;
      acc.subscriptionCount += customer.subscriptionCount;
      if (customer.isPaying) acc.payingCustomers += 1;
      if (customer.isTrialing) acc.trialingCustomers += 1;
      if (customer.isAtRisk) acc.atRiskCustomers += 1;
      return acc;
    },
    createMovementSummary()
  );

  return {
    range: {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
    },
    meta,
    metric: "active_customers",
    summary,
    customers,
  };
}

async function getCustomerPopulationDrilldown(options, dbClient = prisma) {
  const metric = options.metric || "active_customers";

  if (metric === "new_customers" || metric === "churned_customers") {
    return getMovementCustomerPopulation({ ...options, metric }, dbClient);
  }

  return getHistoricalActiveCustomerPopulation(options, dbClient);
}

module.exports = {
  getCustomerPopulationDrilldown,
};
