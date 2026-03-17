"use strict";

const { Prisma } = require("@prisma/client");
const prisma = require("../lib/prisma");
const { loadFxRateIndex, convertMinorUnitsWithIndex } = require("./fxRates");
const { normalizeCurrency } = require("./currency");
const { loadSubscriptionBillabilityMap } = require("./subscription-billability");

async function buildCustomerMrrBreakdown(
  customerIds,
  integrationIds,
  planId,
  dbClient = prisma,
  options = {}
) {
  if (!customerIds.length || !integrationIds.length) {
    return new Map();
  }

  const subscriptions =
    Array.isArray(options.subscriptions) && options.subscriptions.length > 0
      ? options.subscriptions.filter(
          (subscription) =>
            customerIds.includes(subscription.customerId) &&
            integrationIds.includes(subscription.integrationId)
        )
      : await dbClient.subscription.findMany({
          where: {
            integrationId: { in: integrationIds },
            customerId: { in: customerIds },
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
          },
        });

  if (!subscriptions.length) {
    return new Map();
  }

  const ledgerMrrMap =
    options.ledgerMrrMap instanceof Map
      ? options.ledgerMrrMap
      : new Map(
          (
            await dbClient.$queryRaw`
              SELECT DISTINCT ON (m."subscriptionId")
                m."subscriptionId",
                m."newMrr"
              FROM "MrrMovement" m
              WHERE m."integrationId" IN (${Prisma.join(integrationIds)})
              ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
            `
          ).map((row) => [row.subscriptionId, Number(row.newMrr || 0)])
        );

  const movementCurrencyMap =
    options.movementCurrencyMap instanceof Map
      ? options.movementCurrencyMap
      : new Map(
          (
            await dbClient.$queryRaw`
              SELECT DISTINCT ON (m."subscriptionId")
                m."subscriptionId",
                m.currency
              FROM "MrrMovement" m
              WHERE m."integrationId" IN (${Prisma.join(integrationIds)})
              ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
            `
          ).map((row) => [row.subscriptionId, normalizeCurrency(row.currency)])
        );

  const statusMap =
    options.statusMap instanceof Map
      ? options.statusMap
      : new Map(
          (
            await dbClient.$queryRaw`
              SELECT DISTINCT ON (h."subscriptionId")
                h."subscriptionId",
                h.status
              FROM "SubscriptionStatusHistory" h
              WHERE h."integrationId" IN (${Prisma.join(integrationIds)})
              ORDER BY h."subscriptionId", h."effectiveAt" DESC, h."createdAt" DESC
            `
          ).map((row) => [row.subscriptionId, row.status])
        );

  const billabilityMap =
    options.billabilityMap instanceof Map
      ? options.billabilityMap
      : await loadSubscriptionBillabilityMap(subscriptions, {
          asOf: options.asOf || new Date(),
          dbClient,
          ledgerMrrMap,
          statusMap,
        });

  const breakdown = new Map();
  for (const subscription of subscriptions) {
    const billability = billabilityMap.get(subscription.id);
    if (!billability?.countsTowardMrr) {
      continue;
    }

    const customerId = subscription.customerId;
    if (!breakdown.has(customerId)) {
      breakdown.set(customerId, []);
    }

    const currency = normalizeCurrency(
      movementCurrencyMap.get(subscription.id) || subscription.currency
    );
    const ledgerMrr = Math.max(0, Number(ledgerMrrMap.get(subscription.id) || subscription.mrr || 0));
    const scopedMrr = !planId || subscription.priceId === planId ? ledgerMrr : 0;
    const entries = breakdown.get(customerId);
    const existingEntry = entries.find((entry) => entry.currency === currency);

    if (existingEntry) {
      existingEntry.totalMrr += ledgerMrr;
      existingEntry.mrr += scopedMrr;
    } else {
      entries.push({
        currency,
        totalMrr: ledgerMrr,
        mrr: scopedMrr,
      });
    }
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

async function convertCustomerMoney(
  rows,
  integrationIds,
  planId,
  reportingCurrency,
  dbClient = prisma,
  options = {}
) {
  const customerIds = rows.map((row) => row.id);
  if (!customerIds.length) {
    return rows.map((row) => ({ ...row, mrr: 0, totalMrr: 0, ltv: 0 }));
  }

  const [mrrBreakdown, ltvBuckets] = await Promise.all([
    buildCustomerMrrBreakdown(customerIds, integrationIds, planId, dbClient, options),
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
