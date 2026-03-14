/**
 * Seed a fresh Stripe test account with realistic SaaS billing data that lives
 * entirely in Stripe.
 *
 * This script is intentionally Stripe-only:
 * - Creates real customers, products, prices, subscriptions, invoices, charges
 * - Does not seed the local DB
 * - Refuses to run on accounts that already contain subscription history
 *
 * Why:
 * - Backfill and daily sync must later read real Stripe objects
 * - Stripe subscription history is immutable, so reruns in the same account
 *   permanently contaminate analytics
 *
 * Usage:
 *   SEED_STRIPE_SECRET_KEY=sk_test_xxx node src/scripts/seed-stripe-realistic-sandbox.js
 */

require("dotenv").config();

const fs = require("fs");
const path = require("path");
const {
  assertFreshStripeSandbox,
  buildSeedMetadata,
  createSeedStripeClient,
  formatStripeSandboxSummary,
  inspectStripeSandbox,
  resetStripeSandbox,
} = require("./lib/stripe-sandbox");

const args = new Set(process.argv.slice(2));
const RUN_ID =
  process.env.SEED_RUN_ID ||
  `realistic_seed_${new Date()
    .toISOString()
    .replace(/[-:.TZ]/g, "")
    .slice(0, 14)}`;
const RNG_SEED = Number(process.env.REALISTIC_STRIPE_SEED || 20260310);
const stripe = createSeedStripeClient();

if (args.has("--help")) {
  console.log(
    [
      "Usage:",
      "  SEED_STRIPE_SECRET_KEY=sk_test_xxx node src/scripts/seed-stripe-realistic-sandbox.js",
      "",
      "Notes:",
      "  - Aborts if the Stripe account already has subscription history",
      "  - Safe reruns require a brand-new Stripe test account",
    ].join("\n")
  );
  process.exit(0);
}

const FIRST_NAMES = [
  "Ava",
  "Liam",
  "Sophia",
  "Noah",
  "Emma",
  "Oliver",
  "Isabella",
  "Elijah",
  "Mia",
  "Lucas",
  "Amelia",
  "Mason",
  "Harper",
  "Ethan",
  "Evelyn",
  "James",
  "Abigail",
  "Benjamin",
  "Ella",
  "Henry",
  "Scarlett",
  "Jack",
  "Grace",
  "Owen",
  "Chloe",
  "Leo",
  "Luna",
  "Sebastian",
  "Nora",
  "Julian",
];

const LAST_NAMES = [
  "Reed",
  "Carter",
  "Nguyen",
  "Patel",
  "Sullivan",
  "Kim",
  "Lopez",
  "Wright",
  "Turner",
  "Bennett",
  "Scott",
  "Hill",
  "Morgan",
  "Diaz",
  "Brooks",
  "Parker",
  "Murphy",
  "Powell",
  "Ward",
  "Ross",
  "Coleman",
  "Howard",
  "Price",
  "Gray",
  "Richardson",
  "Watson",
  "Bailey",
  "Foster",
  "Hayes",
  "Bryant",
];

const COMPANY_PREFIXES = [
  "North",
  "Bright",
  "Summit",
  "Clear",
  "Signal",
  "River",
  "Atlas",
  "Cobalt",
  "Prime",
  "Modern",
  "Launch",
  "Forge",
  "Beacon",
  "Nimbus",
  "Vertex",
  "Pioneer",
  "Harbor",
  "Metric",
  "Crescent",
  "Pulse",
];

const COMPANY_SUFFIXES = [
  "Labs",
  "Cloud",
  "Works",
  "Stack",
  "Systems",
  "Metrics",
  "Software",
  "Commerce",
  "Analytics",
  "Studio",
  "Flow",
  "Platform",
  "Sync",
  "Data",
  "Ops",
];

const EMAIL_DOMAINS = [
  "seeded-saas.test",
  "sandbox-biz.test",
  "billing-labs.test",
  "growth-stack.test",
  "metrics-cloud.test",
];

