/**
 * Seed Stripe Sandbox with Realistic SaaS Data
 *
 * This script:
 * 1. Deletes all existing customers/products from the connected Stripe account
 * 2. Creates 4 SaaS product tiers with monthly & annual prices
 * 3. Uses multiple Stripe Test Clocks (max 3 customers each) to simulate 12 months
 * 4. Cleans the local DB and triggers a full backfill
 *
 * Usage: cd server && node src/scripts/seed-stripe-data.js
 */

const Stripe = require('stripe');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

// ─── CONFIG ────────────────────────────────────────────────────────────────────
const INTEGRATION_ID = '8df2475a-fd8f-4099-b5bd-0a3122197f06';
const ACCESS_TOKEN = 'sk_test_REDACTED';
const MAX_CUSTOMERS_PER_CLOCK = 3;

const stripe = new Stripe(ACCESS_TOKEN, { apiVersion: '2023-10-16' });

// ─── HELPERS ───────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(phase, msg) {
  console.log(`[${phase}] ${msg}`);
}

// ─── MULTI-CLOCK MANAGEMENT ───────────────────────────────────────────────────
// Each clock can hold up to 3 customers. We create clocks lazily.
const allClocks = []; // { id, customerCount, currentTime (unix seconds) }

async function getOrCreateClock(currentFrozenTime) {
  let clock = allClocks.find(c => c.customerCount < MAX_CUSTOMERS_PER_CLOCK);
  if (!clock) {
    const stripeClock = await stripe.testHelpers.testClocks.create({
      frozen_time: currentFrozenTime,
      name: `SaaS Sim Clock ${allClocks.length + 1}`,
    });
    clock = { id: stripeClock.id, customerCount: 0, currentTime: currentFrozenTime };
    allClocks.push(clock);
    log('CLOCK', `Created clock ${stripeClock.id} (#${allClocks.length}, frozen at ${new Date(currentFrozenTime * 1000).toISOString().split('T')[0]})`);
  }
  clock.customerCount++;
  return clock.id;
}

async function advanceAllClocks(toTimestamp, label) {
  // Only advance clocks that are behind the target
  const clocksToAdvance = allClocks.filter(c => c.currentTime < toTimestamp);
  if (clocksToAdvance.length === 0) return;

  log('CLOCK', `Advancing ${clocksToAdvance.length} clock(s) to ${label} (${new Date(toTimestamp * 1000).toISOString().split('T')[0]})...`);

  // Start all advances in parallel
  await Promise.all(
    clocksToAdvance.map(c =>
      stripe.testHelpers.testClocks.advance(c.id, { frozen_time: toTimestamp })
    )
  );

  // Poll until ALL are ready
  let attempts = 0;
  while (true) {
    await sleep(3000);
    const statuses = await Promise.all(
      clocksToAdvance.map(c => stripe.testHelpers.testClocks.retrieve(c.id))
    );
    const readyCount = statuses.filter(s => s.status === 'ready').length;
    if (readyCount === clocksToAdvance.length) {
      log('CLOCK', `  All ${clocksToAdvance.length} clock(s) ready.`);
      break;
    }
    attempts++;
    if (attempts > 60) throw new Error('Test clock advance timed out after 3 minutes');
    if (attempts % 3 === 0) {
      log('CLOCK', `  Still advancing... (${attempts * 3}s, ${readyCount}/${clocksToAdvance.length} ready)`);
    }
  }

  // Update tracking
  clocksToAdvance.forEach(c => { c.currentTime = toTimestamp; });
}

// ─── CUSTOMER NAMES ────────────────────────────────────────────────────────────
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
  { name: 'Ryan O\'Brien', email: 'ryan@metricshub.com' },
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
];
let customerIndex = 0;

