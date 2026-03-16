/**
 * Seed Stripe Sandbox + Database with Realistic SaaS Data
 *
 * HYBRID APPROACH (Option B):
 * - Creates REAL Stripe objects (customers, products, prices, subscriptions)
 *   visible to normal list APIs and persistent
 * - Seeds database directly with 12 months of historical data
 *   (invoices, charges, movements, snapshots with proper past dates)
 *
 * WHY HYBRID:
 * Stripe doesn't support creating objects with past dates. Test Clocks can,
 * but test clock customers are invisible to stripe.customers.list() and
 * auto-delete after 30 days. So we create real Stripe objects for going-forward
 * webhooks, and seed the DB directly for historical dashboard data.
 *
 * IMPORTANT:
 * - Stripe history is immutable. A reused test account will keep old
 *   subscriptions/invoices in Dashboard analytics even after cleanup.
 * - This script now refuses to seed a Stripe account that already has
 *   subscription history unless you pass --allow-dirty.
 * - Use a brand-new Stripe test account if you want deterministic reruns.
 *
 * Usage:
 *   cd server && node src/scripts/seed-stripe-data.js
 *   cd server && node src/scripts/seed-stripe-data.js --allow-dirty
 */

require('dotenv').config();
const prisma = require('../lib/prisma');
const {
  calculateMrr,
} = require('../services/backfill');
const { createMrrMovement } = require('../services/mrrMovement');
const { recalculateHistory } = require('../services/metrics');
const { rebuildMrrLedger } = require('../services/mrrLedger');
const {
  assertFreshStripeSandbox,
  buildSeedMetadata,
  createSeedStripeClient,
  formatStripeSandboxSummary,
  inspectStripeSandbox,
  resetStripeSandbox,
} = require('./lib/stripe-sandbox');

const args = new Set(process.argv.slice(2));
const ALLOW_DIRTY_ACCOUNT = args.has('--allow-dirty');
const SKIP_STRIPE_RESET = args.has('--skip-stripe-reset');
const SEED_RUN_ID =
  process.env.SEED_RUN_ID ||
  `indiecator_seed_${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}`;

const stripe = createSeedStripeClient();

if (args.has('--help')) {
  console.log(
    [
      'Usage:',
      '  node src/scripts/seed-stripe-data.js',
      '  node src/scripts/seed-stripe-data.js --allow-dirty',
      '  node src/scripts/seed-stripe-data.js --skip-stripe-reset',
      '',
      'Flags:',
      '  --allow-dirty       Seed even when Stripe already has immutable history',
      '  --skip-stripe-reset Skip the mutable-object reset step',
    ].join('\n')
  );
  process.exit(0);
}

// ─── HELPERS ───────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(phase, msg) {
  console.log(`[${phase}] ${msg}`);
}

/**
 * Get the 1st of month for a given month offset.
 * monthIndex 0 = 12 months ago, monthIndex 11 = 1 month ago
 */
function getMonthDate(monthIndex) {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12 + monthIndex, 1)
  );
}

/** Mid-month date for churn events (15th) */
function getChurnDate(monthIndex) {
  const d = getMonthDate(monthIndex);
  d.setUTCDate(15);
  return d;
}

// ─── PRODUCT / PRICE CONFIG ───────────────────────────────────────────────────
const TIER_NAMES = ['Starter', 'Professional', 'Business', 'Enterprise'];
const TIER_MONTHLY_CENTS = [2900, 7900, 19900, 49900];
// Annual = monthly × 12 × 0.8 (20% discount)
const TIER_ANNUAL_CENTS = [27840, 75840, 190080, 479040];

