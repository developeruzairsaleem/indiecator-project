/**
 * Apply a deterministic post-backfill mutation wave to a seeded Stripe sandbox.
 *
 * Why:
 * - The initial realistic seed is good for backfill because it creates real
 *   Stripe-side customers, subscriptions, invoices, and charges.
 * - Daily sync needs new changes after backfill. This script applies one
 *   deterministic "wave" of updates so the account evolves like a live SaaS.
 *
 * Usage:
 *   SEED_STRIPE_SECRET_KEY=sk_test_xxx node src/scripts/mutate-stripe-realistic-sandbox.js
 *   SEED_STRIPE_SECRET_KEY=sk_test_xxx node src/scripts/mutate-stripe-realistic-sandbox.js --run-id=realistic_seed_...
 */

require("dotenv").config();

const fs = require("fs");
const path = require("path");
const {
  buildSeedMetadata,
  createSeedStripeClient,
  formatStripeSandboxSummary,
  inspectStripeSandbox,
} = require("./lib/stripe-sandbox");

const stripe = createSeedStripeClient();
const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.split("=");
    return [key, value || "true"];
  })
);

const WAVE_ID = process.env.SEED_MUTATION_WAVE || args.get("--wave") || "post_backfill_1";

const NEW_CUSTOMERS = 5;
const EXPANSIONS = 6;
const CONTRACTIONS = 4;
const CHURNS = 3;
const REACTIVATIONS = 2;
const ADDONS = 2;
const REFUNDS = 2;

function log(phase, message) {
  console.log(`[${phase}] ${message}`);
}