// ─── MONTHLY ACTIVITY SCHEDULE ─────────────────────────────────────────────────
// Each month defines: new customers (tier indices), upgrades, downgrades, churn, reactivations
const MONTHLY_SCHEDULE = [
  // M-12: 5 new
  { new: [0, 0, 1, 0, 2], upgrades: 0, downgrades: 0, churn: 0, reactivations: 0 },
  // M-11: 4 new, 1 upgrade
  { new: [0, 1, 0, 2], upgrades: 1, downgrades: 0, churn: 0, reactivations: 0 },
  // M-10: 5 new, 1 upgrade, 1 churn
  { new: [0, 0, 1, 0, 2], upgrades: 1, downgrades: 0, churn: 1, reactivations: 0 },
  // M-9: 4 new, 1 upgrade, 1 downgrade, 1 churn
  { new: [1, 0, 0, 2], upgrades: 1, downgrades: 1, churn: 1, reactivations: 0 },
  // M-8: 6 new, 2 upgrades, 1 churn
  { new: [0, 0, 1, 0, 2, 2], upgrades: 2, downgrades: 0, churn: 1, reactivations: 0 },
  // M-7: 5 new, 1 upgrade, 1 downgrade, 2 churn
  { new: [0, 1, 0, 2, 2], upgrades: 1, downgrades: 1, churn: 2, reactivations: 0 },
  // M-6: 4 new, 2 upgrades, 1 downgrade, 1 churn, 1 reactivation
  { new: [0, 1, 0, 2], upgrades: 2, downgrades: 1, churn: 1, reactivations: 1 },
  // M-5: 3 new, 1 upgrade, 2 churn
  { new: [0, 0, 2], upgrades: 1, downgrades: 0, churn: 2, reactivations: 0 },
  // M-4: 4 new, 2 upgrades, 1 downgrade, 1 churn
  { new: [0, 1, 0, 2], upgrades: 2, downgrades: 1, churn: 1, reactivations: 0 },
  // M-3: 5 new, 2 upgrades, 1 downgrade, 2 churn, 1 reactivation
  { new: [0, 0, 1, 2, 2], upgrades: 2, downgrades: 1, churn: 2, reactivations: 1 },
  // M-2: 3 new, 1 upgrade, 1 downgrade, 1 churn
  { new: [0, 1, 2], upgrades: 1, downgrades: 1, churn: 1, reactivations: 0 },
  // M-1: 3 new, 1 upgrade, 1 churn
  { new: [0, 0, 2], upgrades: 1, downgrades: 0, churn: 1, reactivations: 0 },
];