// ─── CUSTOMER POOL (~100 customers) ──────────────────────────────────────────
const CUSTOMER_POOL = [
  { name: 'Sarah Chen', email: 'sarah.chen@techstartup.io' },
  { name: 'Marcus Johnson', email: 'marcus@devflow.com' },
  { name: 'Elena Rodriguez', email: 'elena@pixelcraft.co' },
  { name: 'James Wilson', email: 'james.w@cloudbase.dev' },
  { name: 'Priya Patel', email: 'priya@datawise.io' },
  { name: 'Alex Thompson', email: 'alex@buildfast.app' },
  { name: 'Maria Santos', email: 'maria@codebridge.co' },
  { name: 'David Kim', email: 'david.kim@launchpad.dev' },
  { name: 'Emma Davis', email: 'emma@growthstack.io' },
  { name: "Ryan O'Brien", email: 'ryan@metricshub.com' },
  { name: 'Lisa Wang', email: 'lisa@apiforge.dev' },
  { name: 'Tom Anderson', email: 'tom@saasly.io' },
  { name: 'Yuki Tanaka', email: 'yuki@neonlabs.co' },
  { name: 'Carlos Mendez', email: 'carlos@shipfast.dev' },
  { name: 'Anna Kowalski', email: 'anna@frontpage.app' },
  { name: 'Michael Brown', email: 'michael@indiecraft.io' },
  { name: 'Sophie Martin', email: 'sophie@pixelworks.co' },
  { name: 'Jack Taylor', email: 'jack@autostack.dev' },
  { name: 'Nina Ivanova', email: 'nina@syncflow.io' },
  { name: 'Chris Lee', email: 'chris.lee@appbase.com' },
  { name: 'Rachel Green', email: 'rachel@startupkit.io' },
  { name: 'Oliver Wright', email: 'oliver@buildtools.dev' },
  { name: 'Maya Singh', email: 'maya@dashcraft.co' },
  { name: 'Ethan Moore', email: 'ethan@deployfast.io' },
  { name: 'Isabella Lopez', email: 'isabella@webflow.dev' },
  { name: 'Daniel Park', email: 'daniel@codeship.io' },
  { name: 'Ava Martinez', email: 'ava@growthlab.co' },
  { name: 'Noah Clark', email: 'noah@stackbase.dev' },
  { name: 'Mia Nguyen', email: 'mia@formcraft.io' },
  { name: 'Lucas Scott', email: 'lucas@quickship.app' },
  { name: 'Zoe Adams', email: 'zoe@insightai.co' },
  { name: 'Liam Baker', email: 'liam@cloudpush.dev' },
  { name: 'Chloe Turner', email: 'chloe@pixelai.io' },
  { name: 'Ben Phillips', email: 'ben@devlaunch.co' },
  { name: 'Grace Hall', email: 'grace@appsmith.dev' },
  { name: 'Sam Cooper', email: 'sam@metricsly.io' },
  { name: 'Hannah Reed', email: 'hannah@buildhub.co' },
  { name: 'Jake Foster', email: 'jake@saasforge.dev' },
  { name: 'Lily Morgan', email: 'lily@flowbase.io' },
  { name: 'Aiden Russell', email: 'aiden@launchkit.co' },
  { name: 'Eva Collins', email: 'eva@cloudcraft.dev' },
  { name: 'Dylan Murphy', email: 'dylan@pushstack.io' },
  { name: 'Ruby James', email: 'ruby@devmetrics.co' },
  { name: 'Owen Hughes', email: 'owen@rapidship.app' },
  { name: 'Aria Bell', email: 'aria@formstack.io' },
  { name: 'Leo Cox', email: 'leo@codebase.dev' },
  { name: 'Stella Ward', email: 'stella@syncbase.io' },
  { name: 'Kai Brooks', email: 'kai@buildflow.co' },
  { name: 'Nora Kelly', email: 'nora@datacraft.dev' },
  { name: 'Finn Price', email: 'finn@deploykit.io' },
  { name: 'Ivy Richardson', email: 'ivy@appflow.co' },
  // New customers (51–100)
  { name: 'Theo Grant', email: 'theo@launchbase.io' },
  { name: 'Mila Hernandez', email: 'mila@pixelship.co' },
  { name: 'Oscar Lane', email: 'oscar@devcraft.dev' },
  { name: 'Ella Fisher', email: 'ella@buildai.io' },
  { name: 'Max Bennett', email: 'max@stackship.co' },
  { name: 'Clara Wells', email: 'clara@formio.dev' },
  { name: 'Hugo Palmer', email: 'hugo@applaunch.io' },
  { name: 'Isla Mitchell', email: 'isla@synccraft.co' },
  { name: 'Felix Howard', email: 'felix@dataship.dev' },
  { name: 'Violet Ross', email: 'violet@cloudai.io' },
  { name: 'Arthur Gray', email: 'arthur@pushbase.co' },
  { name: 'Hazel Cook', email: 'hazel@devmetrics.dev' },
  { name: 'Miles Perry', email: 'miles@growthship.io' },
  { name: 'Luna Stewart', email: 'luna@pixelbase.co' },
  { name: 'Jasper Wood', email: 'jasper@launchcraft.dev' },
  { name: 'Willow Barnes', email: 'willow@appcraft.io' },
  { name: 'Rowan Hayes', email: 'rowan@buildship.co' },
  { name: 'Sage Butler', email: 'sage@codelaunch.dev' },
  { name: 'River Graham', email: 'river@formbase.io' },
  { name: 'Aurora Ellis', email: 'aurora@syncship.co' },
  { name: 'Silas Fox', email: 'silas@datacraft.io' },
  { name: 'Piper Warren', email: 'piper@cloudship.dev' },
  { name: 'Jude Freeman', email: 'jude@devbase.io' },
  { name: 'Wren Chapman', email: 'wren@stackcraft.co' },
  { name: 'Quinn Hart', email: 'quinn@pushcraft.dev' },
  { name: 'Blair Duncan', email: 'blair@apicraft.io' },
  { name: 'Tate Gibson', email: 'tate@shipbase.co' },
  { name: 'Reese Porter', email: 'reese@launchpad.dev' },
  { name: 'Darcy Webb', email: 'darcy@growthcraft.io' },
  { name: 'Fern Crawford', email: 'fern@buildcraft.co' },
  { name: 'Lane Bishop', email: 'lane@codeflow.dev' },
  { name: 'Skye Armstrong', email: 'skye@syncai.io' },
  { name: 'Kit Dawson', email: 'kit@datalaunch.co' },
  { name: 'Drew Spencer', email: 'drew@formcraft.dev' },
  { name: 'Bryn Fletcher', email: 'bryn@appship.io' },
  { name: 'Jules Pearson', email: 'jules@pushflow.co' },
  { name: 'Avery Stone', email: 'avery@devship.dev' },
  { name: 'Morgan Drake', email: 'morgan@cloudcraft.io' },
  { name: 'Casey Blake', email: 'casey@stackai.co' },
  { name: 'Jordan Riley', email: 'jordan@shipcraft.dev' },
  { name: 'Robin Nash', email: 'robin@apibase.io' },
  { name: 'Harper Dean', email: 'harper@launchflow.co' },
  { name: 'Taylor West', email: 'taylor@codecraft.dev' },
  { name: 'Jamie Cross', email: 'jamie@formship.io' },
  { name: 'Alex Frost', email: 'alexf@buildbase.co' },
  { name: 'Pat Monroe', email: 'pat@syncbase.dev' },
  { name: 'Charlie Hale', email: 'charlie@datapush.io' },
  { name: 'Sam Reeves', email: 'samr@growthbase.co' },
  { name: 'Noel Watts', email: 'noel@pixelflow.dev' },
];
let customerIndex = 0;