const CATALOG = {
  core: [
    { key: "starter", name: "Starter", monthly: 2900, annual: 27840 },
    { key: "pro", name: "Professional", monthly: 7900, annual: 75840 },
    { key: "business", name: "Business", monthly: 19900, annual: 190080 },
    { key: "enterprise", name: "Enterprise", monthly: 49900, annual: 479040 },
  ],
  addons: [
    { key: "analytics", name: "Analytics Add-on", monthly: 1500 },
    { key: "support", name: "Priority Support", monthly: 4900 },
  ],
};

const COHORTS = [
  { key: "baseline_active", count: 56 },
  { key: "expansion", count: 12 },
  { key: "contraction", count: 8 },
  { key: "churned", count: 10 },
  { key: "reactivated", count: 8 },
  { key: "multi_subscription", count: 8 },
  { key: "trialing", count: 5 },
  { key: "incomplete", count: 3 },
];

function mulberry32(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(RNG_SEED);

function log(phase, message) {
  console.log(`[${phase}] ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomInt(min, max) {
  return Math.floor(random() * (max - min + 1)) + min;
}

function choose(items) {
  return items[randomInt(0, items.length - 1)];
}

function pickCoreTier(minIndex = 0, maxIndex = CATALOG.core.length - 1) {
  return CATALOG.core[randomInt(minIndex, maxIndex)];
}

function makeProfile(index) {
  const first = FIRST_NAMES[index % FIRST_NAMES.length];
  const last = LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length];
  const company =
    `${COMPANY_PREFIXES[index % COMPANY_PREFIXES.length]} ` +
    `${COMPANY_SUFFIXES[Math.floor(index / COMPANY_PREFIXES.length) % COMPANY_SUFFIXES.length]}`;
  const emailDomain = EMAIL_DOMAINS[index % EMAIL_DOMAINS.length];
  const slug = `${first}.${last}.${String(index + 1).padStart(3, "0")}`
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, "");

  return {
    name: `${first} ${last}`,
    email: `${slug}@${emailDomain}`,
    company,
  };
}

function scenarioMetadata(seedScenario, extra = {}) {
  return buildSeedMetadata(RUN_ID, {
    indiecator_seed_entity: "subscription",
    indiecator_seed_scenario: seedScenario,
    ...extra,
  });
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

async function createCustomer(profile, options = {}) {
  const customerPayload = {
    name: profile.name,
    email: profile.email,
    description: `${profile.company} billing account`,
    metadata: buildSeedMetadata(RUN_ID, {
      indiecator_seed_entity: "customer",
      indiecator_seed_company: profile.company,
      indiecator_seed_profile_index: String(options.profileIndex),
      indiecator_seed_scenario: options.scenario,
    }),
  };

  let paymentMethod = null;

  if (options.attachPaymentMethod !== false) {
    paymentMethod = await createPaymentMethod(options.paymentToken || "tok_visa");
    customerPayload.payment_method = paymentMethod.id;
    customerPayload.invoice_settings = {
      default_payment_method: paymentMethod.id,
    };
  }

  const customer = await stripe.customers.create(customerPayload);

  return { customer, paymentMethod };
}

async function createSubscription(customerId, priceId, options = {}) {
  const payload = {
    customer: customerId,
    items: [{ price: priceId, quantity: options.quantity || 1 }],
    metadata: scenarioMetadata(options.scenario, {
      indiecator_seed_step: options.step || "initial",
      indiecator_seed_interval: options.interval || "month",
      indiecator_seed_price_key: options.priceKey || "",
    }),
    expand: ["latest_invoice.payment_intent", "items.data.price"],
  };

  if (options.paymentBehavior) {
    payload.payment_behavior = options.paymentBehavior;
  }

  if (options.trialPeriodDays) {
    payload.trial_period_days = options.trialPeriodDays;
  }

  const subscription = await stripe.subscriptions.create(payload);

  if (options.expectPaidInvoice !== false && subscription.latest_invoice) {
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

async function updateSubscriptionPrice(subscriptionId, newPriceId, options = {}) {
  const existing = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["items.data.price"],
  });

  const updated = await stripe.subscriptions.update(subscriptionId, {
    items: [
      {
        id: existing.items.data[0].id,
        price: newPriceId,
        quantity: options.quantity || existing.items.data[0].quantity || 1,
      },
    ],
    billing_cycle_anchor: "now",
    proration_behavior: "none",
    metadata: scenarioMetadata(options.scenario, {
      indiecator_seed_step: options.step || "updated",
      indiecator_seed_price_key: options.priceKey || "",
    }),
    expand: ["latest_invoice.payment_intent", "items.data.price"],
  });

  if (updated.latest_invoice) {
    const invoiceId =
      typeof updated.latest_invoice === "string"
        ? updated.latest_invoice
        : updated.latest_invoice.id;
    await ensureInvoicePaid(invoiceId);
  }

  return stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["latest_invoice.payment_intent", "items.data.price"],
  });
}

async function cancelSubscription(subscriptionId) {
  return stripe.subscriptions.cancel(subscriptionId);
}

async function createCatalog() {
  const catalog = {
    core: {},
    addons: {},
  };

  for (const tier of CATALOG.core) {
    const product = await stripe.products.create({
      name: tier.name,
      description: `${tier.name} plan for SaaS companies`,
      metadata: buildSeedMetadata(RUN_ID, {
        indiecator_seed_entity: "product",
        indiecator_seed_catalog_type: "core",
        indiecator_seed_catalog_key: tier.key,
      }),
    });

    const monthlyPrice = await stripe.prices.create({
      product: product.id,
      unit_amount: tier.monthly,
      currency: "usd",
      recurring: { interval: "month" },
      nickname: `${tier.name} Monthly`,
      metadata: buildSeedMetadata(RUN_ID, {
        indiecator_seed_entity: "price",
        indiecator_seed_catalog_type: "core",
        indiecator_seed_catalog_key: tier.key,
        indiecator_seed_interval: "month",
      }),
    });

    const annualPrice = await stripe.prices.create({
      product: product.id,
      unit_amount: tier.annual,
      currency: "usd",
      recurring: { interval: "year" },
      nickname: `${tier.name} Annual`,
      metadata: buildSeedMetadata(RUN_ID, {
        indiecator_seed_entity: "price",
        indiecator_seed_catalog_type: "core",
        indiecator_seed_catalog_key: tier.key,
        indiecator_seed_interval: "year",
      }),
    });

    catalog.core[tier.key] = {
      product,
      monthlyPrice,
      annualPrice,
      config: tier,
    };
  }

  for (const addon of CATALOG.addons) {
    const product = await stripe.products.create({
      name: addon.name,
      description: `${addon.name} for paying customers`,
      metadata: buildSeedMetadata(RUN_ID, {
        indiecator_seed_entity: "product",
        indiecator_seed_catalog_type: "addon",
        indiecator_seed_catalog_key: addon.key,
      }),
    });

    const monthlyPrice = await stripe.prices.create({
      product: product.id,
      unit_amount: addon.monthly,
      currency: "usd",
      recurring: { interval: "month" },
      nickname: `${addon.name} Monthly`,
      metadata: buildSeedMetadata(RUN_ID, {
        indiecator_seed_entity: "price",
        indiecator_seed_catalog_type: "addon",
        indiecator_seed_catalog_key: addon.key,
        indiecator_seed_interval: "month",
      }),
    });

    catalog.addons[addon.key] = {
      product,
      monthlyPrice,
      config: addon,
    };
  }

  return catalog;
}

function chooseInterval() {
  return random() < 0.24 ? "year" : "month";
}

function chooseQuantity(coreKey) {
  if (coreKey === "starter") return random() < 0.75 ? 1 : 2;
  if (coreKey === "pro") return random() < 0.55 ? 1 : 2;
  if (coreKey === "business") return random() < 0.45 ? 1 : 3;
  if (coreKey === "enterprise") return random() < 0.55 ? 1 : randomInt(2, 4);
  return 1;
}

function priceForTier(catalog, tier, interval) {
  return interval === "year"
    ? catalog.core[tier.key].annualPrice
    : catalog.core[tier.key].monthlyPrice;
}

async function createBaselineCustomer(catalog, profile, profileIndex) {
  const tier = pickCoreTier(0, 3);
  const interval = chooseInterval();
  const quantity = chooseQuantity(tier.key);
  const { customer } = await createCustomer(profile, {
    profileIndex,
    scenario: "baseline_active",
  });
  const subscription = await createSubscription(
    customer.id,
    priceForTier(catalog, tier, interval).id,
    {
      scenario: "baseline_active",
      step: "initial",
      interval,
      quantity,
      priceKey: tier.key,
    }
  );

  return {
    customerId: customer.id,
    customerEmail: profile.email,
    subscriptions: [subscription.id],
    scenario: "baseline_active",
  };
}

async function createExpansionCustomer(catalog, profile, profileIndex) {
  const startTier = pickCoreTier(0, 2);
  const nextTier = CATALOG.core[CATALOG.core.findIndex((tier) => tier.key === startTier.key) + 1];
  const quantity = chooseQuantity(startTier.key);
  const { customer } = await createCustomer(profile, {
    profileIndex,
    scenario: "expansion",
  });
  const subscription = await createSubscription(
    customer.id,
    catalog.core[startTier.key].monthlyPrice.id,
    {
      scenario: "expansion",
      step: "initial",
      interval: "month",
      quantity,
      priceKey: startTier.key,
    }
  );

  const updated = await updateSubscriptionPrice(
    subscription.id,
    catalog.core[nextTier.key].monthlyPrice.id,
    {
      scenario: "expansion",
      step: "upgrade",
      quantity,
      priceKey: nextTier.key,
    }
  );

  return {
    customerId: customer.id,
    customerEmail: profile.email,
    subscriptions: [updated.id],
    scenario: "expansion",
  };
}

async function createContractionCustomer(catalog, profile, profileIndex) {
  const startTier = pickCoreTier(1, 3);
  const previousTier =
    CATALOG.core[CATALOG.core.findIndex((tier) => tier.key === startTier.key) - 1];
  const quantity = chooseQuantity(startTier.key);
  const { customer } = await createCustomer(profile, {
    profileIndex,
    scenario: "contraction",
  });
  const subscription = await createSubscription(
    customer.id,
    catalog.core[startTier.key].monthlyPrice.id,
    {
      scenario: "contraction",
      step: "initial",
      interval: "month",
      quantity,
      priceKey: startTier.key,
    }
  );

  const updated = await updateSubscriptionPrice(
    subscription.id,
    catalog.core[previousTier.key].monthlyPrice.id,
    {
      scenario: "contraction",
      step: "downgrade",
      quantity,
      priceKey: previousTier.key,
    }
  );

  return {
    customerId: customer.id,
    customerEmail: profile.email,
    subscriptions: [updated.id],
    scenario: "contraction",
  };
}

async function createChurnedCustomer(catalog, profile, profileIndex) {
  const tier = pickCoreTier(0, 2);
  const { customer } = await createCustomer(profile, {
    profileIndex,
    scenario: "churned",
  });
  const subscription = await createSubscription(
    customer.id,
    catalog.core[tier.key].monthlyPrice.id,
    {
      scenario: "churned",
      step: "initial",
      interval: "month",
      quantity: 1,
      priceKey: tier.key,
    }
  );

  const canceled = await cancelSubscription(subscription.id);

  return {
    customerId: customer.id,
    customerEmail: profile.email,
    subscriptions: [canceled.id],
    scenario: "churned",
  };
}

async function createReactivatedCustomer(catalog, profile, profileIndex) {
  const originalTier = pickCoreTier(0, 2);
  const reactivatedTier = pickCoreTier(0, 3);
  const { customer } = await createCustomer(profile, {
    profileIndex,
    scenario: "reactivated",
  });
  const firstSubscription = await createSubscription(
    customer.id,
    catalog.core[originalTier.key].monthlyPrice.id,
    {
      scenario: "reactivated",
      step: "initial",
      interval: "month",
      quantity: 1,
      priceKey: originalTier.key,
    }
  );

  await cancelSubscription(firstSubscription.id);

  const secondSubscription = await createSubscription(
    customer.id,
    catalog.core[reactivatedTier.key].monthlyPrice.id,
    {
      scenario: "reactivated",
      step: "reactivation",
      interval: "month",
      quantity: 1,
      priceKey: reactivatedTier.key,
    }
  );

  return {
    customerId: customer.id,
    customerEmail: profile.email,
    subscriptions: [firstSubscription.id, secondSubscription.id],
    scenario: "reactivated",
  };
}

async function createMultiSubscriptionCustomer(catalog, profile, profileIndex) {
  const baseTier = pickCoreTier(1, 3);
  const addon = choose(CATALOG.addons);
  const interval = chooseInterval();
  const { customer } = await createCustomer(profile, {
    profileIndex,
    scenario: "multi_subscription",
  });

  const baseSubscription = await createSubscription(
    customer.id,
    priceForTier(catalog, baseTier, interval).id,
    {
      scenario: "multi_subscription",
      step: "base",
      interval,
      quantity: chooseQuantity(baseTier.key),
      priceKey: baseTier.key,
    }
  );

  const addonSubscription = await createSubscription(
    customer.id,
    catalog.addons[addon.key].monthlyPrice.id,
    {
      scenario: "multi_subscription",
      step: "addon",
      interval: "month",
      quantity: 1,
      priceKey: addon.key,
    }
  );

  return {
    customerId: customer.id,
    customerEmail: profile.email,
    subscriptions: [baseSubscription.id, addonSubscription.id],
    scenario: "multi_subscription",
  };
}

async function createTrialingCustomer(catalog, profile, profileIndex) {
  const tier = pickCoreTier(0, 2);
  const { customer } = await createCustomer(profile, {
    profileIndex,
    scenario: "trialing",
  });

  const subscription = await createSubscription(
    customer.id,
    catalog.core[tier.key].monthlyPrice.id,
    {
      scenario: "trialing",
      step: "trial_start",
      interval: "month",
      quantity: 1,
      trialPeriodDays: 14,
      expectPaidInvoice: false,
      priceKey: tier.key,
    }
  );

  return {
    customerId: customer.id,
    customerEmail: profile.email,
    subscriptions: [subscription.id],
    scenario: "trialing",
  };
}

async function createIncompleteCustomer(catalog, profile, profileIndex) {
  const tier = pickCoreTier(0, 1);
  const { customer } = await createCustomer(profile, {
    profileIndex,
    scenario: "incomplete",
    attachPaymentMethod: false,
  });

  const subscription = await createSubscription(
    customer.id,
    catalog.core[tier.key].monthlyPrice.id,
    {
      scenario: "incomplete",
      step: "initial",
      interval: "month",
      quantity: 1,
      priceKey: tier.key,
      paymentBehavior: "default_incomplete",
      expectPaidInvoice: false,
    }
  );

  return {
    customerId: customer.id,
    customerEmail: profile.email,
    subscriptions: [subscription.id],
    scenario: "incomplete",
  };
}

async function createScenario(catalog, scenarioKey, profile, profileIndex) {
  switch (scenarioKey) {
    case "baseline_active":
      return createBaselineCustomer(catalog, profile, profileIndex);
    case "expansion":
      return createExpansionCustomer(catalog, profile, profileIndex);
    case "contraction":
      return createContractionCustomer(catalog, profile, profileIndex);
    case "churned":
      return createChurnedCustomer(catalog, profile, profileIndex);
    case "reactivated":
      return createReactivatedCustomer(catalog, profile, profileIndex);
    case "multi_subscription":
      return createMultiSubscriptionCustomer(catalog, profile, profileIndex);
    case "trialing":
      return createTrialingCustomer(catalog, profile, profileIndex);
    case "incomplete":
      return createIncompleteCustomer(catalog, profile, profileIndex);
    default:
      throw new Error(`Unknown scenario: ${scenarioKey}`);
  }
}

async function buildStripeSummary() {
  const [sandboxSummary, paidInvoices] = await Promise.all([
    inspectStripeSandbox(stripe),
    stripe.invoices.list({ status: "paid", limit: 100 }),
  ]);

  return {
    sandboxSummary,
    firstPaidInvoicesPageCount: paidInvoices.data.length,
  };
}

async function main() {
  console.log("\n══════════════════════════════════════════════════");
  console.log("  STRIPE REALISTIC SANDBOX SEED");
  console.log("══════════════════════════════════════════════════\n");
  log("SEED", `Run ID: ${RUN_ID}`);
  log("SEED", `Random seed: ${RNG_SEED}`);

  const preflight = await inspectStripeSandbox(stripe);
  log("PREFLIGHT", formatStripeSandboxSummary(preflight));
  assertFreshStripeSandbox(preflight);

  // Safe cleanup for partial runs that created mutable objects but no subscription history.
  await resetStripeSandbox(stripe, { logger: console });

  log("CATALOG", "Creating products and prices...");
  const catalog = await createCatalog();
  log(
    "CATALOG",
    `Created ${Object.keys(catalog.core).length} core plans and ${Object.keys(catalog.addons).length} add-on plans`
  );

  const records = [];
  let profileIndex = 0;

  for (const cohort of COHORTS) {
    log("SCENARIO", `Creating ${cohort.count} customer(s) for ${cohort.key}...`);

    for (let i = 0; i < cohort.count; i++) {
      const profile = makeProfile(profileIndex);
      const record = await createScenario(catalog, cohort.key, profile, profileIndex);
      records.push(record);
      profileIndex++;

      if ((i + 1) % 10 === 0 || i === cohort.count - 1) {
        log("SCENARIO", `${cohort.key}: ${i + 1}/${cohort.count}`);
      }

      await sleep(50);
    }
  }

  const summary = await buildStripeSummary();

  const report = {
    runId: RUN_ID,
    accountId: summary.sandboxSummary.accountId,
    randomSeed: RNG_SEED,
    cohorts: COHORTS,
    customerCount: records.length,
    records,
    sandboxSummary: summary.sandboxSummary,
  };

  const reportsDir = path.join(__dirname, "../../seed-reports");
  fs.mkdirSync(reportsDir, { recursive: true });
  const reportPath = path.join(reportsDir, `${RUN_ID}.json`);
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

  console.log("\n══════════════════════════════════════════════════");
  console.log("  STRIPE REALISTIC SEED COMPLETE");
  console.log("══════════════════════════════════════════════════");
  console.log(`  Account: ${summary.sandboxSummary.accountId}`);
  console.log(`  Run ID: ${RUN_ID}`);
  console.log(`  Customers created: ${records.length}`);
  console.log(
    `  Stripe summary: ${formatStripeSandboxSummary(summary.sandboxSummary)}`
  );
  console.log(`  Report: ${reportPath}`);
  console.log("  Scenario mix:");
  for (const cohort of COHORTS) {
    console.log(`    ${cohort.key}: ${cohort.count} customers`);
  }
  console.log("══════════════════════════════════════════════════\n");
}

main().catch((error) => {
  console.error("\n[FATAL]", error);
  if (error?.code === "DIRTY_STRIPE_SANDBOX") {
    console.error("No Stripe writes were attempted.");
  } else {
    console.error(
      "This Stripe account may now be partially seeded. Do not reuse it for deterministic analytics."
    );
  }
  process.exit(1);
});
