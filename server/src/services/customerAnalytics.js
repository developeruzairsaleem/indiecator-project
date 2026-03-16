const { Prisma } = require("@prisma/client");
const prisma = require("../lib/prisma");
const { loadFxRateIndex, convertMinorUnitsWithIndex } = require("./fxRates");
const { normalizeCurrency } = require("./currency");

const PAYING_STATUSES = new Set(["active", "past_due"]);
const ACTIVE_STATUSES = new Set(["active", "past_due", "trialing"]);

function parseBooleanFilter(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "boolean") return value;
  const normalized = String(value).toLowerCase();
  if (["1", "true", "yes"].includes(normalized)) return true;
  if (["0", "false", "no"].includes(normalized)) return false;
  return null;
}

function toFiniteNumber(value) {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toSafeInt(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.floor(parsed);
}

function normalizeSort(sort) {
  switch (sort) {
    case "mrr_asc":
    case "ltv_desc":
    case "ltv_asc":
    case "name_asc":
    case "name_desc":
    case "recent_desc":
      return sort;
    case "mrr_desc":
    default:
      return "mrr_desc";
  }
}

function normalizeCustomerStateFilter(state) {
  switch (state) {
    case "paying":
    case "trialing":
    case "at_risk":
    case "churned":
    case "needs_review":
      return state;
    case "all":
    default:
      return "all";
  }
}

function buildOrderBySql(sort) {
  switch (normalizeSort(sort)) {
    case "mrr_asc":
      return Prisma.sql`mrr ASC, ltv DESC, "platformId" ASC`;
    case "ltv_desc":
      return Prisma.sql`ltv DESC, mrr DESC, "platformId" ASC`;
    case "ltv_asc":
      return Prisma.sql`ltv ASC, mrr DESC, "platformId" ASC`;
    case "name_asc":
      return Prisma.sql`COALESCE(name, email, "platformId") ASC`;
    case "name_desc":
      return Prisma.sql`COALESCE(name, email, "platformId") DESC`;
    case "recent_desc":
      return Prisma.sql`"lastChargeAt" DESC NULLS LAST, mrr DESC, ltv DESC`;
    case "mrr_desc":
    default:
      return Prisma.sql`mrr DESC, ltv DESC, "platformId" ASC`;
  }
}

function buildWhereSql(clauses) {
  if (!clauses || clauses.length === 0) return Prisma.sql``;
  return Prisma.sql`WHERE ${Prisma.join(clauses, " AND ")}`;
}

function compareNullableDatesDesc(left, right) {
  const leftTime = left ? new Date(left).getTime() : -Infinity;
  const rightTime = right ? new Date(right).getTime() : -Infinity;
  return rightTime - leftTime;
}

function sortCustomers(customers, sort) {
  const normalized = normalizeSort(sort);
  const sorted = [...customers];

  sorted.sort((left, right) => {
    switch (normalized) {
      case "mrr_asc":
        return left.mrr - right.mrr || right.ltv - left.ltv || left.platformId.localeCompare(right.platformId);
      case "ltv_desc":
        return right.ltv - left.ltv || right.mrr - left.mrr || left.platformId.localeCompare(right.platformId);
      case "ltv_asc":
        return left.ltv - right.ltv || right.mrr - left.mrr || left.platformId.localeCompare(right.platformId);
      case "name_asc":
        return (left.name || left.email || left.platformId).localeCompare(right.name || right.email || right.platformId);
      case "name_desc":
        return (right.name || right.email || right.platformId).localeCompare(left.name || left.email || left.platformId);
      case "recent_desc":
        return compareNullableDatesDesc(left.lastChargeAt, right.lastChargeAt) || right.mrr - left.mrr || right.ltv - left.ltv;
      case "mrr_desc":
      default:
        return right.mrr - left.mrr || right.ltv - left.ltv || left.platformId.localeCompare(right.platformId);
    }
  });

  return sorted;
}

async function buildCustomerMrrBreakdown(customerIds, integrationIds, planId, dbClient = prisma) {
  if (!customerIds.length || !integrationIds.length) {
    return new Map();
  }

  const scopeCondition = planId
    ? Prisma.sql`s."priceId" = ${planId}`
    : Prisma.sql`TRUE`;

  const rows = await dbClient.$queryRaw`
    WITH latest_mrr AS (
      SELECT DISTINCT ON (m."subscriptionId")
        m."subscriptionId",
        m."newMrr",
        m.currency
      FROM "MrrMovement" m
      WHERE m."integrationId" IN (${Prisma.join(integrationIds)})
      ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
    )
    SELECT
      s."customerId",
      COALESCE(NULLIF(UPPER(lm.currency), ''), NULLIF(UPPER(s.currency), ''), 'USD') AS currency,
      SUM(GREATEST(COALESCE(lm."newMrr", s.mrr, 0), 0))::bigint AS "totalMrr",
      SUM(
        CASE
          WHEN ${scopeCondition}
            THEN GREATEST(COALESCE(lm."newMrr", s.mrr, 0), 0)
          ELSE 0
        END
      )::bigint AS mrr
    FROM "Subscription" s
    LEFT JOIN latest_mrr lm ON lm."subscriptionId" = s.id
    WHERE s."integrationId" IN (${Prisma.join(integrationIds)})
      AND s."customerId" IN (${Prisma.join(customerIds)})
    GROUP BY s."customerId", COALESCE(NULLIF(UPPER(lm.currency), ''), NULLIF(UPPER(s.currency), ''), 'USD')
  `;

  const breakdown = new Map();
  for (const row of rows) {
    const customerId = row.customerId;
    if (!breakdown.has(customerId)) {
      breakdown.set(customerId, []);
    }
    breakdown.get(customerId).push({
      currency: normalizeCurrency(row.currency),
      mrr: Number(row.mrr || 0),
      totalMrr: Number(row.totalMrr || 0),
    });
  }

  return breakdown;
}

async function buildCustomerLtvBuckets(customerIds, dbClient = prisma) {
  if (!customerIds.length) {
    return new Map();
  }

  const rows = await dbClient.$queryRaw`
    SELECT
      ch."customerId",
      COALESCE(NULLIF(UPPER(ch."settlementCurrency"), ''), NULLIF(UPPER(ch.currency), ''), 'USD') AS currency,
      DATE(COALESCE(ch."chargeDate", ch."createdAt")) AS "fxDate",
      SUM(
        CASE
          WHEN ch.status = 'succeeded' AND ch."isRefund" = false
            THEN COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0)
          WHEN ch."isRefund" = true
            THEN -ABS(COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0))
          ELSE 0
        END
      )::bigint AS amount
    FROM "Charge" ch
    WHERE ch."customerId" IN (${Prisma.join(customerIds)})
    GROUP BY
      ch."customerId",
      COALESCE(NULLIF(UPPER(ch."settlementCurrency"), ''), NULLIF(UPPER(ch.currency), ''), 'USD'),
      DATE(COALESCE(ch."chargeDate", ch."createdAt"))
    HAVING SUM(
      CASE
        WHEN ch.status = 'succeeded' AND ch."isRefund" = false
          THEN COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0)
        WHEN ch."isRefund" = true
          THEN -ABS(COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0))
        ELSE 0
      END
    ) <> 0
  `;

  const buckets = new Map();
  for (const row of rows) {
    const customerId = row.customerId;
    if (!buckets.has(customerId)) {
      buckets.set(customerId, []);
    }
    buckets.get(customerId).push({
      currency: normalizeCurrency(row.currency),
      date: new Date(`${row.fxDate}T00:00:00.000Z`),
      amount: Number(row.amount || 0),
    });
  }

  return buckets;
}

async function convertCustomerMoney(rows, integrationIds, planId, reportingCurrency, dbClient = prisma) {
  const customerIds = rows.map((row) => row.id);
  if (!customerIds.length) {
    return rows.map((row) => ({ ...row, mrr: 0, totalMrr: 0, ltv: 0 }));
  }

  const [mrrBreakdown, ltvBuckets] = await Promise.all([
    buildCustomerMrrBreakdown(customerIds, integrationIds, planId, dbClient),
    buildCustomerLtvBuckets(customerIds, dbClient),
  ]);

  const currencies = new Set([normalizeCurrency(reportingCurrency)]);
  let minDate = new Date();
  let maxDate = new Date();

  for (const entries of mrrBreakdown.values()) {
    for (const entry of entries) {
      currencies.add(entry.currency);
    }
  }

  for (const entries of ltvBuckets.values()) {
    for (const entry of entries) {
      currencies.add(entry.currency);
      if (entry.date < minDate) minDate = entry.date;
      if (entry.date > maxDate) maxDate = entry.date;
    }
  }

  const { index } = await loadFxRateIndex([...currencies], minDate, maxDate, dbClient);
  const currentDate = new Date();

  return rows.map((row) => {
    const scopeBreakdown = mrrBreakdown.get(row.id) || [];
    const ltvBreakdown = ltvBuckets.get(row.id) || [];

    const convertedMrr = scopeBreakdown.reduce(
      (sum, entry) =>
        sum +
        Number(
          convertMinorUnitsWithIndex(
            entry.mrr,
            entry.currency,
            reportingCurrency,
            currentDate,
            index
          ).amount || 0
        ),
      0
    );

    const convertedTotalMrr = scopeBreakdown.reduce(
      (sum, entry) =>
        sum +
        Number(
          convertMinorUnitsWithIndex(
            entry.totalMrr,
            entry.currency,
            reportingCurrency,
            currentDate,
            index
          ).amount || 0
        ),
      0
    );

    const convertedLtv = ltvBreakdown.reduce(
      (sum, entry) =>
        sum +
        Number(
          convertMinorUnitsWithIndex(
            entry.amount,
            entry.currency,
            reportingCurrency,
            entry.date,
            index
          ).amount || 0
        ),
      0
    );

    return {
      ...row,
      mrr: convertedMrr,
      totalMrr: convertedTotalMrr,
      ltv: convertedLtv,
    };
  });
}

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

function resolveCustomerStatusFlags(subscriptionRows, ledgerMrrMap, statusMap) {
  let totalMrr = 0;
  let payingSubscriptionCount = 0;
  let trialingSubscriptionCount = 0;
  let atRiskSubscriptionCount = 0;
  let subscriptionCount = 0;
  let hasLedgerGap = false;

  let primaryPlanName = null;
  let primaryMrr = -1;

  for (const sub of subscriptionRows) {
    subscriptionCount++;

    const resolvedStatus = statusMap.get(sub.id) || sub.status;
    const ledgerMrr = Math.max(0, Number(ledgerMrrMap.get(sub.id) || 0));
    totalMrr += ledgerMrr;

    const isPayingByStatus = PAYING_STATUSES.has(resolvedStatus);
    if (isPayingByStatus) {
      payingSubscriptionCount++;
      if (ledgerMrr <= 0) {
        hasLedgerGap = true;
      }
    }

    if (resolvedStatus === "past_due") {
      atRiskSubscriptionCount++;
    }

    if (resolvedStatus === "trialing" && ledgerMrr <= 0) {
      trialingSubscriptionCount++;
    }

    if (ledgerMrr > primaryMrr) {
      primaryMrr = ledgerMrr;
      primaryPlanName =
        sub.price?.product?.name || sub.price?.nickname || primaryPlanName;
    }
  }

  const isPaying = payingSubscriptionCount > 0;
  const isTrialing = !isPaying && trialingSubscriptionCount > 0;
  const isAtRisk = atRiskSubscriptionCount > 0;
  const status = isPaying || isTrialing ? "active" : "churned";

  return {
    status,
    isPaying,
    isTrialing,
    isAtRisk,
    mrr: totalMrr,
    totalMrr,
    hasLedgerGap,
    subscriptionCount,
    payingSubscriptionCount,
    trialingSubscriptionCount,
    atRiskSubscriptionCount,
    planName: primaryPlanName,
  };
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

  const filterClauses = [];
  if (stateFilter === "paying") {
    filterClauses.push(Prisma.sql`"isPaying" = true`);
  } else if (stateFilter === "trialing") {
    filterClauses.push(Prisma.sql`"isTrialing" = true`);
  } else if (stateFilter === "at_risk") {
    filterClauses.push(Prisma.sql`"isAtRisk" = true`);
  } else if (stateFilter === "churned") {
    filterClauses.push(Prisma.sql`status = 'churned'`);
  } else if (stateFilter === "needs_review") {
    filterClauses.push(Prisma.sql`"hasLedgerGap" = true`);
  }
  if (status !== "all") {
    filterClauses.push(Prisma.sql`status = ${status}`);
  }
  if (payingFilter !== null) {
    filterClauses.push(Prisma.sql`"isPaying" = ${payingFilter}`);
  }
  if (trialingFilter !== null) {
    filterClauses.push(Prisma.sql`"isTrialing" = ${trialingFilter}`);
  }
  if (atRiskFilter !== null) {
    filterClauses.push(Prisma.sql`"isAtRisk" = ${atRiskFilter}`);
  }
  const filterWhereSql = buildWhereSql(filterClauses);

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
    ),
    filtered AS (
      SELECT c.*
      FROM computed c
      ${filterWhereSql}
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
    FROM filtered
  `;

  const convertedRows = await convertCustomerMoney(
    rows,
    integrationIds,
    planId,
    reportingCurrency,
    dbClient
  );

  let customers = convertedRows.map((row) => ({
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
    subscriptionCount: Number(row.subscriptionCount || 0),
    payingSubscriptionCount: Number(row.payingSubscriptionCount || 0),
    trialingSubscriptionCount: Number(row.trialingSubscriptionCount || 0),
    atRiskSubscriptionCount: Number(row.atRiskSubscriptionCount || 0),
    isPaying: Boolean(row.isPaying),
    isTrialing: Boolean(row.isTrialing),
    isAtRisk: Boolean(row.isAtRisk),
    hasLedgerGap: Boolean(row.hasLedgerGap),
    planName: row.planName || null,
    status: row.status,
  }));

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
