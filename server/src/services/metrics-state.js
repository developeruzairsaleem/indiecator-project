"use strict";

const { normalizeCurrency } = require("./currency");

function resolveSubscriptionStatusFallback(subscription, asOf) {
  if (subscription.endedAt && subscription.endedAt <= asOf) {
    return "canceled";
  }

  if (
    subscription.canceledAt &&
    subscription.canceledAt <= asOf &&
    subscription.status === "canceled"
  ) {
    return "canceled";
  }

  if (
    subscription.trialStart &&
    subscription.trialStart <= asOf &&
    (!subscription.trialEnd || subscription.trialEnd > asOf)
  ) {
    return "trialing";
  }

  if (
    subscription.trialEnd &&
    subscription.trialEnd <= asOf &&
    subscription.status === "trialing"
  ) {
    return "active";
  }

  return subscription.status;
}

function ensureMapValue(map, key, createValue) {
  if (!map.has(key)) {
    map.set(key, createValue());
  }
  return map.get(key);
}

function createStateBucket() {
  return {
    mrrByCurrency: new Map(),
    currencies: new Set(),
    payingSubscriptionIds: new Set(),
    payingCustomerIds: new Set(),
    trialingSubscriptionIds: new Set(),
    trialingCustomerIdsRaw: new Set(),
    atRiskSubscriptionIds: new Set(),
    atRiskCustomerIds: new Set(),
  };
}

function applySubscriptionToStateBucket(bucket, options = {}) {
  const {
    subscriptionId = null,
    customerId = null,
    status = "canceled",
    movementMrr = 0,
    currency = "USD",
    markAtRisk = status === "past_due",
  } = options;

  const normalizedCurrency = normalizeCurrency(currency, "USD");
  bucket.currencies.add(normalizedCurrency);

  const nonPayingStatuses = new Set([
    "canceled",
    "unpaid",
    "incomplete",
    "incomplete_expired",
    "paused",
  ]);

  if (markAtRisk) {
    if (subscriptionId) bucket.atRiskSubscriptionIds.add(subscriptionId);
    if (customerId) bucket.atRiskCustomerIds.add(customerId);
  }

  if (movementMrr > 0 && !nonPayingStatuses.has(status)) {
    bucket.mrrByCurrency.set(
      normalizedCurrency,
      (bucket.mrrByCurrency.get(normalizedCurrency) || 0) + Number(movementMrr || 0)
    );

    if (subscriptionId) bucket.payingSubscriptionIds.add(subscriptionId);
    if (customerId) bucket.payingCustomerIds.add(customerId);
  }

  if (status === "trialing" && subscriptionId && !bucket.payingSubscriptionIds.has(subscriptionId)) {
    bucket.trialingSubscriptionIds.add(subscriptionId);
    if (customerId) {
      bucket.trialingCustomerIdsRaw.add(customerId);
    }
  }
}

function finalizeStateBucket(bucket) {
  const trialingOnlyCustomerIds = new Set(
    [...bucket.trialingCustomerIdsRaw].filter(
      (customerId) => customerId && !bucket.payingCustomerIds.has(customerId)
    )
  );

  return {
    mrrByCurrency: bucket.mrrByCurrency,
    currencies: Array.from(bucket.currencies),
    payingCustomerIds: bucket.payingCustomerIds,
    trialingOnlyCustomerIds,
    atRiskCustomerIds: bucket.atRiskCustomerIds,
    activeCustomerIds: new Set([...bucket.payingCustomerIds, ...trialingOnlyCustomerIds]),
    activeSubscriptions: bucket.payingSubscriptionIds.size + bucket.trialingSubscriptionIds.size,
    payingSubscriptions: bucket.payingSubscriptionIds.size,
    trialingSubscriptions: bucket.trialingSubscriptionIds.size,
    atRiskSubscriptions: bucket.atRiskSubscriptionIds.size,
  };
}

function createRevenueBucket() {
  return {
    grossRevenue: 0,
    fees: 0,
    refunds: 0,
    netRevenue: 0,
  };
}

function createMovementBucket() {
  return {
    newMrr: 0,
    expansionMrr: 0,
    contractionMrr: 0,
    churnedMrr: 0,
    reactivationMrr: 0,
    billingSuspendedMrr: 0,
    billingResumedMrr: 0,
    newMrrNet: 0,
    expansionMrrNet: 0,
    contractionMrrNet: 0,
    churnedMrrNet: 0,
    reactivationMrrNet: 0,
    billingSuspendedMrrNet: 0,
    billingResumedMrrNet: 0,
    newCount: 0,
    expansionCount: 0,
    contractionCount: 0,
    churnCount: 0,
    reactivationCount: 0,
    billingSuspendedCount: 0,
    billingResumedCount: 0,
  };
}

function createPlanMovementBucket() {
  return {
    ...createMovementBucket(),
    expansionToMrr: 0,
    expansionFromMrr: 0,
    expansionToSubscriptions: 0,
    expansionFromSubscriptions: 0,
    contractionToMrr: 0,
    contractionFromMrr: 0,
    contractionToSubscriptions: 0,
    contractionFromSubscriptions: 0,
  };
}

function createPlanCountBucket() {
  return {
    newCustomerIds: new Set(),
    churnedCustomerIds: new Set(),
    newSubscriptions: 0,
    churnedSubscriptions: 0,
    expansionSubscriptions: 0,
    contractionSubscriptions: 0,
    reactivationSubscriptions: 0,
    expansionToSubscriptions: 0,
    expansionFromSubscriptions: 0,
    contractionToSubscriptions: 0,
    contractionFromSubscriptions: 0,
  };
}

function summarizePlanCountBucket(bucket = createPlanCountBucket()) {
  return {
    newCustomers: bucket.newCustomerIds.size,
    churnedCustomers: bucket.churnedCustomerIds.size,
    newSubscriptions: bucket.newSubscriptions,
    churnedSubscriptions: bucket.churnedSubscriptions,
    expansionSubscriptions: bucket.expansionSubscriptions,
    contractionSubscriptions: bucket.contractionSubscriptions,
    reactivationSubscriptions: bucket.reactivationSubscriptions,
    expansionToSubscriptions: bucket.expansionToSubscriptions,
    expansionFromSubscriptions: bucket.expansionFromSubscriptions,
    contractionToSubscriptions: bucket.contractionToSubscriptions,
    contractionFromSubscriptions: bucket.contractionFromSubscriptions,
  };
}

module.exports = {
  resolveSubscriptionStatusFallback,
  ensureMapValue,
  createStateBucket,
  applySubscriptionToStateBucket,
  finalizeStateBucket,
  createRevenueBucket,
  createMovementBucket,
  createPlanMovementBucket,
  createPlanCountBucket,
  summarizePlanCountBucket,
};
