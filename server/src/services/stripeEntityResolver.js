/**
 * Shared Stripe entity hydration helpers used across backfill, daily sync,
 * and webhook invoice paths.
 */

const stripe = require("../lib/stripe");
const prisma = require("../lib/prisma");
const {
  recordSubscriptionStatusTransition,
  seedSubscriptionStatusHistory,
} = require("./subscriptionStatusHistory");

function toPlatformId(value) {
  if (!value) return null;
  if (typeof value === "object") return value.id || null;
  return value;
}

function isStripeResourceMissing(error) {
  if (!error) return false;
  return (
    error.code === "resource_missing" ||
    error?.raw?.code === "resource_missing" ||
    error?.message?.includes("No such customer") ||
    error?.message?.includes("No such subscription")
  );
}

function calculateMrr(amount, interval, intervalCount = 1, quantity = 1) {
  const totalAmount = amount * quantity;
  const intervalsPerMonth = {
    day: 30.44 / intervalCount,
    week: 4.35 / intervalCount,
    month: 1 / intervalCount,
    year: 1 / (12 * intervalCount),
  };

  const multiplier = intervalsPerMonth[interval] || 1;
  return Math.round(totalAmount * multiplier);
}

function isRecurringMrrItem(item) {
  return (
    !!item?.price?.recurring &&
    item.price.recurring.usage_type !== "metered"
  );
}

function isActiveMrrStatus(status) {
  return ["active", "past_due"].includes(status);
}

function resolveSubscriptionStatusEffectiveAt(stripeSub, status, fallback = null) {
  const toDate = (unixTs) => (unixTs ? new Date(unixTs * 1000) : null);
  if (!stripeSub) return fallback || new Date();

  if (status === "trialing") {
    return (
      toDate(stripeSub.trial_start) ||
      toDate(stripeSub.start_date) ||
      toDate(stripeSub.current_period_start) ||
      fallback ||
      new Date()
    );
  }

  if (status === "canceled") {
    return (
      toDate(stripeSub.ended_at) ||
      toDate(stripeSub.canceled_at) ||
      fallback ||
      new Date()
    );
  }

  if (status === "past_due") {
    return (
      toDate(stripeSub.current_period_start) ||
      toDate(stripeSub.current_period_end) ||
      fallback ||
      new Date()
    );
  }

  return (
    toDate(stripeSub.current_period_start) ||
    toDate(stripeSub.start_date) ||
    fallback ||
    new Date()
  );
}

function isCustomerStub(customer) {
  if (!customer) return false;
  return (
    !customer.email &&
    !customer.name &&
    !customer.country &&
    !customer.platformCreatedAt
  );
}

async function createCustomerSafely(data, dbClient) {
  try {
    const customer = await dbClient.customer.create({ data });
    return { customer, created: true };
  } catch (error) {
    if (error.code !== "P2002") throw error;
    const customer = await dbClient.customer.findUnique({
      where: {
        platformId_integrationId: {
          platformId: data.platformId,
          integrationId: data.integrationId,
        },
      },
    });
    return { customer, created: false };
  }
}

/**
 * Ensure local customer exists. Falls back to a stub for missing/deleted Stripe customers.
 */
