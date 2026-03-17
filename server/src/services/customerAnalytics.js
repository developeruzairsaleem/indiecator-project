const { Prisma } = require("@prisma/client");
const prisma = require("../lib/prisma");
const {
  ACTIVE_STATUSES,
  parseBooleanFilter,
  toFiniteNumber,
  toSafeInt,
  normalizeCustomerStateFilter,
  buildOrderBySql,
  buildWhereSql,
  sortCustomers,
  resolveCustomerStatusFlags,
} = require("./customer-analytics-core");
const { convertCustomerMoney } = require("./customer-analytics-money");
const { loadSubscriptionBillabilityMap } = require("./subscription-billability");

async function getLatestLedgerMrrMap(integrationIds, dbClient = prisma) {
  if (!integrationIds.length) return new Map();

  const rows = await dbClient.$queryRaw`
    SELECT DISTINCT ON (m."subscriptionId")
      m."subscriptionId",
      m."newMrr"
    FROM "MrrMovement" m
    WHERE m."integrationId" IN (${Prisma.join(integrationIds)})
    ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
  `;

  return new Map(rows.map((row) => [row.subscriptionId, Number(row.newMrr || 0)]));
}

async function getLatestStatusMap(integrationIds, dbClient = prisma) {
  if (!integrationIds.length) return new Map();

  const rows = await dbClient.$queryRaw`
    SELECT DISTINCT ON (h."subscriptionId")
      h."subscriptionId",
      h.status
    FROM "SubscriptionStatusHistory" h
    WHERE h."integrationId" IN (${Prisma.join(integrationIds)})
    ORDER BY h."subscriptionId", h."effectiveAt" DESC, h."createdAt" DESC
  `;

  return new Map(rows.map((row) => [row.subscriptionId, row.status]));
}

async function getPlanCustomerIds(
  integrationId,
  planId,
  membership = "current",
  dbClient = prisma
) {
  if (!planId) return null;

  if (membership === "ever") {
    const [subIds, movementSubs] = await Promise.all([
      dbClient.subscription.findMany({
        where: { integrationId, priceId: planId },
        select: { customerId: true },
        distinct: ["customerId"],
      }),
      dbClient.mrrMovement.findMany({
        where: {
          integrationId,
          OR: [{ newPriceId: planId }, { previousPriceId: planId }],
        },
        select: {
          subscription: {
            select: { customerId: true },
          },
        },
      }),
    ]);

    const idSet = new Set(subIds.map((row) => row.customerId));
    for (const row of movementSubs) {
      if (row.subscription?.customerId) {
        idSet.add(row.subscription.customerId);
      }
    }

    return Array.from(idSet);
  }

  const currentRows = await dbClient.subscription.findMany({
    where: {
      integrationId,
      priceId: planId,
      status: { in: Array.from(ACTIVE_STATUSES) },
    },
    select: { customerId: true },
    distinct: ["customerId"],
  });

  return currentRows.map((row) => row.customerId);
}