// ─── MAIN ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log('\n══════════════════════════════════════════════════');
  console.log('  STRIPE SANDBOX SEED — Realistic SaaS Data');
  console.log('  (Multi-clock: max 3 customers per clock)');
  console.log('══════════════════════════════════════════════════\n');

  // ── PHASE 1: CLEANUP ──────────────────────────────────────────────────────
  log('CLEANUP', 'Deleting all existing customers from Stripe...');
  let deletedCount = 0;
  let hasMore = true;
  while (hasMore) {
    const customers = await stripe.customers.list({ limit: 100 });
    if (customers.data.length === 0) break;
    for (const cust of customers.data) {
      await stripe.customers.del(cust.id);
      deletedCount++;
    }
    hasMore = customers.has_more;
  }
  log('CLEANUP', `Deleted ${deletedCount} customers (+ their subs/invoices/charges)`);

  log('CLEANUP', 'Archiving all existing products...');
  let archivedCount = 0;
  hasMore = true;
  while (hasMore) {
    const products = await stripe.products.list({ limit: 100, active: true });
    if (products.data.length === 0) break;
    for (const prod of products.data) {
      await stripe.products.update(prod.id, { active: false });
      archivedCount++;
    }
    hasMore = products.has_more;
  }
  log('CLEANUP', `Archived ${archivedCount} products`);

  // Delete any existing test clocks
  let clockPage = await stripe.testHelpers.testClocks.list({ limit: 100 });
  for (const clock of clockPage.data) {
    try {
      await stripe.testHelpers.testClocks.del(clock.id);
      log('CLEANUP', `Deleted test clock ${clock.id}`);
    } catch (e) {
      log('CLEANUP', `Could not delete clock ${clock.id}: ${e.message}`);
    }
  }

  // ── PHASE 2: CREATE PRODUCTS & PRICES ─────────────────────────────────────
  log('PRODUCTS', 'Creating SaaS products and prices...');

  const starterProduct = await stripe.products.create({ name: 'Starter', description: 'For individuals and small projects' });
  const proProduct = await stripe.products.create({ name: 'Professional', description: 'For growing teams' });
  const businessProduct = await stripe.products.create({ name: 'Business', description: 'For scaling companies' });
  const enterpriseProduct = await stripe.products.create({ name: 'Enterprise', description: 'For large organizations' });

  const prices = {
    starterMonthly: await stripe.prices.create({ product: starterProduct.id, unit_amount: 2900, currency: 'usd', recurring: { interval: 'month' }, nickname: 'Starter Monthly' }),
    starterAnnual: await stripe.prices.create({ product: starterProduct.id, unit_amount: 29000, currency: 'usd', recurring: { interval: 'year' }, nickname: 'Starter Annual' }),
    proMonthly: await stripe.prices.create({ product: proProduct.id, unit_amount: 7900, currency: 'usd', recurring: { interval: 'month' }, nickname: 'Professional Monthly' }),
    proAnnual: await stripe.prices.create({ product: proProduct.id, unit_amount: 79000, currency: 'usd', recurring: { interval: 'year' }, nickname: 'Professional Annual' }),
    businessMonthly: await stripe.prices.create({ product: businessProduct.id, unit_amount: 19900, currency: 'usd', recurring: { interval: 'month' }, nickname: 'Business Monthly' }),
    businessAnnual: await stripe.prices.create({ product: businessProduct.id, unit_amount: 199000, currency: 'usd', recurring: { interval: 'year' }, nickname: 'Business Annual' }),
    enterpriseMonthly: await stripe.prices.create({ product: enterpriseProduct.id, unit_amount: 49900, currency: 'usd', recurring: { interval: 'month' }, nickname: 'Enterprise Monthly' }),
    enterpriseAnnual: await stripe.prices.create({ product: enterpriseProduct.id, unit_amount: 499000, currency: 'usd', recurring: { interval: 'year' }, nickname: 'Enterprise Annual' }),
  };

  // Tier order for upgrades/downgrades (monthly prices only)
  const tiers = [
    prices.starterMonthly,
    prices.proMonthly,
    prices.businessMonthly,
    prices.enterpriseMonthly,
  ];

  // Plan distribution for new customers: index into tiers
  const planForTier = (tierIdx) => {
    if (tierIdx === 3) return prices.enterpriseMonthly;
    // 20% chance of annual for non-enterprise
    if (Math.random() < 0.2) {
      return [prices.starterAnnual, prices.proAnnual, prices.businessAnnual][tierIdx];
    }
    return tiers[tierIdx];
  };

  log('PRODUCTS', `Created 4 products with 8 prices`);

  // ── PHASE 3: START DATE CALCULATION ──────────────────────────────────────
  const startDate = new Date();
  startDate.setUTCMonth(startDate.getUTCMonth() - 12);
  startDate.setUTCDate(1);
  startDate.setUTCHours(10, 0, 0, 0);
  const startTimestamp = Math.floor(startDate.getTime() / 1000);

  log('SIM', `Simulation starts at ${startDate.toISOString().split('T')[0]}`);

  // ── PHASE 4: MONTH-BY-MONTH SIMULATION ────────────────────────────────────
  const activeSubscriptions = [];
  const canceledCustomers = [];

  for (let month = 0; month < MONTHLY_SCHEDULE.length; month++) {
    const schedule = MONTHLY_SCHEDULE[month];
    const monthDate = new Date(startDate);
    monthDate.setUTCMonth(monthDate.getUTCMonth() + month);
    const monthTimestamp = Math.floor(monthDate.getTime() / 1000);
    const monthLabel = monthDate.toISOString().split('T')[0].slice(0, 7);

    console.log(`\n── Month ${monthLabel} ──────────────────────────────────`);

    // 1. Create new customers and their subscriptions
    for (const tierIdx of schedule.new) {
      if (customerIndex >= CUSTOMER_POOL.length) {
        log('WARN', 'Ran out of customer names');
        break;
      }
      const info = CUSTOMER_POOL[customerIndex++];

      // Get a clock with capacity (creates new one if needed, frozen at current month)
      const clockId = await getOrCreateClock(monthTimestamp);

      // Create test payment method + customer
      const pm = await stripe.paymentMethods.create({
        type: 'card',
        card: { token: 'tok_visa' },
      });
      const customer = await stripe.customers.create({
        name: info.name,
        email: info.email,
        test_clock: clockId,
        payment_method: pm.id,
        invoice_settings: { default_payment_method: pm.id },
      });

      const price = planForTier(tierIdx);
      const sub = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: price.id }],
      });

      activeSubscriptions.push({
        customerId: customer.id,
        customerName: info.name,
        subscriptionId: sub.id,
        tierIndex: tierIdx,
        priceId: price.id,
      });
      log('NEW', `${info.name} → ${['Starter', 'Pro', 'Business', 'Enterprise'][tierIdx]} (${price.nickname})`);
    }

    // 2. Upgrades
    const upgradeable = activeSubscriptions.filter(s => s.tierIndex < 3);
    for (let i = 0; i < schedule.upgrades && upgradeable.length > 0; i++) {
      const idx = Math.floor(Math.random() * upgradeable.length);
      const entry = upgradeable.splice(idx, 1)[0];
      const newTierIdx = Math.min(entry.tierIndex + 1, 3);
      const newPrice = tiers[newTierIdx];

      const sub = await stripe.subscriptions.retrieve(entry.subscriptionId);
      await stripe.subscriptions.update(entry.subscriptionId, {
        items: [{ id: sub.items.data[0].id, price: newPrice.id }],
        proration_behavior: 'create_prorations',
      });

      log('UPGRADE', `${entry.customerName}: ${['Starter', 'Pro', 'Business', 'Enterprise'][entry.tierIndex]} → ${['Starter', 'Pro', 'Business', 'Enterprise'][newTierIdx]}`);
      entry.tierIndex = newTierIdx;
      entry.priceId = newPrice.id;
    }

    // 3. Downgrades
    const downgradeable = activeSubscriptions.filter(s => s.tierIndex > 0);
    for (let i = 0; i < schedule.downgrades && downgradeable.length > 0; i++) {
      const idx = Math.floor(Math.random() * downgradeable.length);
      const entry = downgradeable.splice(idx, 1)[0];
      const newTierIdx = Math.max(entry.tierIndex - 1, 0);
      const newPrice = tiers[newTierIdx];

      const sub = await stripe.subscriptions.retrieve(entry.subscriptionId);
      await stripe.subscriptions.update(entry.subscriptionId, {
        items: [{ id: sub.items.data[0].id, price: newPrice.id }],
        proration_behavior: 'create_prorations',
      });

      log('DOWNGRADE', `${entry.customerName}: ${['Starter', 'Pro', 'Business', 'Enterprise'][entry.tierIndex]} → ${['Starter', 'Pro', 'Business', 'Enterprise'][newTierIdx]}`);
      entry.tierIndex = newTierIdx;
      entry.priceId = newPrice.id;
    }

    // 4. Churn
    for (let i = 0; i < schedule.churn && activeSubscriptions.length > 0; i++) {
      const idx = Math.floor(Math.random() * activeSubscriptions.length);
      const entry = activeSubscriptions.splice(idx, 1)[0];
      await stripe.subscriptions.cancel(entry.subscriptionId);
      canceledCustomers.push(entry);
      log('CHURN', `${entry.customerName} canceled (was ${['Starter', 'Pro', 'Business', 'Enterprise'][entry.tierIndex]})`);
    }

    // 5. Reactivations
    for (let i = 0; i < schedule.reactivations && canceledCustomers.length > 0; i++) {
      const idx = Math.floor(Math.random() * canceledCustomers.length);
      const entry = canceledCustomers.splice(idx, 1)[0];
      const reactiveTierIdx = Math.max(0, entry.tierIndex - (Math.random() < 0.5 ? 1 : 0));
      const price = tiers[reactiveTierIdx];

      const sub = await stripe.subscriptions.create({
        customer: entry.customerId,
        items: [{ price: price.id }],
      });

      activeSubscriptions.push({
        ...entry,
        subscriptionId: sub.id,
        tierIndex: reactiveTierIdx,
        priceId: price.id,
      });
      log('REACTIVATION', `${entry.customerName} reactivated → ${['Starter', 'Pro', 'Business', 'Enterprise'][reactiveTierIdx]}`);
    }

    // 6. Advance ALL clocks to next month
    const nextMonth = new Date(startDate);
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + month + 1);
    const nextTimestamp = Math.floor(nextMonth.getTime() / 1000);
    const nextLabel = nextMonth.toISOString().split('T')[0].slice(0, 7);
    await advanceAllClocks(nextTimestamp, nextLabel);

    log('STATS', `Active: ${activeSubscriptions.length}, Canceled: ${canceledCustomers.length}, Clocks: ${allClocks.length}`);
  }

  // ── PHASE 5: ADVANCE TO PRESENT ──────────────────────────────────────────
  const now = new Date();
  now.setUTCHours(10, 0, 0, 0);
  await advanceAllClocks(Math.floor(now.getTime() / 1000), 'present');
  log('CLOCK', 'All clocks advanced to present time');

  // ── PHASE 6: CLEAN DB & RE-BACKFILL ──────────────────────────────────────
  log('DB', 'Clearing existing DB records for this integration...');

  await prisma.mrrMovement.deleteMany({ where: { integrationId: INTEGRATION_ID } });
  await prisma.dailySnapshot.deleteMany({ where: { integrationId: INTEGRATION_ID } });
  await prisma.invoiceLineItem.deleteMany({ where: { invoice: { integrationId: INTEGRATION_ID } } });
  await prisma.charge.deleteMany({ where: { integrationId: INTEGRATION_ID } });
  await prisma.invoice.deleteMany({ where: { integrationId: INTEGRATION_ID } });
  await prisma.subscription.deleteMany({ where: { integrationId: INTEGRATION_ID } });
  await prisma.customer.deleteMany({ where: { integrationId: INTEGRATION_ID } });
  await prisma.price.deleteMany({ where: { integrationId: INTEGRATION_ID } });
  await prisma.product.deleteMany({ where: { integrationId: INTEGRATION_ID } });

  log('DB', 'DB cleared. Starting backfill...');

  const { startBackfill } = require('../services/backfill');
  await startBackfill(INTEGRATION_ID, ACCESS_TOKEN);

  log('DONE', 'Backfill complete!');

  // ── SUMMARY ───────────────────────────────────────────────────────────────
  console.log('\n══════════════════════════════════════════════════');
  console.log('  SEEDING COMPLETE');
  console.log('══════════════════════════════════════════════════');
  console.log(`  Customers created: ${customerIndex}`);
  console.log(`  Active subscriptions: ${activeSubscriptions.length}`);
  console.log(`  Canceled: ${canceledCustomers.length}`);
  console.log(`  Test clocks used: ${allClocks.length}`);
  console.log(`  Clock IDs: ${allClocks.map(c => c.id).join(', ')}`);
  console.log('══════════════════════════════════════════════════\n');

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('\n[FATAL]', err);
  await prisma.$disconnect();
  process.exit(1);
});
