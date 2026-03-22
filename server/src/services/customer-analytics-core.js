"use strict";

const { Prisma } = require("@prisma/client");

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

function resolveCustomerStatusFlags(
  subscriptionRows,
  ledgerMrrMap,
  statusMap,
  billabilityMap = new Map()
) {
  const resolveStatusEntry = (value) =>
    typeof value === "string" ? value : value?.status || null;

  let totalMrr = 0;
  let payingSubscriptionCount = 0;
  let trialingSubscriptionCount = 0;
  let atRiskSubscriptionCount = 0;
  let subscriptionCount = 0;
  let hasLedgerGap = false;
  let hasBillingSuspended = false;
  let billingSuspendedSubscriptionCount = 0;

  let primaryPlanName = null;
  let primaryMrr = -1;

  for (const sub of subscriptionRows) {
    subscriptionCount++;

    const resolvedStatus = resolveStatusEntry(statusMap.get(sub.id)) || sub.status;
    const ledgerMrr = Math.max(0, Number(ledgerMrrMap.get(sub.id) || 0));
    const billability = billabilityMap.get(sub.id) || null;
    const countsTowardMrr = billability?.countsTowardMrr ?? (PAYING_STATUSES.has(resolvedStatus) && ledgerMrr > 0);
    totalMrr += countsTowardMrr ? ledgerMrr : 0;

    const isPayingByStatus = PAYING_STATUSES.has(resolvedStatus);
    if (isPayingByStatus && countsTowardMrr) {
      payingSubscriptionCount++;
      if (ledgerMrr <= 0) {
        hasLedgerGap = true;
      }
    } else if (billability?.hasBillingSuspended) {
      hasBillingSuspended = true;
      billingSuspendedSubscriptionCount++;
    }

    if (billability?.isAtRisk ?? resolvedStatus === "past_due") {
      atRiskSubscriptionCount++;
    }

    if (resolvedStatus === "trialing" && ledgerMrr <= 0) {
      trialingSubscriptionCount++;
    }

    if ((countsTowardMrr ? ledgerMrr : 0) > primaryMrr) {
      primaryMrr = ledgerMrr;
      primaryPlanName = sub.price?.product?.name || sub.price?.nickname || primaryPlanName;
    }
  }

  const isPaying = payingSubscriptionCount > 0;
  const isTrialing = !isPaying && trialingSubscriptionCount > 0;
  const isAtRisk = atRiskSubscriptionCount > 0;
  const status =
    isPaying || isTrialing
      ? "active"
      : hasBillingSuspended || hasLedgerGap
        ? "needs_review"
        : "churned";

  return {
    status,
    isPaying,
    isTrialing,
    isAtRisk,
    mrr: totalMrr,
    totalMrr,
    hasLedgerGap,
    hasBillingSuspended,
    billingSuspendedSubscriptionCount,
    hasStaleBilling: hasBillingSuspended,
    staleBillingSubscriptionCount: billingSuspendedSubscriptionCount,
    subscriptionCount,
    payingSubscriptionCount,
    trialingSubscriptionCount,
    atRiskSubscriptionCount,
    planName: primaryPlanName,
  };
}

module.exports = {
  ACTIVE_STATUSES,
  parseBooleanFilter,
  toFiniteNumber,
  toSafeInt,
  normalizeCustomerStateFilter,
  buildOrderBySql,
  buildWhereSql,
  sortCustomers,
  resolveCustomerStatusFlags,
};
