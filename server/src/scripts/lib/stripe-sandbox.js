const Stripe = require("stripe");

const DEFAULT_STRIPE_API_VERSION = "2023-10-16";
const RESETTABLE_SUBSCRIPTION_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "paused",
  "incomplete",
]);
const TERMINAL_SCHEDULE_STATUSES = new Set([
  "canceled",
  "completed",
  "released",
]);

function getSeedStripeAccessToken() {
  const accessToken =
    process.env.SEED_STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY;

  if (!accessToken) {
    throw new Error(
      "Missing Stripe key. Set SEED_STRIPE_SECRET_KEY or STRIPE_SECRET_KEY in server/.env"
    );
  }

  return accessToken;
}

function createSeedStripeClient(accessToken = getSeedStripeAccessToken()) {
  return new Stripe(accessToken, { apiVersion: DEFAULT_STRIPE_API_VERSION });
}

function calculateMonthlyMrrCents(
  amount,
  interval,
  intervalCount = 1,
  quantity = 1
) {
  const totalAmount = (amount || 0) * (quantity || 1);
  const intervalsPerMonth = {
    day: 30.44 / intervalCount,
    week: 4.35 / intervalCount,
    month: 1 / intervalCount,
    year: 1 / (12 * intervalCount),
  };

  const multiplier = intervalsPerMonth[interval] || 1;
  return Math.round(totalAmount * multiplier);
}

function calculateSubscriptionCurrentMrrCents(subscription) {
  let total = 0;

  for (const item of subscription.items?.data || []) {
    const recurring = item.price?.recurring;
    if (!recurring) continue;

    total += calculateMonthlyMrrCents(
      item.price?.unit_amount || 0,
      recurring.interval,
      recurring.interval_count || 1,
      item.quantity || 1
    );
  }

  return total;
}

async function paginate(listPage) {
  const data = [];
  let startingAfter = undefined;
  let hasMore = true;

  while (hasMore) {
    const page = await listPage(startingAfter);

    if (!page?.data?.length) {
      break;
    }

    data.push(...page.data);
    hasMore = page.has_more === true;
    startingAfter = hasMore ? page.data[page.data.length - 1].id : undefined;
  }

  return data;
}

async function listAllSubscriptions(stripe) {
  return paginate((startingAfter) =>
    stripe.subscriptions.list({
      limit: 100,
      status: "all",
      starting_after: startingAfter,
      expand: ["data.items.data.price"],
    })
  );
}

async function listAllCustomers(stripe) {
  return paginate((startingAfter) =>
    stripe.customers.list({
      limit: 100,
      starting_after: startingAfter,
    })
  );
}

async function listActiveProducts(stripe) {
  return paginate((startingAfter) =>
    stripe.products.list({
      limit: 100,
      active: true,
      starting_after: startingAfter,
    })
  );
}

async function listActivePrices(stripe) {
  return paginate((startingAfter) =>
    stripe.prices.list({
      limit: 100,
      active: true,
      starting_after: startingAfter,
    })
  );
}

async function listAllTestClocks(stripe) {
  return paginate((startingAfter) =>
    stripe.testHelpers.testClocks.list({
      limit: 100,
      starting_after: startingAfter,
    })
  );
}

async function listAllSubscriptionSchedules(stripe) {
  if (!stripe.subscriptionSchedules?.list) {
    return [];
  }

  return paginate((startingAfter) =>
    stripe.subscriptionSchedules.list({
      limit: 100,
      starting_after: startingAfter,
    })
  );
}

async function inspectStripeSandbox(stripe) {
  const [
    account,
    subscriptions,
    customers,
    activeProducts,
    activePrices,
    testClocks,
    schedules,
  ] = await Promise.all([
    stripe.accounts.retrieve(),
    listAllSubscriptions(stripe),
    listAllCustomers(stripe),
    listActiveProducts(stripe),
    listActivePrices(stripe),
    listAllTestClocks(stripe),
    listAllSubscriptionSchedules(stripe),
  ]);

  const subscriptionStatusCounts = {};
  let activeSubscriptionCount = 0;
  let activeCurrentMrrCents = 0;

  for (const subscription of subscriptions) {
    subscriptionStatusCounts[subscription.status] =
      (subscriptionStatusCounts[subscription.status] || 0) + 1;

    if (["active", "past_due"].includes(subscription.status)) {
      activeSubscriptionCount++;
      activeCurrentMrrCents += calculateSubscriptionCurrentMrrCents(subscription);
    }
  }

  return {
    accountId: account.id,
    customerCount: customers.length,
    activeProductCount: activeProducts.length,
    activePriceCount: activePrices.length,
    testClockCount: testClocks.length,
    subscriptionScheduleCount: schedules.length,
    totalSubscriptions: subscriptions.length,
    activeSubscriptionCount,
    historicalSubscriptionCount: subscriptions.length - activeSubscriptionCount,
    subscriptionStatusCounts,
    activeCurrentMrrCents,
  };
}