async function ensureCustomer(
  integrationId,
  customerPlatformId,
  accessToken,
  options = {}
) {
  const dbClient = options.dbClient || prisma;
  const platformId = toPlatformId(customerPlatformId);

  if (!platformId) {
    return {
      customer: null,
      created: false,
      stubCreated: false,
      isStub: false,
      source: "missing_customer_id",
    };
  }

  let local = await dbClient.customer.findUnique({
    where: {
      platformId_integrationId: {
        platformId,
        integrationId,
      },
    },
  });

  if (local) {
    // Best-effort hydration when an existing local row is a stub.
    if (accessToken && isCustomerStub(local)) {
      try {
        const stripeCustomer = await stripe.customers.retrieve(platformId, {
          apiKey: accessToken,
        });

        if (!stripeCustomer?.deleted) {
          local = await dbClient.customer.update({
            where: { id: local.id },
            data: {
              email: stripeCustomer.email || null,
              name: stripeCustomer.name || null,
              country: stripeCustomer.address?.country || null,
              platformCreatedAt: stripeCustomer.created
                ? new Date(stripeCustomer.created * 1000)
                : local.platformCreatedAt,
            },
          });
        }
      } catch (error) {
        if (!isStripeResourceMissing(error)) {
          throw error;
        }
      }
    }

    return {
      customer: local,
      created: false,
      stubCreated: false,
      isStub: isCustomerStub(local),
      source: "local",
    };
  }

  if (accessToken) {
    try {
      const stripeCustomer = await stripe.customers.retrieve(platformId, {
        apiKey: accessToken,
      });

      if (!stripeCustomer?.deleted) {
        const created = await createCustomerSafely(
          {
            platformId,
            integrationId,
            email: stripeCustomer.email || null,
            name: stripeCustomer.name || null,
            country: stripeCustomer.address?.country || null,
            platformCreatedAt: stripeCustomer.created
              ? new Date(stripeCustomer.created * 1000)
              : null,
          },
          dbClient
        );

        return {
          customer: created.customer,
          created: created.created,
          stubCreated: false,
          isStub: false,
          source: "stripe",
        };
      }
    } catch (error) {
      if (!isStripeResourceMissing(error)) {
        throw error;
      }
    }
  }

  const stub = await createCustomerSafely(
    {
      platformId,
      integrationId,
      email: null,
      name: null,
      country: null,
      platformCreatedAt: null,
    },
    dbClient
  );

  return {
    customer: stub.customer,
    created: stub.created,
    stubCreated: stub.created,
    isStub: true,
    source: "stub",
  };
}

async function fetchStripeSubscription(subscriptionPlatformId, accessToken) {
  return stripe.subscriptions.retrieve(subscriptionPlatformId, {
    apiKey: accessToken,
    expand: ["items.data.price"],
  });
}

/**
 * Upsert local subscription from a Stripe subscription object.
 */