// ─── MONTHLY ACTIVITY SCHEDULE ─────────────────────────────────────────────────
// new[] = tier indices for new monthly customers
// annualNew[] = tier indices for new annual customers
const MONTHLY_SCHEDULE = [
  { new: [0, 0, 1, 0, 2, 0, 1],    annualNew: [1, 2],       upgrades: 0, downgrades: 0, churn: 0, reactivations: 0 },
  { new: [0, 1, 0, 2, 0, 0],        annualNew: [0, 1],       upgrades: 1, downgrades: 0, churn: 0, reactivations: 0 },
  { new: [0, 0, 1, 0, 2, 1, 0],     annualNew: [2],          upgrades: 2, downgrades: 0, churn: 1, reactivations: 0 },
  { new: [1, 0, 0, 2, 0],           annualNew: [0, 1],       upgrades: 2, downgrades: 1, churn: 2, reactivations: 0 },
  { new: [0, 0, 1, 0, 2, 2, 0, 1],  annualNew: [1, 2],       upgrades: 3, downgrades: 1, churn: 2, reactivations: 0 },
  { new: [0, 1, 0, 2, 2, 0],        annualNew: [0],          upgrades: 2, downgrades: 1, churn: 3, reactivations: 1 },
  { new: [0, 1, 0, 2, 0],           annualNew: [1, 2],       upgrades: 3, downgrades: 2, churn: 2, reactivations: 1 },
  { new: [0, 0, 2, 1, 0],           annualNew: [0, 1],       upgrades: 2, downgrades: 1, churn: 3, reactivations: 1 },
  { new: [0, 1, 0, 2, 0, 1],        annualNew: [2],          upgrades: 3, downgrades: 1, churn: 2, reactivations: 1 },
  { new: [0, 0, 1, 2, 2, 0],        annualNew: [1, 0],       upgrades: 2, downgrades: 2, churn: 3, reactivations: 2 },
  { new: [0, 1, 2, 0],              annualNew: [1],          upgrades: 2, downgrades: 1, churn: 2, reactivations: 1 },
  { new: [0, 0, 2, 1],              annualNew: [0, 2],       upgrades: 2, downgrades: 1, churn: 1, reactivations: 0 },
];

// ─── TRACKING STRUCTURES ──────────────────────────────────────────────────────
// Track full history of every customer for DB seeding
const allCustomers = [];
/*  Each entry: {
      name, email, stripeCustomerId,
      subs: [{
        stripeSubId,
        startMonth,            // 0-11
        endMonth,              // null if still active, else month index
        interval,              // 'month' or 'year'
        tiers: [{month, tierIdx}]  // tier at start + any changes
      }]
    }
*/
const activePool = []; // { custIdx, subIdx, tierIndex, interval }
const churnedPool = []; // { custIdx, subIdx, tierIndex, interval }

// Stripe objects created in Phase 2
const stripeProducts = {};      // tierIdx -> stripe product
const stripePrices = {};        // tierIdx -> stripe monthly price
const stripeAnnualPrices = {};  // tierIdx -> stripe annual price

