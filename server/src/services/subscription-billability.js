"use strict";

const { Prisma } = require("@prisma/client");
const prisma = require("../lib/prisma");

const DAY_MS = 24 * 60 * 60 * 1000;
const LIVE_MRR_STATUSES = new Set(["active", "past_due"]);
const NON_PAYING_STATUSES = new Set([
  "canceled",
  "unpaid",
  "incomplete",
  "incomplete_expired",
  "paused",
]);

function toValidDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function maxDate(...values) {
  let best = null;
  for (const value of values) {
    const date = toValidDate(value);
    if (!date) continue;
    if (!best || date.getTime() > best.getTime()) {
      best = date;
    }
  }
  return best;
}

function resolveCycleMs(subscription) {
  const periodStart = toValidDate(subscription.currentPeriodStart);
  const periodEnd = toValidDate(subscription.currentPeriodEnd);
  if (periodStart && periodEnd && periodEnd.getTime() > periodStart.getTime()) {
    return periodEnd.getTime() - periodStart.getTime();
  }

  const intervalCount = Math.max(1, Number(subscription.intervalCount || 1));
  switch (String(subscription.interval || "month").toLowerCase()) {
    case "day":
      return intervalCount * DAY_MS;
    case "week":
      return intervalCount * 7 * DAY_MS;
    case "year":
      return intervalCount * 365 * DAY_MS;
    case "month":
    default:
      return intervalCount * 31 * DAY_MS;
  }
}

function resolveGraceMs(cycleMs) {
  return Math.min(30 * DAY_MS, Math.max(7 * DAY_MS, Math.floor(cycleMs * 0.1)));
}

function resolveLatestCoverageEnd(evidence = {}) {
  return maxDate(
    evidence.latestSuccessfulChargePeriodEnd,
    evidence.latestPaidInvoicePeriodEnd,
    evidence.latestSuccessfulChargeAt,
    evidence.latestPaidInvoiceAt
  );
}

function resolveSubscriptionBillability(subscription, options = {}) {
  const asOf = toValidDate(options.asOf) || new Date();
  const resolvedStatus = String(options.resolvedStatus || subscription.status || "canceled").toLowerCase();
  const ledgerMrr = Math.max(0, Number(options.ledgerMrr || 0));
  const evidence = options.evidence || {};

  if (resolvedStatus === "trialing") {
    return {
      countsTowardMrr: false,
      isAtRisk: false,
      hasStaleBilling: false,
      billingState: "trialing",
      ledgerMrr,
      resolvedStatus,
    };
  }

  if (ledgerMrr <= 0) {
    return {
      countsTowardMrr: false,
      isAtRisk: false,
      hasStaleBilling: false,
      billingState: "zero_mrr",
      ledgerMrr,
      resolvedStatus,
    };
  }

  if (NON_PAYING_STATUSES.has(resolvedStatus)) {
    return {
      countsTowardMrr: false,
      isAtRisk: false,
      hasStaleBilling: false,
      billingState: "non_paying",
      ledgerMrr,
      resolvedStatus,
    };
  }

  if (!LIVE_MRR_STATUSES.has(resolvedStatus)) {
    return {
      countsTowardMrr: false,
      isAtRisk: false,
      hasStaleBilling: false,
      billingState: "unknown_status",
      ledgerMrr,
      resolvedStatus,
    };
  }

  const cycleMs = resolveCycleMs(subscription);
  const graceMs = resolveGraceMs(cycleMs);
  const latestCoverageEnd = resolveLatestCoverageEnd(evidence);
  const latestInvoiceStatus = String(evidence.latestInvoiceStatus || "").toLowerCase() || null;
  const latestInvoiceCreatedAt = toValidDate(evidence.latestInvoiceCreatedAt);

  let hasStaleBilling = false;

  if (latestInvoiceStatus === "draft" && latestInvoiceCreatedAt) {
    const hasCommittedCoverage =
      !latestCoverageEnd || latestCoverageEnd.getTime() <= latestInvoiceCreatedAt.getTime();
    hasStaleBilling =
      hasCommittedCoverage &&
      asOf.getTime() > latestInvoiceCreatedAt.getTime() + Math.min(graceMs, 3 * DAY_MS);
  }

  return {
    countsTowardMrr: !hasStaleBilling,
    isAtRisk: !hasStaleBilling && resolvedStatus === "past_due",
    hasStaleBilling,
    billingState: hasStaleBilling ? "stale_billing" : "billable",
    ledgerMrr,
    resolvedStatus,
    latestInvoiceStatus,
    latestCoverageEnd,
  };
}