function formatStripeSandboxSummary(summary) {
  const statusSummary =
    Object.entries(summary.subscriptionStatusCounts)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([status, count]) => `${status}:${count}`)
      .join(", ") || "none";

  return [
    `account=${summary.accountId}`,
    `subscriptions=${summary.totalSubscriptions} [${statusSummary}]`,
    `current_mrr=$${(summary.activeCurrentMrrCents / 100).toFixed(2)}`,
    `customers=${summary.customerCount}`,
    `active_products=${summary.activeProductCount}`,
    `active_prices=${summary.activePriceCount}`,
    `test_clocks=${summary.testClockCount}`,
    `subscription_schedules=${summary.subscriptionScheduleCount}`,
  ].join(" | ");
}

function assertFreshStripeSandbox(summary, options = {}) {
  if (summary.totalSubscriptions === 0) {
    return;
  }

  const lines = [
    `Stripe account ${summary.accountId} already contains ${summary.totalSubscriptions} subscription records.`,
    "Stripe subscription history is immutable, so rerunning the seed in the same account will contaminate Dashboard analytics and MRR comparisons.",
    "Use a brand-new Stripe test account for deterministic seeding.",
  ];

  if (options.allowDirtyHint) {
    lines[2] =
      "Use a brand-new Stripe test account for deterministic seeding, or rerun with --allow-dirty if you explicitly accept a mixed-history sandbox.";
  }

  lines.push(`Current account summary: ${formatStripeSandboxSummary(summary)}`);

  const error = new Error(lines.join("\n"));
  error.code = "DIRTY_STRIPE_SANDBOX";
  throw error;
}

function buildSeedMetadata(seedRunId, extra = {}) {
  return {
    indiecator_seed_source: "hybrid",
    indiecator_seed_run_id: seedRunId,
    ...extra,
  };
}

async function runSequential(items, label, logger, operation) {
  const failures = [];

  if (items.length === 0) {
    logger.log(`[StripeReset] ${label}: nothing to do`);
    return { completed: 0, failures };
  }

  logger.log(`[StripeReset] ${label}: ${items.length} item(s)`);

  for (let index = 0; index < items.length; index++) {
    const item = items[index];

    try {
      await operation(item, index);
    } catch (error) {
      failures.push({
        id: item.id || `index_${index}`,
        message: error.message,
      });
    }

    if ((index + 1) % 25 === 0 || index === items.length - 1) {
      logger.log(
        `[StripeReset] ${label}: ${index + 1}/${items.length} processed`
      );
    }
  }

  return {
    completed: items.length - failures.length,
    failures,
  };
}

async function resetStripeSandbox(stripe, options = {}) {
  const dryRun = options.dryRun === true;
  const logger = options.logger || console;

  const [schedules, subscriptions, customers, activeProducts, activePrices, testClocks] =
    await Promise.all([
      listAllSubscriptionSchedules(stripe),
      listAllSubscriptions(stripe),
      listAllCustomers(stripe),
      listActiveProducts(stripe),
      listActivePrices(stripe),
      listAllTestClocks(stripe),
    ]);

  const cancelableSchedules = schedules.filter(
    (schedule) => !TERMINAL_SCHEDULE_STATUSES.has(schedule.status)
  );
  const cancelableSubscriptions = subscriptions.filter((subscription) =>
    RESETTABLE_SUBSCRIPTION_STATUSES.has(subscription.status)
  );

  const plan = {
    cancelableSchedules: cancelableSchedules.length,
    cancelableSubscriptions: cancelableSubscriptions.length,
    deletableCustomers: customers.length,
    archivableProducts: activeProducts.length,
    deactivatablePrices: activePrices.length,
    deletableTestClocks: testClocks.length,
    historicalSubscriptionsRemaining: subscriptions.length,
  };

  logger.log(
    `[StripeReset] Plan: ${JSON.stringify(plan)}`
  );

  if (dryRun) {
    return { plan, postSummary: null, results: null };
  }

  const scheduleResults = await runSequential(
    cancelableSchedules,
    "Canceling subscription schedules",
    logger,
    (schedule) => stripe.subscriptionSchedules.cancel(schedule.id)
  );

  const subscriptionResults = await runSequential(
    cancelableSubscriptions,
    "Canceling subscriptions",
    logger,
    (subscription) => stripe.subscriptions.cancel(subscription.id)
  );

  const customerResults = await runSequential(
    customers,
    "Deleting customers",
    logger,
    (customer) => stripe.customers.del(customer.id)
  );

  const priceResults = await runSequential(
    activePrices,
    "Deactivating active prices",
    logger,
    (price) => stripe.prices.update(price.id, { active: false })
  );

  const productResults = await runSequential(
    activeProducts,
    "Archiving active products",
    logger,
    (product) => stripe.products.update(product.id, { active: false })
  );

  const clockResults = await runSequential(
    testClocks,
    "Deleting test clocks",
    logger,
    (clock) => stripe.testHelpers.testClocks.del(clock.id)
  );

  const postSummary = await inspectStripeSandbox(stripe);

  return {
    plan,
    postSummary,
    results: {
      schedules: scheduleResults,
      subscriptions: subscriptionResults,
      customers: customerResults,
      prices: priceResults,
      products: productResults,
      testClocks: clockResults,
    },
  };
}

module.exports = {
  DEFAULT_STRIPE_API_VERSION,
  assertFreshStripeSandbox,
  buildSeedMetadata,
  createSeedStripeClient,
  formatStripeSandboxSummary,
  getSeedStripeAccessToken,
  inspectStripeSandbox,
  resetStripeSandbox,
};
