const prisma = require("../lib/prisma");
const {
  getLatestLedgerMrrMap,
  getLatestStatusMap,
  resolveCustomerStatusFlags,
  getPlanCustomerIds,
} = require("./customerAnalytics");

const DAY_MS = 24 * 60 * 60 * 1000;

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

function buildEmptyResponse(page = 1, limit = 20) {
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

async function buildChargeLtvMap({
  customerIds,
  integrationIds,
  cutoff,
  planId = null,
  dbClient,
}) {
  if (!customerIds || customerIds.length === 0) {
    return new Map();
  }

  const whereBase = {
    integrationId: { in: integrationIds },
    customerId: { in: customerIds },
    chargeDate: { lte: cutoff },
  };

  if (planId) {
    whereBase.priceId = planId;
  }

  const [grossRows, refundRows] = await Promise.all([
    dbClient.charge.groupBy({
      by: ["customerId"],
      where: {
        ...whereBase,
        status: "succeeded",
        isRefund: false,
      },
      _sum: { grossAmount: true },
    }),
    dbClient.charge.groupBy({
      by: ["customerId"],
      where: {
        ...whereBase,
        isRefund: true,
      },
      _sum: { grossAmount: true },
    }),
  ]);

  const map = new Map();

  for (const row of grossRows) {
    map.set(row.customerId, Number(row._sum.grossAmount || 0));
  }

  for (const row of refundRows) {
    map.set(row.customerId, Number(map.get(row.customerId) || 0) - Math.abs(Number(row._sum.grossAmount || 0)));
  }

  return map;
}

async function buildCustomerFlags({ customers, integrationIds, dbClient }) {
  const customerIds = customers.map((c) => c.id);

  if (customerIds.length === 0) {
    return new Map();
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
      price: {
        select: {
          nickname: true,
          product: { select: { name: true } },
        },
      },
    },
  });

  const byCustomer = new Map();
  for (const sub of subscriptions) {
    if (!byCustomer.has(sub.customerId)) {
      byCustomer.set(sub.customerId, []);
    }
    byCustomer.get(sub.customerId).push(sub);
  }

  const [ledgerMrrMap, statusMap] = await Promise.all([
    getLatestLedgerMrrMap(integrationIds, dbClient),
    getLatestStatusMap(integrationIds, dbClient),
  ]);

  const result = new Map();

  for (const customer of customers) {
    const subs = byCustomer.get(customer.id) || [];
    result.set(
      customer.id,
      resolveCustomerStatusFlags(subs, ledgerMrrMap, statusMap)
    );
  }

  return result;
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
  } = options;

  const startDate = toDate(start);
  const endDate = toDate(end);

  if (!integrationIds || integrationIds.length === 0 || !startDate || !endDate) {
    return buildEmptyResponse(Number(page), Number(limit));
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
    return buildEmptyResponse(pageNumber, limitNumber);
  }

  const customerIds = customers.map((c) => c.id);

  const [currentPrimaryLtv, previousPrimaryLtv, currentTotalLtv, flagsByCustomer] =
    await Promise.all([
      buildChargeLtvMap({
        customerIds,
        integrationIds,
        cutoff: endOfUtcDay(endDate),
        planId,
        dbClient,
      }),
      buildChargeLtvMap({
        customerIds,
        integrationIds,
        cutoff: endOfUtcDay(prevEnd),
        planId,
        dbClient,
      }),
      planId
        ? buildChargeLtvMap({
            customerIds,
            integrationIds,
            cutoff: endOfUtcDay(endDate),
            planId: null,
            dbClient,
          })
        : Promise.resolve(null),
      buildCustomerFlags({ customers, integrationIds, dbClient }),
    ]);

  const records = customers.map((customer) => {
    const flags = flagsByCustomer.get(customer.id) || {
      status: "churned",
      isPaying: false,
      isTrialing: false,
      mrr: 0,
    };

    const ltv = Number(currentPrimaryLtv.get(customer.id) || 0);
    const previousLtv = Number(previousPrimaryLtv.get(customer.id) || 0);
    const totalLtv = planId
      ? Number(currentTotalLtv?.get(customer.id) || 0)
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
  };
}

module.exports = {
  getLtvAnalytics,
};