async function loadSubscriptionBillingEvidenceMap(
  subscriptions,
  options = {}
) {
  const dbClient = options.dbClient || prisma;
  const asOf = toValidDate(options.asOf) || new Date();
  const scopedSubscriptions = Array.isArray(subscriptions)
    ? subscriptions.filter((subscription) => subscription?.id && subscription?.platformId)
    : [];

  if (!scopedSubscriptions.length) {
    return new Map();
  }

  const integrationIds = Array.from(
    new Set(scopedSubscriptions.map((subscription) => subscription.integrationId).filter(Boolean))
  );
  const subscriptionPlatformIds = Array.from(
    new Set(scopedSubscriptions.map((subscription) => subscription.platformId).filter(Boolean))
  );

  if (!integrationIds.length || !subscriptionPlatformIds.length) {
    return new Map(scopedSubscriptions.map((subscription) => [subscription.id, {}]));
  }

  const [latestInvoices, latestPaidInvoices, latestSuccessfulCharges] = await Promise.all([
    dbClient.$queryRaw`
      SELECT DISTINCT ON (i."subscriptionPlatformId")
        i."subscriptionPlatformId",
        i.status,
        COALESCE(i."platformCreatedAt", i."invoiceDate", i."periodStart", i."createdAt") AS "createdAt",
        i."periodStart",
        i."periodEnd"
      FROM "Invoice" i
      WHERE i."integrationId" IN (${Prisma.join(integrationIds)})
        AND i."subscriptionPlatformId" IN (${Prisma.join(subscriptionPlatformIds)})
        AND COALESCE(i."platformCreatedAt", i."invoiceDate", i."periodStart", i."createdAt") <= ${asOf}
        AND (
          i."billingReason" IS NULL
          OR i."billingReason" IN ('subscription_create', 'subscription_cycle', 'subscription_update')
        )
      ORDER BY
        i."subscriptionPlatformId",
        COALESCE(i."platformCreatedAt", i."invoiceDate", i."periodStart", i."createdAt") DESC,
        i."createdAt" DESC
    `,
    dbClient.$queryRaw`
      SELECT DISTINCT ON (i."subscriptionPlatformId")
        i."subscriptionPlatformId",
        COALESCE(i."paidAt", i."platformCreatedAt", i."invoiceDate", i."createdAt") AS "paidAt",
        i."periodEnd"
      FROM "Invoice" i
      WHERE i."integrationId" IN (${Prisma.join(integrationIds)})
        AND i."subscriptionPlatformId" IN (${Prisma.join(subscriptionPlatformIds)})
        AND i.status = 'paid'
        AND COALESCE(i."paidAt", i."platformCreatedAt", i."invoiceDate", i."createdAt") <= ${asOf}
        AND (
          i."billingReason" IS NULL
          OR i."billingReason" IN ('subscription_create', 'subscription_cycle', 'subscription_update')
        )
      ORDER BY
        i."subscriptionPlatformId",
        COALESCE(i."paidAt", i."platformCreatedAt", i."invoiceDate", i."createdAt") DESC,
        i."createdAt" DESC
    `,
    dbClient.$queryRaw`
      SELECT DISTINCT ON (ch."subscriptionPlatformId")
        ch."subscriptionPlatformId",
        ch."chargeDate",
        ch."periodEnd"
      FROM "Charge" ch
      WHERE ch."integrationId" IN (${Prisma.join(integrationIds)})
        AND ch."subscriptionPlatformId" IN (${Prisma.join(subscriptionPlatformIds)})
        AND ch.status = 'succeeded'
        AND ch."isRefund" = false
        AND ch."chargeDate" <= ${asOf}
      ORDER BY ch."subscriptionPlatformId", ch."chargeDate" DESC, ch."createdAt" DESC
    `,
  ]);

  const evidenceByPlatformId = new Map();

  for (const row of latestInvoices) {
    evidenceByPlatformId.set(row.subscriptionPlatformId, {
      ...(evidenceByPlatformId.get(row.subscriptionPlatformId) || {}),
      latestInvoiceStatus: row.status,
      latestInvoiceCreatedAt: row.createdAt,
      latestInvoicePeriodStart: row.periodStart,
      latestInvoicePeriodEnd: row.periodEnd,
    });
  }

  for (const row of latestPaidInvoices) {
    evidenceByPlatformId.set(row.subscriptionPlatformId, {
      ...(evidenceByPlatformId.get(row.subscriptionPlatformId) || {}),
      latestPaidInvoiceAt: row.paidAt,
      latestPaidInvoicePeriodEnd: row.periodEnd,
    });
  }

  for (const row of latestSuccessfulCharges) {
    evidenceByPlatformId.set(row.subscriptionPlatformId, {
      ...(evidenceByPlatformId.get(row.subscriptionPlatformId) || {}),
      latestSuccessfulChargeAt: row.chargeDate,
      latestSuccessfulChargePeriodEnd: row.periodEnd,
    });
  }

  return new Map(
    scopedSubscriptions.map((subscription) => [
      subscription.id,
      evidenceByPlatformId.get(subscription.platformId) || {},
    ])
  );
}

async function loadSubscriptionBillabilityMap(
  subscriptions,
  options = {}
) {
  const ledgerMrrMap = options.ledgerMrrMap || new Map();
  const statusMap = options.statusMap || new Map();
  const evidenceMap = await loadSubscriptionBillingEvidenceMap(subscriptions, options);

  const billabilityMap = new Map();
  for (const subscription of subscriptions || []) {
    const latestLedger = ledgerMrrMap.get(subscription.id);
    const ledgerMrr =
      typeof latestLedger === "number"
        ? latestLedger
        : Number(latestLedger?.newMrr || 0);
    const resolvedStatus = statusMap.get(subscription.id) || subscription.status;
    billabilityMap.set(
      subscription.id,
      resolveSubscriptionBillability(subscription, {
        asOf: options.asOf,
        resolvedStatus,
        ledgerMrr,
        evidence: evidenceMap.get(subscription.id) || {},
      })
    );
  }

  return billabilityMap;
}

module.exports = {
  LIVE_MRR_STATUSES,
  NON_PAYING_STATUSES,
  resolveSubscriptionBillability,
  loadSubscriptionBillingEvidenceMap,
  loadSubscriptionBillabilityMap,
};