async function upsertSubscriptionFromStripe(
  stripeSub,
  integrationId,
  options = {}
) {
  const dbClient = options.dbClient || prisma;
  const accessToken = options.accessToken || null;
  const effectiveAt = options.effectiveAt || null;
  const statusSource = options.statusSource || "backfill";
  const sourcePlatformId = options.sourcePlatformId || null;
  const seedLifecycle = options.seedLifecycle || false;

  if (!stripeSub?.id) {
    return {
      subscription: null,
      created: false,
      customerStubCreated: false,
      usedStubCustomer: false,
      hardFailure: true,
      reason: "missing_subscription_id",
      statusHistoryRowsCreated: 0,
    };
  }

  const existingSubscription = await dbClient.subscription.findUnique({
    where: {
      platformId_integrationId: {
        platformId: stripeSub.id,
        integrationId,
      },
    },
    select: {
      id: true,
      status: true,
      pauseCollectionBehavior: true,
      pauseCollectionResumesAt: true,
    },
  });

  const customerResult = await ensureCustomer(
    integrationId,
    stripeSub.customer,
    accessToken,
    { dbClient }
  );

  if (!customerResult.customer) {
    return {
      subscription: null,
      created: false,
      customerStubCreated: false,
      usedStubCustomer: false,
      hardFailure: true,
      reason: "customer_unresolved",
      statusHistoryRowsCreated: 0,
    };
  }

  const recurringItems = (stripeSub.items?.data || []).filter(isRecurringMrrItem);

  if (recurringItems.length === 0) {
    return {
      subscription: null,
      created: false,
      customerStubCreated: customerResult.stubCreated,
      usedStubCustomer: customerResult.isStub,
      hardFailure: true,
      reason: "no_recurring_items",
      statusHistoryRowsCreated: 0,
    };
  }

  let totalMrr = 0;
  let primaryItem = recurringItems[0];
  let primaryItemMrr = 0;

  for (const item of recurringItems) {
    const amount = item.price?.unit_amount || 0;
    const interval = item.price?.recurring?.interval || "month";
    const intervalCount = item.price?.recurring?.interval_count || 1;
    const quantity = item.quantity || 1;
    const itemMrr = calculateMrr(amount, interval, intervalCount, quantity);

    totalMrr += itemMrr;
    if (itemMrr > primaryItemMrr) {
      primaryItem = item;
      primaryItemMrr = itemMrr;
    }
  }

  const amount = primaryItem.price?.unit_amount || 0;
  const interval = primaryItem.price?.recurring?.interval || "month";
  const intervalCount = primaryItem.price?.recurring?.interval_count || 1;
  const quantity = primaryItem.quantity || 1;
  const mrr = isActiveMrrStatus(stripeSub.status) ? totalMrr : 0;
  const pauseCollectionBehavior =
    stripeSub.pause_collection?.behavior || null;
  const pauseCollectionResumesAt = stripeSub.pause_collection?.resumes_at
    ? new Date(stripeSub.pause_collection.resumes_at * 1000)
    : null;
  const collectionMethod = stripeSub.collection_method || null;

  let priceId = null;
  const pricePlatformId = primaryItem.price?.id || null;
  if (pricePlatformId) {
    const price = await dbClient.price.findUnique({
      where: {
        platformId_integrationId: {
          platformId: pricePlatformId,
          integrationId,
        },
      },
      select: { id: true },
    });
    priceId = price?.id || null;
  }

  const subscription = await dbClient.subscription.upsert({
    where: {
      platformId_integrationId: {
        platformId: stripeSub.id,
        integrationId,
      },
    },
    update: {
      status: stripeSub.status,
      amount,
      currency: stripeSub.currency,
      interval,
      intervalCount,
      quantity,
      mrr,
      collectionMethod,
      pauseCollectionBehavior,
      pauseCollectionResumesAt,
      priceId,
      currentPeriodStart: stripeSub.current_period_start
        ? new Date(stripeSub.current_period_start * 1000)
        : null,
      currentPeriodEnd: stripeSub.current_period_end
        ? new Date(stripeSub.current_period_end * 1000)
        : null,
      canceledAt: stripeSub.canceled_at
        ? new Date(stripeSub.canceled_at * 1000)
        : null,
      endedAt: stripeSub.ended_at ? new Date(stripeSub.ended_at * 1000) : null,
      trialStart: stripeSub.trial_start
        ? new Date(stripeSub.trial_start * 1000)
        : null,
      trialEnd: stripeSub.trial_end ? new Date(stripeSub.trial_end * 1000) : null,
    },
    create: {
      platformId: stripeSub.id,
      integrationId,
      customerId: customerResult.customer.id,
      priceId,
      status: stripeSub.status,
      amount,
      currency: stripeSub.currency,
      interval,
      intervalCount,
      quantity,
      mrr,
      collectionMethod,
      pauseCollectionBehavior,
      pauseCollectionResumesAt,
      currentPeriodStart: stripeSub.current_period_start
        ? new Date(stripeSub.current_period_start * 1000)
        : null,
      currentPeriodEnd: stripeSub.current_period_end
        ? new Date(stripeSub.current_period_end * 1000)
        : null,
      startedAt: stripeSub.start_date
        ? new Date(stripeSub.start_date * 1000)
        : new Date(),
      canceledAt: stripeSub.canceled_at
        ? new Date(stripeSub.canceled_at * 1000)
        : null,
      endedAt: stripeSub.ended_at ? new Date(stripeSub.ended_at * 1000) : null,
      trialStart: stripeSub.trial_start
        ? new Date(stripeSub.trial_start * 1000)
        : null,
      trialEnd: stripeSub.trial_end
        ? new Date(stripeSub.trial_end * 1000)
        : null,
    },
  });

  let statusHistoryRowsCreated = 0;
  if (seedLifecycle) {
    statusHistoryRowsCreated = await seedSubscriptionStatusHistory(subscription, {
      dbClient,
      source: statusSource,
      sourceId: sourcePlatformId,
    });
  } else if (
    !existingSubscription ||
    existingSubscription.status !== subscription.status ||
    (existingSubscription.pauseCollectionBehavior || null) !==
      (subscription.pauseCollectionBehavior || null) ||
    (existingSubscription.pauseCollectionResumesAt?.getTime() || null) !==
      (subscription.pauseCollectionResumesAt?.getTime() || null)
  ) {
    const statusRow = await recordSubscriptionStatusTransition({
      subscriptionId: subscription.id,
      integrationId,
      status: subscription.status,
      pauseCollectionBehavior: subscription.pauseCollectionBehavior,
      pauseCollectionResumesAt: subscription.pauseCollectionResumesAt,
      effectiveAt: resolveSubscriptionStatusEffectiveAt(
        stripeSub,
        subscription.status,
        effectiveAt
      ),
      source: statusSource,
      sourceId: sourcePlatformId,
      dbClient,
    });

    if (statusRow) {
      statusHistoryRowsCreated = 1;
    }
  }

  return {
    subscription,
    created: !existingSubscription,
    customerStubCreated: customerResult.stubCreated,
    usedStubCustomer: customerResult.isStub,
    hardFailure: false,
    reason: null,
    statusHistoryRowsCreated,
  };
}