async function projectCustomers(options = {}, dbClient = prisma) {
  const {
    integrationIds,
    page = 1,
    limit = 20,
    search,
    country,
    status = "all",
    customerIds,
    planId,
    membership = "current",
    sort = "mrr_desc",
    reportingCurrency = "USD",
  } = options;

  if (!integrationIds || integrationIds.length === 0) {
    return { customers: [], total: 0, page: 1, limit: 20 };
  }

  const pageNumber = Math.max(1, toSafeInt(page, 1));
  const limitNumber = Math.max(1, Math.min(200, toSafeInt(limit, 20)));
  const offset = (pageNumber - 1) * limitNumber;

  let scopedCustomerIds = Array.isArray(customerIds) ? [...customerIds] : null;

  if (planId && integrationIds.length === 1) {
    const planCustomerIds = await getPlanCustomerIds(
      integrationIds[0],
      planId,
      membership,
      dbClient
    );

    if (!planCustomerIds || planCustomerIds.length === 0) {
      return { customers: [], total: 0, page: pageNumber, limit: limitNumber };
    }

    if (scopedCustomerIds) {
      const allowed = new Set(planCustomerIds);
      scopedCustomerIds = scopedCustomerIds.filter((id) => allowed.has(id));
      if (scopedCustomerIds.length === 0) {
        return {
          customers: [],
          total: 0,
          page: pageNumber,
          limit: limitNumber,
        };
      }
    } else {
      scopedCustomerIds = planCustomerIds;
    }
  }

  const baseClauses = [
    Prisma.sql`c."integrationId" IN (${Prisma.join(integrationIds)})`,
    Prisma.sql`EXISTS (SELECT 1 FROM "Subscription" s2 WHERE s2."customerId" = c.id)`,
  ];

  if (scopedCustomerIds && scopedCustomerIds.length > 0) {
    baseClauses.push(Prisma.sql`c.id IN (${Prisma.join(scopedCustomerIds)})`);
  }

  if (country) {
    baseClauses.push(Prisma.sql`LOWER(c.country) = LOWER(${country})`);
  }

  const trimmedSearch = typeof search === "string" ? search.trim() : "";
  if (trimmedSearch) {
    const like = `%${trimmedSearch}%`;
    baseClauses.push(
      Prisma.sql`(
        c.email ILIKE ${like}
        OR c.name ILIKE ${like}
        OR c."platformId" ILIKE ${like}
      )`
    );
  }

  const baseWhereSql = buildWhereSql(baseClauses);

  const payingFilter = parseBooleanFilter(options.paying);
  const trialingFilter = parseBooleanFilter(options.trialing);
  const atRiskFilter = parseBooleanFilter(options.atRisk);
  const stateFilter = normalizeCustomerStateFilter(options.state);
  const minMrr = toFiniteNumber(options.minMrr);
  const maxMrr = toFiniteNumber(options.maxMrr);
  const minLtv = toFiniteNumber(options.minLtv);
  const maxLtv = toFiniteNumber(options.maxLtv);

  const rows = await dbClient.$queryRaw`
    WITH base_customers AS (
      SELECT
        c.id,
        c."platformId",
        c.email,
        c.name,
        c.country,
        c."firstChargeAt",
        c."lastChargeAt",
        c."churnedAt",
        c."platformCreatedAt"
      FROM "Customer" c
      ${baseWhereSql}
    ),
    latest_status AS (
      SELECT DISTINCT ON (h."subscriptionId")
        h."subscriptionId",
        h.status
      FROM "SubscriptionStatusHistory" h
      WHERE h."integrationId" IN (${Prisma.join(integrationIds)})
      ORDER BY h."subscriptionId", h."effectiveAt" DESC, h."createdAt" DESC
    ),
    latest_mrr AS (
      SELECT DISTINCT ON (m."subscriptionId")
        m."subscriptionId",
        m."newMrr"
      FROM "MrrMovement" m
      WHERE m."integrationId" IN (${Prisma.join(integrationIds)})
      ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
    ),
    subs AS (
      SELECT
        s.id AS "subscriptionId",
        s."customerId",
        s."priceId",
        COALESCE(ls.status, s.status) AS status,
        GREATEST(COALESCE(lm."newMrr", 0), 0)::bigint AS "ledgerMrr"
      FROM "Subscription" s
      INNER JOIN base_customers bc ON bc.id = s."customerId"
      LEFT JOIN latest_status ls ON ls."subscriptionId" = s.id
      LEFT JOIN latest_mrr lm ON lm."subscriptionId" = s.id
    ),
    ltv AS (
      SELECT
        ch."customerId",
        (
          COALESCE(
            SUM(
              CASE
                WHEN ch.status = 'succeeded' AND ch."isRefund" = false
                  THEN ch."grossAmount"
                ELSE 0
              END
            ),
            0
          )
          -
          COALESCE(
            SUM(
              CASE
                WHEN ch."isRefund" = true THEN ABS(ch."grossAmount")
                ELSE 0
              END
            ),
            0
          )
        )::bigint AS ltv
      FROM "Charge" ch
      INNER JOIN base_customers bc ON bc.id = ch."customerId"
      GROUP BY ch."customerId"
    ),
    plan_candidates AS (
      SELECT
        sub."customerId",
        COALESCE(prod.name, price.nickname) AS "planName",
        sub."ledgerMrr",
        ROW_NUMBER() OVER (
          PARTITION BY sub."customerId"
          ORDER BY sub."ledgerMrr" DESC, COALESCE(prod.name, price.nickname) NULLS LAST
        ) AS rn
      FROM subs sub
      LEFT JOIN "Price" price ON price.id = sub."priceId"
      LEFT JOIN "Product" prod ON prod.id = price."productId"
    ),
    rollup AS (
      SELECT
        bc.id,
        bc."platformId",
        bc.email,
        bc.name,
        bc.country,
        bc."firstChargeAt",
        bc."lastChargeAt",
        bc."churnedAt",
        bc."platformCreatedAt",
        COUNT(sub."subscriptionId")::int AS "subscriptionCount",
        COALESCE(SUM(CASE WHEN sub.status IN ('active', 'past_due') THEN 1 ELSE 0 END), 0)::int AS "payingSubscriptionCount",
        COALESCE(SUM(CASE WHEN sub.status = 'trialing' AND sub."ledgerMrr" <= 0 THEN 1 ELSE 0 END), 0)::int AS "trialingSubscriptionCount",
        COALESCE(SUM(CASE WHEN sub.status = 'past_due' THEN 1 ELSE 0 END), 0)::int AS "atRiskSubscriptionCount",
        COALESCE(BOOL_OR(sub.status IN ('active', 'past_due')), false) AS "isPaying",
        COALESCE(BOOL_OR(sub.status = 'trialing' AND sub."ledgerMrr" <= 0), false) AS "_hasTrialingOnlySub",
        COALESCE(BOOL_OR(sub.status = 'past_due'), false) AS "isAtRisk",
        COALESCE(BOOL_OR(sub.status IN ('active', 'past_due') AND sub."ledgerMrr" <= 0), false) AS "hasLedgerGap"
      FROM base_customers bc
      LEFT JOIN subs sub ON sub."customerId" = bc.id
      LEFT JOIN ltv l ON l."customerId" = bc.id
      GROUP BY
        bc.id,
        bc."platformId",
        bc.email,
        bc.name,
        bc.country,
        bc."firstChargeAt",
        bc."lastChargeAt",
        bc."churnedAt",
        bc."platformCreatedAt",
        l.ltv
    ),
    computed AS (
      SELECT
        r.id,
        r."platformId",
        r.email,
        r.name,
        r.country,
        r."firstChargeAt",
        r."lastChargeAt",
        r."churnedAt",
        r."platformCreatedAt",
        r."subscriptionCount",
        r."payingSubscriptionCount",
        r."trialingSubscriptionCount",
        r."atRiskSubscriptionCount",
        r."isPaying",
        CASE WHEN r."isPaying" THEN false ELSE r."_hasTrialingOnlySub" END AS "isTrialing",
        r."isAtRisk",
        r."hasLedgerGap",
        CASE
          WHEN r."isPaying" OR (CASE WHEN r."isPaying" THEN false ELSE r."_hasTrialingOnlySub" END)
            THEN 'active'
          ELSE 'churned'
        END AS status,
        pc."planName"
      FROM rollup r
      LEFT JOIN plan_candidates pc
        ON pc."customerId" = r.id
       AND pc.rn = 1
    )
    SELECT
      id,
      "platformId",
      email,
      name,
      country,
      "firstChargeAt",
      "lastChargeAt",
      "churnedAt",
      "platformCreatedAt",
      "subscriptionCount",
      "payingSubscriptionCount",
      "trialingSubscriptionCount",
      "atRiskSubscriptionCount",
      "isPaying",
      "isTrialing",
      "isAtRisk",
      "hasLedgerGap",
      "planName",
      status
    FROM computed
  `;

  const customerIdsFromRows = rows.map((row) => row.id);
  const subscriptions = customerIdsFromRows.length
    ? await dbClient.subscription.findMany({
        where: {
          integrationId: { in: integrationIds },
          customerId: { in: customerIdsFromRows },
        },
        select: {
          id: true,
          customerId: true,
          integrationId: true,
          platformId: true,
          priceId: true,
          status: true,
          currency: true,
          mrr: true,
          interval: true,
          intervalCount: true,
          currentPeriodStart: true,
          currentPeriodEnd: true,
          price: {
            select: {
              nickname: true,
              product: { select: { name: true } },
            },
          },
        },
      })
    : [];

  const [ledgerMrrMap, statusMap, movementCurrencyMap] = await Promise.all([
    getLatestLedgerMrrMap(integrationIds, dbClient),
    getLatestStatusMap(integrationIds, dbClient),
    customerIdsFromRows.length
      ? dbClient.$queryRaw`
          SELECT DISTINCT ON (m."subscriptionId")
            m."subscriptionId",
            m.currency
          FROM "MrrMovement" m
          WHERE m."integrationId" IN (${Prisma.join(integrationIds)})
          ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
        `
      : [],
  ]);

  const movementCurrencyMapBySubscription = new Map(
    movementCurrencyMap.map((row) => [row.subscriptionId, row.currency])
  );
  const billabilityMap = await loadSubscriptionBillabilityMap(subscriptions, {
    asOf: new Date(),
    dbClient,
    ledgerMrrMap,
    statusMap,
  });
  const subscriptionsByCustomerId = new Map();
  for (const subscription of subscriptions) {
    if (!subscriptionsByCustomerId.has(subscription.customerId)) {
      subscriptionsByCustomerId.set(subscription.customerId, []);
    }
    subscriptionsByCustomerId.get(subscription.customerId).push(subscription);
  }

  const convertedRows = await convertCustomerMoney(
    rows,
    integrationIds,
    planId,
    reportingCurrency,
    dbClient,
    {
      asOf: new Date(),
      subscriptions,
      ledgerMrrMap,
      statusMap,
      billabilityMap,
      movementCurrencyMap: movementCurrencyMapBySubscription,
    }
  );

  let customers = convertedRows.map((row) => {
    const analytics = resolveCustomerStatusFlags(
      subscriptionsByCustomerId.get(row.id) || [],
      ledgerMrrMap,
      statusMap,
      billabilityMap
    );

    return {
      ...analytics,
      id: row.id,
      platformId: row.platformId,
      email: row.email,
      name: row.name,
      country: row.country,
      firstChargeAt: row.firstChargeAt,
      lastChargeAt: row.lastChargeAt,
      churnedAt: row.churnedAt,
      platformCreatedAt: row.platformCreatedAt,
      mrr: Number(row.mrr || 0),
      totalMrr: Number(row.totalMrr || 0),
      ltv: Number(row.ltv || 0),
      planName: analytics.planName || row.planName || null,
    };
  });

  if (stateFilter === "paying") {
    customers = customers.filter((customer) => customer.isPaying);
  } else if (stateFilter === "trialing") {
    customers = customers.filter((customer) => customer.isTrialing);
  } else if (stateFilter === "at_risk") {
    customers = customers.filter((customer) => customer.isAtRisk);
  } else if (stateFilter === "churned") {
    customers = customers.filter((customer) => customer.status === "churned");
  } else if (stateFilter === "needs_review") {
    customers = customers.filter(
      (customer) => customer.hasLedgerGap || customer.hasStaleBilling
    );
  }

  if (status !== "all") {
    customers = customers.filter((customer) => customer.status === status);
  }
  if (payingFilter !== null) {
    customers = customers.filter((customer) => customer.isPaying === payingFilter);
  }
  if (trialingFilter !== null) {
    customers = customers.filter((customer) => customer.isTrialing === trialingFilter);
  }
  if (atRiskFilter !== null) {
    customers = customers.filter((customer) => customer.isAtRisk === atRiskFilter);
  }

  if (minMrr !== null) {
    customers = customers.filter((customer) => customer.mrr >= minMrr);
  }
  if (maxMrr !== null) {
    customers = customers.filter((customer) => customer.mrr <= maxMrr);
  }
  if (minLtv !== null) {
    customers = customers.filter((customer) => customer.ltv >= minLtv);
  }
  if (maxLtv !== null) {
    customers = customers.filter((customer) => customer.ltv <= maxLtv);
  }

  customers = sortCustomers(customers, sort);

  const total = customers.length;
  const pagedCustomers = customers.slice(offset, offset + limitNumber);

  return {
    customers: pagedCustomers,
    total,
    page: pageNumber,
    limit: limitNumber,
  };
}

module.exports = {
  projectCustomers,
  getLatestLedgerMrrMap,
  getLatestStatusMap,
  getPlanCustomerIds,
  resolveCustomerStatusFlags,
};
