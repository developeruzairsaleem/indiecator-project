"use strict";

const { Prisma } = require("@prisma/client");
const prisma = require("../lib/prisma");

const LIVE_MRR_STATUSES = new Set(["active", "past_due"]);
const NON_PAYING_STATUSES = new Set([
  "canceled",
  "unpaid",
  "incomplete",
  "incomplete_expired",
  "paused",
]);
const BILLING_SUSPENDED_PAUSE_BEHAVIORS = new Set(["keep_as_draft"]);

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

function resolveLatestCoverageEnd(evidence = {}) {
  return maxDate(
    evidence.latestSuccessfulChargePeriodEnd,
    evidence.latestPaidInvoicePeriodEnd,
    evidence.latestSuccessfulChargeAt,
    evidence.latestPaidInvoiceAt
  );
}

function normalizePauseCollectionBehavior(value) {
  if (!value) return null;
  return String(value).toLowerCase();
}

function resolveStatusValue(stateLike, fallback) {
  if (typeof stateLike === "string") return stateLike;
  if (stateLike && typeof stateLike === "object" && stateLike.status) {
    return stateLike.status;
  }
  return fallback;
}

function resolvePauseBehaviorValue(stateLike, subscription) {
  if (stateLike && typeof stateLike === "object" && stateLike.pauseCollectionBehavior !== undefined) {
    return normalizePauseCollectionBehavior(stateLike.pauseCollectionBehavior);
  }
  return normalizePauseCollectionBehavior(subscription.pauseCollectionBehavior);
}

function resolvePauseResumeValue(stateLike, subscription) {
  if (stateLike && typeof stateLike === "object" && stateLike.pauseCollectionResumesAt !== undefined) {
    return toValidDate(stateLike.pauseCollectionResumesAt);
  }
  return toValidDate(subscription.pauseCollectionResumesAt);
}

function resolveSubscriptionBillability(subscription, options = {}) {
  const stateLike = options.state || null;
  const resolvedStatus = String(
    resolveStatusValue(
      options.resolvedStatus !== undefined ? options.resolvedStatus : stateLike,
      subscription.status || "canceled"
    )
  ).toLowerCase();
  const ledgerMrr = Math.max(0, Number(options.ledgerMrr || 0));
  const evidence = options.evidence || {};
  const pauseCollectionBehavior = resolvePauseBehaviorValue(stateLike, subscription);
  const pauseCollectionResumesAt = resolvePauseResumeValue(stateLike, subscription);
  const latestCoverageEnd = resolveLatestCoverageEnd(evidence);
  const latestInvoiceStatus =
    String(evidence.latestInvoiceStatus || "").toLowerCase() || null;
  const hasBillingSuspended =
    BILLING_SUSPENDED_PAUSE_BEHAVIORS.has(pauseCollectionBehavior);

  if (resolvedStatus === "trialing") {
    return {
      countsTowardMrr: false,
      isAtRisk: false,
      hasBillingSuspended: false,
      hasStaleBilling: false,
      billingState: "trialing",
      ledgerMrr,
      resolvedStatus,
      pauseCollectionBehavior,
      pauseCollectionResumesAt,
      latestInvoiceStatus,
      latestCoverageEnd,
    };
  }

  if (resolvedStatus === "paused") {
    return {
      countsTowardMrr: false,
      isAtRisk: false,
      hasBillingSuspended: false,
      hasStaleBilling: false,
      billingState: "paused",
      ledgerMrr,
      resolvedStatus,
      pauseCollectionBehavior,
      pauseCollectionResumesAt,
      latestInvoiceStatus,
      latestCoverageEnd,
    };
  }

  if (NON_PAYING_STATUSES.has(resolvedStatus)) {
    return {
      countsTowardMrr: false,
      isAtRisk: false,
      hasBillingSuspended: false,
      hasStaleBilling: false,
      billingState: "non_paying",
      ledgerMrr,
      resolvedStatus,
      pauseCollectionBehavior,
      pauseCollectionResumesAt,
      latestInvoiceStatus,
      latestCoverageEnd,
    };
  }

  if (!LIVE_MRR_STATUSES.has(resolvedStatus)) {
    return {
      countsTowardMrr: false,
      isAtRisk: false,
      hasBillingSuspended: false,
      hasStaleBilling: false,
      billingState: "unknown_status",
      ledgerMrr,
      resolvedStatus,
      pauseCollectionBehavior,
      pauseCollectionResumesAt,
      latestInvoiceStatus,
      latestCoverageEnd,
    };
  }

  if (hasBillingSuspended) {
    return {
      countsTowardMrr: false,
      isAtRisk: false,
      hasBillingSuspended: true,
      hasStaleBilling: true,
      billingState: "billing_suspended",
      ledgerMrr,
      resolvedStatus,
      pauseCollectionBehavior,
      pauseCollectionResumesAt,
      latestInvoiceStatus,
      latestCoverageEnd,
    };
  }

  if (ledgerMrr <= 0) {
    return {
      countsTowardMrr: false,
      isAtRisk: resolvedStatus === "past_due",
      hasBillingSuspended: false,
      hasStaleBilling: false,
      billingState: "awaiting_commit",
      ledgerMrr,
      resolvedStatus,
      pauseCollectionBehavior,
      pauseCollectionResumesAt,
      latestInvoiceStatus,
      latestCoverageEnd,
    };
  }

  return {
    countsTowardMrr: true,
    isAtRisk: resolvedStatus === "past_due",
    hasBillingSuspended: false,
    hasStaleBilling: false,
    billingState: resolvedStatus === "past_due" ? "at_risk" : "billable",
    ledgerMrr,
    resolvedStatus,
    pauseCollectionBehavior,
    pauseCollectionResumesAt,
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
    const state = statusMap.get(subscription.id) || null;
    billabilityMap.set(
      subscription.id,
      resolveSubscriptionBillability(subscription, {
        asOf: options.asOf,
        state,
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