/**
 * Ensure local subscription exists. Creates/upserts from Stripe as needed.
 */
async function ensureSubscription(
  integrationId,
  subscriptionPlatformId,
  accessToken,
  stripeSubscriptionHint = null,
  options = {}
) {
  const dbClient = options.dbClient || prisma;
  const forceRefresh = options.forceRefresh || false;

  if (!subscriptionPlatformId) {
    return {
      subscription: null,
      created: false,
      customerStubCreated: false,
      usedStubCustomer: false,
      hardFailure: true,
      reason: "missing_subscription_id",
      statusHistoryRowsCreated: 0,
    };
  }

  const existing = await dbClient.subscription.findUnique({
    where: {
      platformId_integrationId: {
        platformId: subscriptionPlatformId,
        integrationId,
      },
    },
  });

  if (existing && !forceRefresh) {
    return {
      subscription: existing,
      created: false,
      customerStubCreated: false,
      usedStubCustomer: false,
      hardFailure: false,
      reason: null,
      statusHistoryRowsCreated: 0,
    };
  }

  let stripeSub =
    stripeSubscriptionHint && typeof stripeSubscriptionHint === "object"
      ? stripeSubscriptionHint
      : null;

  const needsFullFetch =
    !stripeSub ||
    !Array.isArray(stripeSub.items?.data) ||
    stripeSub.items.data.length === 0;

  if (needsFullFetch) {
    if (!accessToken) {
      return {
        subscription: existing || null,
        created: false,
        customerStubCreated: false,
        usedStubCustomer: false,
        hardFailure: !existing,
        reason: "missing_access_token",
        statusHistoryRowsCreated: 0,
      };
    }

    try {
      stripeSub = await fetchStripeSubscription(
        subscriptionPlatformId,
        accessToken
      );
    } catch (error) {
      if (isStripeResourceMissing(error)) {
        return {
          subscription: null,
          created: false,
          customerStubCreated: false,
          usedStubCustomer: false,
          hardFailure: true,
          reason: "resource_missing",
          statusHistoryRowsCreated: 0,
        };
      }
      throw error;
    }
  }

  const result = await upsertSubscriptionFromStripe(stripeSub, integrationId, {
    dbClient,
    accessToken,
    effectiveAt: options.effectiveAt || null,
    statusSource: options.statusSource || "backfill",
    sourcePlatformId: options.sourcePlatformId || null,
    seedLifecycle: options.seedLifecycle || false,
  });

  if (
    result.reason === "no_recurring_items" &&
    accessToken &&
    stripeSub?.id &&
    stripeSub === stripeSubscriptionHint
  ) {
    try {
      const fullSub = await fetchStripeSubscription(stripeSub.id, accessToken);
      return upsertSubscriptionFromStripe(fullSub, integrationId, {
        dbClient,
        accessToken,
      });
    } catch (error) {
      if (isStripeResourceMissing(error)) {
        return {
          subscription: null,
          created: false,
          customerStubCreated: false,
          usedStubCustomer: false,
          hardFailure: true,
          reason: "resource_missing",
          statusHistoryRowsCreated: 0,
        };
      }
      throw error;
    }
  }

  return result;
}

module.exports = {
  ensureCustomer,
  ensureSubscription,
  upsertSubscriptionFromStripe,
  isActiveMrrStatus,
  calculateMrr,
  isRecurringMrrItem,
};
