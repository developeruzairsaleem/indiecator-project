"use strict";

const { Prisma } = require("@prisma/client");
const prisma = require("../lib/prisma");
const { loadFxRateIndex, convertMinorUnitsWithIndex } = require("./fxRates");
const { normalizeCurrency } = require("./currency");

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

module.exports = {
  convertCustomerMoney,
};