async function listAll(listFn, params = {}) {
  const items = [];
  let startingAfter;

  do {
    const page = await listFn({
      limit: 100,
      ...params,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    items.push(...page.data);
    startingAfter = page.has_more ? page.data[page.data.length - 1].id : null;
  } while (startingAfter);

  return items;
}

async function ensureInvoicePaid(invoiceId) {
  if (!invoiceId) {
    return null;
  }

  let invoice = await stripe.invoices.retrieve(invoiceId, {
    expand: ["payment_intent"],
  });

  if (invoice.status === "paid") {
    return invoice;
  }

  if (
    invoice.collection_method === "charge_automatically" &&
    ["draft", "open"].includes(invoice.status)
  ) {
    invoice = await stripe.invoices.pay(invoice.id, {
      expand: ["payment_intent"],
    });
  }

  return invoice;
}

async function createPaymentMethod(token = "tok_visa") {
  return stripe.paymentMethods.create({
    type: "card",
    card: { token },
  });
}

async function createWaveCustomer(runId, profileIndex, companySuffix) {
  const paymentMethod = await createPaymentMethod();
  const customer = await stripe.customers.create({
    name: `Wave Customer ${profileIndex + 1}`,
    email: `wave.customer.${String(profileIndex + 1).padStart(3, "0")}@seeded-saas.test`,
    description: `Post-backfill wave ${WAVE_ID} billing account`,
    payment_method: paymentMethod.id,
    invoice_settings: {
      default_payment_method: paymentMethod.id,
    },
    metadata: buildSeedMetadata(runId, {
      indiecator_seed_entity: "customer",
      indiecator_seed_company: `Wave ${companySuffix}`,
      indiecator_seed_profile_index: String(profileIndex),
      indiecator_seed_scenario: "post_backfill_new",
      indiecator_mutation_wave_id: WAVE_ID,
    }),
  });

  return { customer, paymentMethod };
}

async function createSubscription(customerId, priceId, metadata = {}) {
  const subscription = await stripe.subscriptions.create({
    customer: customerId,
    items: [{ price: priceId }],
    metadata,
    expand: ["latest_invoice.payment_intent", "items.data.price"],
  });

  if (subscription.latest_invoice) {
    const invoiceId =
      typeof subscription.latest_invoice === "string"
        ? subscription.latest_invoice
        : subscription.latest_invoice.id;
    await ensureInvoicePaid(invoiceId);
  }

  return stripe.subscriptions.retrieve(subscription.id, {
    expand: ["latest_invoice.payment_intent", "items.data.price"],
  });
}

async function updateSubscriptionPrice(subscription, newPriceId, metadata = {}) {
  const existing = await stripe.subscriptions.retrieve(subscription.id, {
    expand: ["items.data.price"],
  });

  const updated = await stripe.subscriptions.update(existing.id, {
    items: [
      {
        id: existing.items.data[0].id,
        price: newPriceId,
        quantity: existing.items.data[0].quantity || 1,
      },
    ],
    billing_cycle_anchor: "now",
    proration_behavior: "none",
    metadata,
    expand: ["latest_invoice.payment_intent", "items.data.price"],
  });

  if (updated.latest_invoice) {
    const invoiceId =
      typeof updated.latest_invoice === "string"
        ? updated.latest_invoice
        : updated.latest_invoice.id;
    await ensureInvoicePaid(invoiceId);
  }

  return stripe.subscriptions.retrieve(updated.id, {
    expand: ["latest_invoice.payment_intent", "items.data.price"],
  });
}

async function cancelSubscription(subscription, metadata = {}) {
  return stripe.subscriptions.cancel(subscription.id, { metadata });
}

function byProfileIndex(a, b) {
  return Number(a.customer.metadata?.indiecator_seed_profile_index || 0) -
    Number(b.customer.metadata?.indiecator_seed_profile_index || 0);
}

function detectRunId(customers) {
  const explicitRunId = args.get("--run-id") || process.env.SEED_RUN_ID;
  if (explicitRunId) {
    return explicitRunId;
  }

  const runIds = new Set();
  for (const customer of customers) {
    const runId = customer.metadata?.indiecator_seed_run_id;
    if (runId) {
      runIds.add(runId);
    }
  }

  if (runIds.size !== 1) {
    throw new Error(
      `Expected exactly one seeded run id in Stripe. Found ${runIds.size}: ${Array.from(runIds).join(", ")}`
    );
  }

  return Array.from(runIds)[0];
}

function getPriceCatalog(prices, runId) {
  const catalog = {
    core: {},
    addons: {},
  };

  for (const price of prices) {
    if (price.metadata?.indiecator_seed_run_id !== runId) {
      continue;
    }

    const catalogType = price.metadata?.indiecator_seed_catalog_type;
    const catalogKey = price.metadata?.indiecator_seed_catalog_key;
    const interval = price.metadata?.indiecator_seed_interval || "month";

    if (!catalogType || !catalogKey) {
      continue;
    }

    const collection = catalog[catalogType];
    if (!collection[catalogKey]) {
      collection[catalogKey] = {};
    }

    collection[catalogKey][interval] = price;
  }

  return catalog;
}

function getPrimaryPrice(subscription) {
  return subscription.items.data[0]?.price || null;
}

function getCurrentTierKey(subscription) {
  const primary = getPrimaryPrice(subscription);
  return (
    subscription.metadata?.indiecator_seed_price_key ||
    primary?.metadata?.indiecator_seed_catalog_key ||
    null
  );
}

function getCurrentInterval(subscription) {
  const primary = getPrimaryPrice(subscription);
  return primary?.recurring?.interval || "month";
}

function getSubscriptionGroup(customer, subscriptions) {
  const active = subscriptions.find((subscription) =>
    ["active", "past_due"].includes(subscription.status)
  );

  return {
    customer,
    subscriptions,
    active,
    scenario: customer.metadata?.indiecator_seed_scenario || "unknown",
  };
}

function pickEntries(entries, count, predicate, usedCustomerIds) {
  const picked = [];

  for (const entry of entries) {
    if (picked.length >= count) {
      break;
    }

    if (usedCustomerIds.has(entry.customer.id)) {
      continue;
    }

    if (!predicate(entry)) {
      continue;
    }

    usedCustomerIds.add(entry.customer.id);
    picked.push(entry);
  }

  return picked;
}

async function main() {
  console.log("\n══════════════════════════════════════════════════");
  console.log("  STRIPE REALISTIC SANDBOX MUTATION WAVE");
  console.log("══════════════════════════════════════════════════\n");
  log("WAVE", `Wave ID: ${WAVE_ID}`);

  const [customers, subscriptions, prices, summary] = await Promise.all([
    listAll((params) => stripe.customers.list(params)),
    listAll((params) => stripe.subscriptions.list({ status: "all", ...params })),
    listAll((params) => stripe.prices.list({ active: true, ...params })),
    inspectStripeSandbox(stripe),
  ]);

  const runId = detectRunId(
    customers.filter((customer) => customer.metadata?.indiecator_seed_profile_index !== undefined)
  );
  const seededCustomers = customers.filter(
    (customer) => customer.metadata?.indiecator_seed_run_id === runId
  );
  const seededCustomerIds = new Set(seededCustomers.map((customer) => customer.id));
  const seededSubscriptions = subscriptions.filter(
    (subscription) =>
      subscription.metadata?.indiecator_seed_run_id === runId ||
      seededCustomerIds.has(subscription.customer)
  );

  const existingWaveObjects = seededCustomers.filter(
    (customer) => customer.metadata?.indiecator_mutation_wave_id === WAVE_ID
  );
  if (existingWaveObjects.length > 0) {
    throw new Error(
      `Wave ${WAVE_ID} already exists in Stripe metadata for run ${runId}. Refusing to apply it twice.`
    );
  }

  log("PREFLIGHT", formatStripeSandboxSummary(summary));
  log("PREFLIGHT", `Detected seed run ${runId}`);

  const catalog = getPriceCatalog(prices, runId);
  const subscriptionsByCustomer = new Map();
  for (const subscription of seededSubscriptions) {
    const customerId =
      typeof subscription.customer === "string"
        ? subscription.customer
        : subscription.customer.id;

    if (!subscriptionsByCustomer.has(customerId)) {
      subscriptionsByCustomer.set(customerId, []);
    }
    subscriptionsByCustomer.get(customerId).push(subscription);
  }

  const entries = seededCustomers
    .map((customer) =>
      getSubscriptionGroup(customer, subscriptionsByCustomer.get(customer.id) || [])
    )
    .sort(byProfileIndex);

  const usedCustomerIds = new Set();
  const actions = [];

  const expansionTargets = pickEntries(
    entries,
    EXPANSIONS,
    (entry) => {
      if (!entry.active || entry.scenario !== "baseline_active") {
        return false;
      }
      const key = getCurrentTierKey(entry.active);
      return ["starter", "pro", "business"].includes(key) && getCurrentInterval(entry.active) === "month";
    },
    usedCustomerIds
  );

  for (const entry of expansionTargets) {
    const currentKey = getCurrentTierKey(entry.active);
    const nextKey =
      currentKey === "starter"
        ? "pro"
        : currentKey === "pro"
          ? "business"
          : "enterprise";
    const updated = await updateSubscriptionPrice(entry.active, catalog.core[nextKey].month.id, {
      ...entry.active.metadata,
      indiecator_mutation_wave_id: WAVE_ID,
      indiecator_seed_scenario: "wave_expansion",
      indiecator_seed_step: "wave_upgrade",
      indiecator_seed_price_key: nextKey,
    });
    actions.push({
      type: "expansion",
      customerId: entry.customer.id,
      subscriptionId: updated.id,
      fromPriceKey: currentKey,
      toPriceKey: nextKey,
    });
  }

  const contractionTargets = pickEntries(
    entries,
    CONTRACTIONS,
    (entry) => {
      if (!entry.active || !["baseline_active", "expansion"].includes(entry.scenario)) {
        return false;
      }
      const key = getCurrentTierKey(entry.active);
      return ["pro", "business", "enterprise"].includes(key) && getCurrentInterval(entry.active) === "month";
    },
    usedCustomerIds
  );

  for (const entry of contractionTargets) {
    const currentKey = getCurrentTierKey(entry.active);
    const previousKey =
      currentKey === "enterprise"
        ? "business"
        : currentKey === "business"
          ? "pro"
          : "starter";
    const updated = await updateSubscriptionPrice(entry.active, catalog.core[previousKey].month.id, {
      ...entry.active.metadata,
      indiecator_mutation_wave_id: WAVE_ID,
      indiecator_seed_scenario: "wave_contraction",
      indiecator_seed_step: "wave_downgrade",
      indiecator_seed_price_key: previousKey,
    });
    actions.push({
      type: "contraction",
      customerId: entry.customer.id,
      subscriptionId: updated.id,
      fromPriceKey: currentKey,
      toPriceKey: previousKey,
    });
  }

  const churnTargets = pickEntries(
    entries,
    CHURNS,
    (entry) => entry.active && entry.scenario === "baseline_active",
    usedCustomerIds
  );

  for (const entry of churnTargets) {
    const canceled = await cancelSubscription(entry.active, {
      ...entry.active.metadata,
      indiecator_mutation_wave_id: WAVE_ID,
      indiecator_seed_scenario: "wave_churn",
      indiecator_seed_step: "wave_cancel",
    });
    actions.push({
      type: "churn",
      customerId: entry.customer.id,
      subscriptionId: canceled.id,
      finalStatus: canceled.status,
    });
  }

  const addonTargets = pickEntries(
    entries,
    ADDONS,
    (entry) => entry.active && entry.scenario === "baseline_active",
    usedCustomerIds
  );

  for (const entry of addonTargets) {
    const addonKey = actions.length % 2 === 0 ? "analytics" : "support";
    const addon = await createSubscription(
      entry.customer.id,
      catalog.addons[addonKey].month.id,
      buildSeedMetadata(runId, {
        indiecator_seed_entity: "subscription",
        indiecator_seed_scenario: "wave_addon",
        indiecator_seed_step: "wave_addon_create",
        indiecator_seed_price_key: addonKey,
        indiecator_seed_interval: "month",
        indiecator_mutation_wave_id: WAVE_ID,
      })
    );
    actions.push({
      type: "addon",
      customerId: entry.customer.id,
      subscriptionId: addon.id,
      addonKey,
    });
  }

  const reactivationTargets = entries
    .filter(
      (entry) =>
        entry.scenario === "churned" &&
        !entry.active &&
        !usedCustomerIds.has(entry.customer.id)
    )
    .slice(0, REACTIVATIONS);

  for (const entry of reactivationTargets) {
    usedCustomerIds.add(entry.customer.id);
    const subscription = await createSubscription(
      entry.customer.id,
      catalog.core.pro.month.id,
      buildSeedMetadata(runId, {
        indiecator_seed_entity: "subscription",
        indiecator_seed_scenario: "wave_reactivation",
        indiecator_seed_step: "wave_reactivate",
        indiecator_seed_price_key: "pro",
        indiecator_seed_interval: "month",
        indiecator_mutation_wave_id: WAVE_ID,
      })
    );
    await stripe.customers.update(entry.customer.id, {
      metadata: {
        ...entry.customer.metadata,
        indiecator_mutation_wave_id: WAVE_ID,
        indiecator_seed_scenario: "wave_reactivation_customer",
      },
    });
    actions.push({
      type: "reactivation",
      customerId: entry.customer.id,
      subscriptionId: subscription.id,
      priceKey: "pro",
    });
  }

  let nextProfileIndex =
    Math.max(
      ...seededCustomers.map((customer) =>
        Number(customer.metadata?.indiecator_seed_profile_index || 0)
      )
    ) + 1;

  for (let i = 0; i < NEW_CUSTOMERS; i++) {
    const { customer } = await createWaveCustomer(runId, nextProfileIndex, `New Logo ${i + 1}`);
    const planKey = i % 2 === 0 ? "starter" : "pro";
    const subscription = await createSubscription(
      customer.id,
      catalog.core[planKey].month.id,
      buildSeedMetadata(runId, {
        indiecator_seed_entity: "subscription",
        indiecator_seed_scenario: "wave_new",
        indiecator_seed_step: "wave_create",
        indiecator_seed_price_key: planKey,
        indiecator_seed_interval: "month",
        indiecator_mutation_wave_id: WAVE_ID,
      })
    );
    actions.push({
      type: "new_customer",
      customerId: customer.id,
      subscriptionId: subscription.id,
      priceKey: planKey,
    });
    nextProfileIndex += 1;
  }

  const refundableCharges = await listAll((params) => stripe.charges.list(params));
  const refundTargets = refundableCharges
    .filter(
      (charge) =>
        !charge.refunded &&
        charge.amount > 1500 &&
        charge.paid &&
        actions.some((action) => action.customerId === charge.customer)
    )
    .slice(0, REFUNDS);

  for (const charge of refundTargets) {
    const refund = await stripe.refunds.create({
      charge: charge.id,
      amount: Math.min(500, charge.amount),
      metadata: buildSeedMetadata(runId, {
        indiecator_seed_entity: "refund",
        indiecator_seed_scenario: "wave_refund",
        indiecator_mutation_wave_id: WAVE_ID,
      }),
    });
    actions.push({
      type: "refund",
      customerId: charge.customer,
      chargeId: charge.id,
      refundId: refund.id,
      refundAmount: refund.amount,
    });
  }

  const postSummary = await inspectStripeSandbox(stripe);
  const report = {
    runId,
    waveId: WAVE_ID,
    plannedCounts: {
      expansions: EXPANSIONS,
      contractions: CONTRACTIONS,
      churns: CHURNS,
      reactivations: REACTIVATIONS,
      addons: ADDONS,
      newCustomers: NEW_CUSTOMERS,
      refunds: REFUNDS,
    },
    actualCounts: actions.reduce((acc, action) => {
      acc[action.type] = (acc[action.type] || 0) + 1;
      return acc;
    }, {}),
    actions,
    preSummary: summary,
    postSummary,
  };

  const reportsDir = path.join(__dirname, "../../seed-reports");
  fs.mkdirSync(reportsDir, { recursive: true });
  const reportPath = path.join(reportsDir, `${runId}__${WAVE_ID}.json`);
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

  console.log("\n══════════════════════════════════════════════════");
  console.log("  STRIPE MUTATION WAVE COMPLETE");
  console.log("══════════════════════════════════════════════════");
  console.log(`  Run ID: ${runId}`);
  console.log(`  Wave ID: ${WAVE_ID}`);
  console.log(`  Actions: ${actions.length}`);
  console.log(`  Post-summary: ${formatStripeSandboxSummary(postSummary)}`);
  console.log(`  Report: ${reportPath}`);
  console.log("══════════════════════════════════════════════════\n");
}

main().catch((error) => {
  console.error("\n[FATAL]", error);
  process.exit(1);
});