// ─── MAIN ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log('\n══════════════════════════════════════════════════');
  console.log('  STRIPE + DB SEED (Hybrid Option B)');
  console.log('══════════════════════════════════════════════════\n');
  log('SEED', `Run ID: ${SEED_RUN_ID}`);

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 1: PREFLIGHT + CLEAN MUTABLE STRIPE OBJECTS
  // ════════════════════════════════════════════════════════════════════════════
  const preflightSummary = await inspectStripeSandbox(stripe);
  log('PREFLIGHT', formatStripeSandboxSummary(preflightSummary));

  if (!ALLOW_DIRTY_ACCOUNT) {
    assertFreshStripeSandbox(preflightSummary, { allowDirtyHint: true });
  } else if (preflightSummary.totalSubscriptions > 0) {
    log(
      'WARN',
      'Proceeding in dirty-account mode. Stripe Dashboard history will remain contaminated by prior runs.'
    );
  }

  if (SKIP_STRIPE_RESET) {
    log('CLEAN', 'Skipping mutable Stripe reset (--skip-stripe-reset)');
  } else {
    const resetResult = await resetStripeSandbox(stripe, { logger: console });
    log('CLEAN', `Post-reset: ${formatStripeSandboxSummary(resetResult.postSummary)}`);

    if (resetResult.postSummary.activeSubscriptionCount > 0) {
      throw new Error(
        `Stripe reset left ${resetResult.postSummary.activeSubscriptionCount} active subscriptions behind. Aborting seed.`
      );
    }
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 2: CREATE PRODUCTS + PRICES IN STRIPE (monthly + annual)
  // ════════════════════════════════════════════════════════════════════════════
  log('PRODUCTS', 'Creating 4 products with monthly + annual prices...');
  for (let t = 0; t < 4; t++) {
    const product = await stripe.products.create({
      name: TIER_NAMES[t],
      description: `${TIER_NAMES[t]} plan for SaaS businesses`,
      metadata: buildSeedMetadata(SEED_RUN_ID, {
        indiecator_seed_entity: 'product',
        indiecator_seed_tier: TIER_NAMES[t],
      }),
    });

    const monthlyPrice = await stripe.prices.create({
      product: product.id,
      unit_amount: TIER_MONTHLY_CENTS[t],
      currency: 'usd',
      recurring: { interval: 'month' },
      nickname: `${TIER_NAMES[t]} Monthly`,
      metadata: buildSeedMetadata(SEED_RUN_ID, {
        indiecator_seed_entity: 'price',
        indiecator_seed_interval: 'month',
        indiecator_seed_tier: TIER_NAMES[t],
      }),
    });

    const annualPrice = await stripe.prices.create({
      product: product.id,
      unit_amount: TIER_ANNUAL_CENTS[t],
      currency: 'usd',
      recurring: { interval: 'year' },
      nickname: `${TIER_NAMES[t]} Annual`,
      metadata: buildSeedMetadata(SEED_RUN_ID, {
        indiecator_seed_entity: 'price',
        indiecator_seed_interval: 'year',
        indiecator_seed_tier: TIER_NAMES[t],
      }),
    });

    stripeProducts[t] = product;
    stripePrices[t] = monthlyPrice;
    stripeAnnualPrices[t] = annualPrice;
    log('PRODUCTS', `  ${TIER_NAMES[t]}: $${TIER_MONTHLY_CENTS[t] / 100}/mo (${monthlyPrice.id}), $${TIER_ANNUAL_CENTS[t] / 100}/yr (${annualPrice.id})`);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 3: SIMULATE 12 MONTHS IN STRIPE (with full tracking)
  // ════════════════════════════════════════════════════════════════════════════
  log('SIM', 'Starting 12-month customer simulation...\n');

  for (let month = 0; month < MONTHLY_SCHEDULE.length; month++) {
    const schedule = MONTHLY_SCHEDULE[month];
    console.log(`── Month ${month + 1}/12 (${getMonthDate(month).toISOString().slice(0, 7)}) ──`);

    // Helper to create a new customer with a subscription
    async function createNewCustomer(tierIdx, interval) {
      if (customerIndex >= CUSTOMER_POOL.length) {
        log('WARN', 'Ran out of customer names');
        return;
      }
      const info = CUSTOMER_POOL[customerIndex++];
      const pm = await stripe.paymentMethods.create({
        type: 'card',
        card: { token: 'tok_visa' },
      });
      const customer = await stripe.customers.create({
        name: info.name,
        email: info.email,
        payment_method: pm.id,
        invoice_settings: { default_payment_method: pm.id },
        metadata: buildSeedMetadata(SEED_RUN_ID, {
          indiecator_seed_entity: 'customer',
          indiecator_seed_customer_name: info.name,
        }),
      });

      const priceObj = interval === 'year' ? stripeAnnualPrices[tierIdx] : stripePrices[tierIdx];
      const sub = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: priceObj.id }],
        metadata: buildSeedMetadata(SEED_RUN_ID, {
          indiecator_seed_entity: 'subscription',
          indiecator_seed_interval: interval,
          indiecator_seed_tier: TIER_NAMES[tierIdx],
          indiecator_seed_start_month: String(month),
        }),
      });

      const custIdx = allCustomers.length;
      allCustomers.push({
        name: info.name,
        email: info.email,
        stripeCustomerId: customer.id,
        subs: [{
          stripeSubId: sub.id,
          startMonth: month,
          endMonth: null,
          interval,
          tiers: [{ month, tierIdx }],
        }],
      });
      activePool.push({ custIdx, subIdx: 0, tierIndex: tierIdx, interval });

      const amount = interval === 'year' ? TIER_ANNUAL_CENTS[tierIdx] : TIER_MONTHLY_CENTS[tierIdx];
      const label = interval === 'year' ? '/yr' : '/mo';
      log('NEW', `${info.name} → ${TIER_NAMES[tierIdx]} ${interval === 'year' ? 'Annual' : 'Monthly'} ($${amount / 100}${label})`);
      await sleep(50);
    }

    // 1. New monthly customers
    for (const tierIdx of schedule.new) {
      await createNewCustomer(tierIdx, 'month');
    }

    // 1b. New annual customers
    for (const tierIdx of (schedule.annualNew || [])) {
      await createNewCustomer(tierIdx, 'year');
    }

    // 2. Upgrades (keep same interval)
    const upgradeable = activePool.filter((e) => e.tierIndex < 3);
    for (let i = 0; i < schedule.upgrades && upgradeable.length > 0; i++) {
      const idx = Math.floor(Math.random() * upgradeable.length);
      const entry = upgradeable.splice(idx, 1)[0];
      const newTier = Math.min(entry.tierIndex + 1, 3);
      const cust = allCustomers[entry.custIdx];
      const subData = cust.subs[entry.subIdx];

      const priceObj = entry.interval === 'year' ? stripeAnnualPrices[newTier] : stripePrices[newTier];
      const sub = await stripe.subscriptions.retrieve(subData.stripeSubId);
      await stripe.subscriptions.update(subData.stripeSubId, {
        items: [{ id: sub.items.data[0].id, price: priceObj.id }],
        proration_behavior: 'none',
      });

      subData.tiers.push({ month, tierIdx: newTier });
      const oldTierName = TIER_NAMES[entry.tierIndex];
      entry.tierIndex = newTier;
      log('UPGRADE', `${cust.name}: ${oldTierName} → ${TIER_NAMES[newTier]} (${entry.interval})`);
    }

    // 3. Downgrades (keep same interval)
    const downgradeable = activePool.filter((e) => e.tierIndex > 0);
    for (let i = 0; i < schedule.downgrades && downgradeable.length > 0; i++) {
      const idx = Math.floor(Math.random() * downgradeable.length);
      const entry = downgradeable.splice(idx, 1)[0];
      const newTier = Math.max(entry.tierIndex - 1, 0);
      const cust = allCustomers[entry.custIdx];
      const subData = cust.subs[entry.subIdx];

      const priceObj = entry.interval === 'year' ? stripeAnnualPrices[newTier] : stripePrices[newTier];
      const sub = await stripe.subscriptions.retrieve(subData.stripeSubId);
      await stripe.subscriptions.update(subData.stripeSubId, {
        items: [{ id: sub.items.data[0].id, price: priceObj.id }],
        proration_behavior: 'none',
      });

      subData.tiers.push({ month, tierIdx: newTier });
      const oldTierName = TIER_NAMES[entry.tierIndex];
      entry.tierIndex = newTier;
      log('DOWNGRADE', `${cust.name}: ${oldTierName} → ${TIER_NAMES[newTier]} (${entry.interval})`);
    }

    // 4. Churn
    for (let i = 0; i < schedule.churn && activePool.length > 0; i++) {
      const idx = Math.floor(Math.random() * activePool.length);
      const entry = activePool.splice(idx, 1)[0];
      const cust = allCustomers[entry.custIdx];
      const subData = cust.subs[entry.subIdx];

      await stripe.subscriptions.cancel(subData.stripeSubId);
      subData.endMonth = month;
      churnedPool.push(entry);
      log('CHURN', `${cust.name} canceled (was ${TIER_NAMES[entry.tierIndex]} ${entry.interval})`);
    }

    // 5. Reactivations (70% monthly, 30% annual)
    for (let i = 0; i < schedule.reactivations && churnedPool.length > 0; i++) {
      const idx = Math.floor(Math.random() * churnedPool.length);
      const entry = churnedPool.splice(idx, 1)[0];
      const cust = allCustomers[entry.custIdx];
      const reactiveTier = Math.max(0, entry.tierIndex - (Math.random() < 0.5 ? 1 : 0));
      const reactivateInterval = Math.random() < 0.7 ? 'month' : 'year';

      const priceObj = reactivateInterval === 'year' ? stripeAnnualPrices[reactiveTier] : stripePrices[reactiveTier];
      const sub = await stripe.subscriptions.create({
        customer: cust.stripeCustomerId,
        items: [{ price: priceObj.id }],
        metadata: buildSeedMetadata(SEED_RUN_ID, {
          indiecator_seed_entity: 'subscription',
          indiecator_seed_interval: reactivateInterval,
          indiecator_seed_tier: TIER_NAMES[reactiveTier],
          indiecator_seed_start_month: String(month),
          indiecator_seed_reactivation: 'true',
        }),
      });

      const newSubIdx = cust.subs.length;
      cust.subs.push({
        stripeSubId: sub.id,
        startMonth: month,
        endMonth: null,
        interval: reactivateInterval,
        tiers: [{ month, tierIdx: reactiveTier }],
      });
      activePool.push({ custIdx: entry.custIdx, subIdx: newSubIdx, tierIndex: reactiveTier, interval: reactivateInterval });
      log('REACTIVATION', `${cust.name} reactivated → ${TIER_NAMES[reactiveTier]} ${reactivateInterval === 'year' ? 'Annual' : 'Monthly'}`);
    }

    log('STATS', `Active: ${activePool.length}, Churned: ${churnedPool.length}`);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 4: VERIFY STRIPE
  // ════════════════════════════════════════════════════════════════════════════
  const checkCust = await stripe.customers.list({ limit: 1 });
  const checkSubs = await stripe.subscriptions.list({ limit: 1, status: 'all' });
  log('VERIFY', `customers.list(): ${checkCust.data.length > 0 ? 'OK' : 'EMPTY!'}`);
  log('VERIFY', `subscriptions.list(): ${checkSubs.data.length > 0 ? 'OK' : 'EMPTY!'}`);

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 5: FIND INTEGRATION
  // ════════════════════════════════════════════════════════════════════════════
  log('DB', 'Looking up Stripe integration...');
  const integration = await prisma.integration.findFirst({
    where: { provider: 'stripe', isActive: true },
  });
  if (!integration) {
    throw new Error(
      'No active Stripe integration found. Connect Stripe from the UI first.'
    );
  }
  const integrationId = integration.id;
  log('DB', `  Found integration ${integrationId} (${integration.platformId})`);

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 6: CLEAN DB
  // ════════════════════════════════════════════════════════════════════════════
  log('DB_CLEAN', 'Deleting existing data for this integration...');
  await prisma.mrrMovement.deleteMany({ where: { integrationId } });
  await prisma.dailySnapshot.deleteMany({ where: { integrationId } });
  await prisma.syncJob.deleteMany({ where: { integrationId } });
  await prisma.invoice.deleteMany({ where: { integrationId } });
  await prisma.charge.deleteMany({ where: { integrationId } });
  await prisma.subscription.deleteMany({ where: { integrationId } });
  await prisma.customer.deleteMany({ where: { integrationId } });
  await prisma.price.deleteMany({ where: { integrationId } });
  await prisma.product.deleteMany({ where: { integrationId } });
  log('DB_CLEAN', '  Done');

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 7: SEED PRODUCTS + PRICES TO DB (monthly + annual)
  // ════════════════════════════════════════════════════════════════════════════
  log('DB_SEED', 'Seeding products and prices (monthly + annual)...');
  // dbPriceMap[tierIdx] = { month: { dbPriceId, stripePriceId }, year: { dbPriceId, stripePriceId } }
  const dbPriceMap = {};

  for (let t = 0; t < 4; t++) {
    const prod = stripeProducts[t];

    const dbProduct = await prisma.product.create({
      data: {
        platformId: prod.id,
        integrationId,
        name: prod.name,
        description: prod.description,
        isActive: true,
      },
    });

    // Monthly price
    const monthlyPrice = stripePrices[t];
    const dbMonthlyPrice = await prisma.price.create({
      data: {
        platformId: monthlyPrice.id,
        integrationId,
        productId: dbProduct.id,
        nickname: monthlyPrice.nickname,
        amount: TIER_MONTHLY_CENTS[t],
        currency: 'usd',
        interval: 'month',
        intervalCount: 1,
        isActive: true,
      },
    });

    // Annual price
    const annualPrice = stripeAnnualPrices[t];
    const dbAnnualPrice = await prisma.price.create({
      data: {
        platformId: annualPrice.id,
        integrationId,
        productId: dbProduct.id,
        nickname: annualPrice.nickname,
        amount: TIER_ANNUAL_CENTS[t],
        currency: 'usd',
        interval: 'year',
        intervalCount: 1,
        isActive: true,
      },
    });

    dbPriceMap[t] = {
      month: { dbPriceId: dbMonthlyPrice.id, stripePriceId: monthlyPrice.id },
      year: { dbPriceId: dbAnnualPrice.id, stripePriceId: annualPrice.id },
    };
    log('DB_SEED', `  ${TIER_NAMES[t]}: monthly ${dbMonthlyPrice.id}, annual ${dbAnnualPrice.id}`);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 8: SEED CUSTOMERS TO DB
  // ════════════════════════════════════════════════════════════════════════════
  log('DB_SEED', `Seeding ${allCustomers.length} customers...`);
  const dbCustomerMap = {}; // stripeCustomerId -> dbCustomerId

  for (const cust of allCustomers) {
    const earliestMonth = cust.subs[0].startMonth;
    const dbCustomer = await prisma.customer.create({
      data: {
        platformId: cust.stripeCustomerId,
        integrationId,
        email: cust.email,
        name: cust.name,
        platformCreatedAt: getMonthDate(earliestMonth),
      },
    });
    dbCustomerMap[cust.stripeCustomerId] = dbCustomer.id;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 9: SEED SUBSCRIPTIONS TO DB
  // ════════════════════════════════════════════════════════════════════════════
  log('DB_SEED', 'Seeding subscriptions...');
  const dbSubMap = {}; // stripeSubId -> dbSubId
  let totalSubs = 0;

  for (const cust of allCustomers) {
    for (const sub of cust.subs) {
      const finalTier = sub.tiers[sub.tiers.length - 1].tierIdx;
      const isCanceled = sub.endMonth !== null;
      const interval = sub.interval;
      const amountCents = interval === 'year' ? TIER_ANNUAL_CENTS[finalTier] : TIER_MONTHLY_CENTS[finalTier];
      const mrr = calculateMrr(amountCents, interval, 1, 1);

      const dbSub = await prisma.subscription.create({
        data: {
          platformId: sub.stripeSubId,
          integrationId,
          customerId: dbCustomerMap[cust.stripeCustomerId],
          priceId: dbPriceMap[finalTier][interval].dbPriceId,
          status: isCanceled ? 'canceled' : 'active',
          amount: amountCents,
          currency: 'usd',
          interval,
          intervalCount: 1,
          quantity: 1,
          mrr: isCanceled ? 0 : mrr,
          startedAt: getMonthDate(sub.startMonth),
          canceledAt: isCanceled ? getChurnDate(sub.endMonth) : null,
          endedAt: isCanceled ? getChurnDate(sub.endMonth) : null,
        },
      });

      dbSubMap[sub.stripeSubId] = dbSub.id;
      totalSubs++;
    }
  }
  log('DB_SEED', `  Seeded ${totalSubs} subscriptions`);

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 10: SEED HISTORICAL INVOICES + LINE ITEMS
  // ════════════════════════════════════════════════════════════════════════════
  log('DB_SEED', 'Seeding historical invoices and line items...');
  let totalInvoices = 0;
  let totalLineItems = 0;

  for (const cust of allCustomers) {
    for (const sub of cust.subs) {
      const interval = sub.interval;
      const lastMonth = sub.endMonth !== null ? sub.endMonth : 11;

      if (interval === 'year') {
        // Annual subs: 1 invoice at start (and every 12 months if long enough)
        for (let month = sub.startMonth; month <= lastMonth; month += 12) {
          let tierIdx = sub.tiers[0].tierIdx;
          for (const change of sub.tiers) {
            if (change.month <= month) tierIdx = change.tierIdx;
          }

          const amount = TIER_ANNUAL_CENTS[tierIdx];
          const mrr = calculateMrr(amount, 'year', 1, 1);
          const invoiceDate = getMonthDate(month);
          const billingReason = month === sub.startMonth ? 'subscription_create' : 'subscription_cycle';

          const dbInvoice = await prisma.invoice.create({
            data: {
              platformId: `seed_inv_${cust.stripeCustomerId}_${sub.stripeSubId}_m${month}`,
              integrationId,
              customerId: dbCustomerMap[cust.stripeCustomerId],
              billingReason,
              subscriptionPlatformId: sub.stripeSubId,
              amountDue: amount,
              amountPaid: amount,
              subtotal: amount,
              total: amount,
              currency: 'usd',
              calculatedMrr: mrr,
              priceId: dbPriceMap[tierIdx].year.dbPriceId,
              status: 'paid',
              invoiceDate,
              paidAt: invoiceDate,
              periodStart: invoiceDate,
              periodEnd: new Date(
                Date.UTC(
                  invoiceDate.getUTCFullYear(),
                  invoiceDate.getUTCMonth() + 12,
                  1
                )
              ),
            },
          });

          await prisma.invoiceLineItem.create({
            data: {
              platformId: `seed_li_${cust.stripeCustomerId}_${sub.stripeSubId}_m${month}`,
              invoiceId: dbInvoice.id,
              priceId: dbPriceMap[tierIdx].year.dbPriceId,
              pricePlatformId: dbPriceMap[tierIdx].year.stripePriceId,
              unitAmount: amount,
              quantity: 1,
              interval: 'year',
              intervalCount: 1,
              isProration: false,
              isSubscription: true,
              calculatedMrr: mrr,
              amount,
              description: `${TIER_NAMES[tierIdx]} Annual`,
            },
          });

          totalInvoices++;
          totalLineItems++;
        }
      } else {
        // Monthly subs: 1 invoice per month
        for (let month = sub.startMonth; month <= lastMonth; month++) {
          let tierIdx = sub.tiers[0].tierIdx;
          for (const change of sub.tiers) {
            if (change.month <= month) tierIdx = change.tierIdx;
          }

          const amount = TIER_MONTHLY_CENTS[tierIdx];
          const mrr = calculateMrr(amount, 'month', 1, 1);
          const invoiceDate = getMonthDate(month);
          const billingReason = month === sub.startMonth ? 'subscription_create' : 'subscription_cycle';

          const dbInvoice = await prisma.invoice.create({
            data: {
              platformId: `seed_inv_${cust.stripeCustomerId}_${sub.stripeSubId}_m${month}`,
              integrationId,
              customerId: dbCustomerMap[cust.stripeCustomerId],
              billingReason,
              subscriptionPlatformId: sub.stripeSubId,
              amountDue: amount,
              amountPaid: amount,
              subtotal: amount,
              total: amount,
              currency: 'usd',
              calculatedMrr: mrr,
              priceId: dbPriceMap[tierIdx].month.dbPriceId,
              status: 'paid',
              invoiceDate,
              paidAt: invoiceDate,
              periodStart: invoiceDate,
              periodEnd: new Date(
                Date.UTC(
                  invoiceDate.getUTCFullYear(),
                  invoiceDate.getUTCMonth() + 1,
                  1
                )
              ),
            },
          });

          await prisma.invoiceLineItem.create({
            data: {
              platformId: `seed_li_${cust.stripeCustomerId}_${sub.stripeSubId}_m${month}`,
              invoiceId: dbInvoice.id,
              priceId: dbPriceMap[tierIdx].month.dbPriceId,
              pricePlatformId: dbPriceMap[tierIdx].month.stripePriceId,
              unitAmount: amount,
              quantity: 1,
              interval: 'month',
              intervalCount: 1,
              isProration: false,
              isSubscription: true,
              calculatedMrr: mrr,
              amount,
              description: `${TIER_NAMES[tierIdx]} Monthly`,
            },
          });

          totalInvoices++;
          totalLineItems++;
        }
      }
    }
  }
  log('DB_SEED', `  Seeded ${totalInvoices} invoices, ${totalLineItems} line items`);

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 11: SEED HISTORICAL CHARGES
  // ════════════════════════════════════════════════════════════════════════════
  log('DB_SEED', 'Seeding historical charges...');
  let totalCharges = 0;

  for (const cust of allCustomers) {
    let firstChargeAt = null;
    let lastChargeAt = null;

    for (const sub of cust.subs) {
      const interval = sub.interval;
      const lastMonth = sub.endMonth !== null ? sub.endMonth : 11;

      if (interval === 'year') {
        // Annual subs: 1 charge at start (and every 12 months)
        for (let month = sub.startMonth; month <= lastMonth; month += 12) {
          let tierIdx = sub.tiers[0].tierIdx;
          for (const change of sub.tiers) {
            if (change.month <= month) tierIdx = change.tierIdx;
          }

          const amount = TIER_ANNUAL_CENTS[tierIdx];
          const fee = Math.round(amount * 0.029) + 30;
          const chargeDate = getMonthDate(month);

          if (!firstChargeAt || chargeDate < firstChargeAt) firstChargeAt = chargeDate;
          if (!lastChargeAt || chargeDate > lastChargeAt) lastChargeAt = chargeDate;

          await prisma.charge.create({
            data: {
              platformId: `seed_ch_${cust.stripeCustomerId}_${sub.stripeSubId}_m${month}`,
              integrationId,
              customerId: dbCustomerMap[cust.stripeCustomerId],
              priceId: dbPriceMap[tierIdx].year.dbPriceId,
              status: 'succeeded',
              grossAmount: amount,
              fee,
              netAmount: amount - fee,
              tax: 0,
              currency: 'usd',
              chargeDate,
              periodStart: chargeDate,
              periodEnd: new Date(
                Date.UTC(
                  chargeDate.getUTCFullYear(),
                  chargeDate.getUTCMonth() + 12,
                  1
                )
              ),
              isRefund: false,
              refundedAmount: 0,
              subscriptionPlatformId: sub.stripeSubId,
              description: `${TIER_NAMES[tierIdx]} Annual subscription`,
            },
          });
          totalCharges++;
        }
      } else {
        // Monthly subs: 1 charge per month
        for (let month = sub.startMonth; month <= lastMonth; month++) {
          let tierIdx = sub.tiers[0].tierIdx;
          for (const change of sub.tiers) {
            if (change.month <= month) tierIdx = change.tierIdx;
          }

          const amount = TIER_MONTHLY_CENTS[tierIdx];
          const fee = Math.round(amount * 0.029) + 30;
          const chargeDate = getMonthDate(month);

          if (!firstChargeAt || chargeDate < firstChargeAt) firstChargeAt = chargeDate;
          if (!lastChargeAt || chargeDate > lastChargeAt) lastChargeAt = chargeDate;

          await prisma.charge.create({
            data: {
              platformId: `seed_ch_${cust.stripeCustomerId}_${sub.stripeSubId}_m${month}`,
              integrationId,
              customerId: dbCustomerMap[cust.stripeCustomerId],
              priceId: dbPriceMap[tierIdx].month.dbPriceId,
              status: 'succeeded',
              grossAmount: amount,
              fee,
              netAmount: amount - fee,
              tax: 0,
              currency: 'usd',
              chargeDate,
              periodStart: chargeDate,
              periodEnd: new Date(
                Date.UTC(
                  chargeDate.getUTCFullYear(),
                  chargeDate.getUTCMonth() + 1,
                  1
                )
              ),
              isRefund: false,
              refundedAmount: 0,
              subscriptionPlatformId: sub.stripeSubId,
              description: `${TIER_NAMES[tierIdx]} Monthly subscription`,
            },
          });
          totalCharges++;
        }
      }
    }

    // Update customer lifecycle dates
    await prisma.customer.update({
      where: { id: dbCustomerMap[cust.stripeCustomerId] },
      data: { firstChargeAt, lastChargeAt },
    });
  }
  log('DB_SEED', `  Seeded ${totalCharges} charges`);

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 12: PRE-CREATE CHURN FOR REACTIVATED CUSTOMERS
  // ════════════════════════════════════════════════════════════════════════════
  // Without this, determineMovementType() can't detect REACTIVATION because
  // createMovementsFromInvoices runs before createChurnMovements — so CHURN
  // doesn't exist yet when the reactivated sub's NEW is processed.
  // Fix: pre-create CHURN for churned subs whose customer later reactivated.
  log('MOVEMENTS', 'Pre-creating CHURN for reactivated customers...');
  let preChurns = 0;
  for (const cust of allCustomers) {
    if (cust.subs.length <= 1) continue;
    for (let i = 0; i < cust.subs.length - 1; i++) {
      const sub = cust.subs[i];
      if (sub.endMonth === null) continue;

      let lastTierIdx = sub.tiers[0].tierIdx;
      for (const change of sub.tiers) {
        if (change.month <= sub.endMonth) lastTierIdx = change.tierIdx;
      }

      const interval = sub.interval;
      const amountCents = interval === 'year' ? TIER_ANNUAL_CENTS[lastTierIdx] : TIER_MONTHLY_CENTS[lastTierIdx];
      const lastMrr = calculateMrr(amountCents, interval, 1, 1);

      await createMrrMovement({
        subscriptionId: dbSubMap[sub.stripeSubId],
        integrationId,
        previousMrr: lastMrr,
        newMrr: 0,
        currency: "USD",
        customerId: dbCustomerMap[cust.stripeCustomerId],
        previousPriceId: dbPriceMap[lastTierIdx][interval].dbPriceId,
        newPriceId: null,
        churnReason: 'voluntary',
        date: getChurnDate(sub.endMonth),
      });
      preChurns++;
    }
  }
  log('MOVEMENTS', `  Pre-created ${preChurns} CHURN movements`);

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 13: CREATE MRR MOVEMENTS
  // ════════════════════════════════════════════════════════════════════════════
  log('MOVEMENTS', 'Rebuilding canonical MRR ledger...');
  const ledgerResult = await rebuildMrrLedger(integrationId);
  const invoiceMovements =
    ledgerResult.newCount +
    ledgerResult.reactivationCount +
    ledgerResult.expansionCount +
    ledgerResult.contractionCount;
  const churnMovements = ledgerResult.churnCount;
  log('MOVEMENTS', `  Created ${invoiceMovements} non-churn movements`);
  log('MOVEMENTS', `  Created ${churnMovements} churn movements`);

  // ════════════════════════════════════════════════════════════════════════════
  // PHASE 14: CALCULATE DAILY SNAPSHOTS
  // ════════════════════════════════════════════════════════════════════════════
  log('SNAPSHOTS', 'Calculating daily snapshots (this takes a minute)...');
  await recalculateHistory(integrationId, { fullHistory: true });
  log('SNAPSHOTS', '  Done');

  // ════════════════════════════════════════════════════════════════════════════
  // SUMMARY
  // ════════════════════════════════════════════════════════════════════════════
  const finalMovements = await prisma.mrrMovement.groupBy({
    by: ['type'],
    where: { integrationId },
    _count: { id: true },
  });
  const finalSnapshotsResult = await prisma.$queryRaw`
    SELECT COUNT(DISTINCT ds.date)::int AS count
    FROM "DailySnapshot" ds
    WHERE ds."integrationId" = ${integrationId}
  `;
  const finalSnapshots = Number(finalSnapshotsResult?.[0]?.count || 0);
  const monthlyPriceCount = await prisma.price.count({
    where: { integrationId, interval: 'month' },
  });
  const annualPriceCount = await prisma.price.count({
    where: { integrationId, interval: 'year' },
  });

  console.log('\n══════════════════════════════════════════════════');
  console.log('  SEEDING COMPLETE');
  console.log('══════════════════════════════════════════════════');
  console.log(`  Stripe customers: ${allCustomers.length}`);
  console.log(`  Active subs: ${activePool.length}`);
  console.log(`  Churned subs: ${churnedPool.length}`);
  console.log(`  DB prices: ${monthlyPriceCount} monthly + ${annualPriceCount} annual`);
  console.log(`  DB invoices: ${totalInvoices}`);
  console.log(`  DB charges: ${totalCharges}`);
  console.log(`  DB snapshots: ${finalSnapshots}`);
  console.log('  Movements:');
  for (const m of finalMovements) {
    console.log(`    ${m.type}: ${m._count.id}`);
  }
  console.log('');
  console.log('  Dashboard should now show 12 months of data.');
  console.log('  Running backfill from UI later is safe (idempotent).');
  console.log('══════════════════════════════════════════════════\n');

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('\n[FATAL]', err);
  if (err?.code === 'DIRTY_STRIPE_SANDBOX') {
    console.error('No Stripe writes were attempted.');
  }
  await prisma.$disconnect();
  process.exit(1);
});
