/**
 * Best-effort reset for a Stripe test sandbox account.
 *
 * IMPORTANT:
 * - This script can clear mutable Stripe objects (active subs, customers,
 *   products, prices, test clocks, schedules).
 * - It cannot erase historical subscription records from Stripe.
 * - If the account already has subscription history, you still need a fresh
 *   Stripe test account for deterministic dashboard analytics.
 *
 * Usage:
 *   node src/scripts/reset-stripe-sandbox.js --dry-run
 *   node src/scripts/reset-stripe-sandbox.js --confirm
 */

require("dotenv").config();

const {
  createSeedStripeClient,
  formatStripeSandboxSummary,
  inspectStripeSandbox,
  resetStripeSandbox,
} = require("./lib/stripe-sandbox");

const args = new Set(process.argv.slice(2));

if (args.has("--help")) {
  console.log(
    [
      "Usage:",
      "  node src/scripts/reset-stripe-sandbox.js --dry-run",
      "  node src/scripts/reset-stripe-sandbox.js --confirm",
      "",
      "Flags:",
      "  --dry-run   Show what would be reset without changing Stripe",
      "  --confirm   Execute the reset",
    ].join("\n")
  );
  process.exit(0);
}

const dryRun = args.has("--dry-run");
const confirmed = args.has("--confirm");

if (!dryRun && !confirmed) {
  console.error(
    "Refusing to run without --confirm. Use --dry-run first if you want a preview."
  );
  process.exit(1);
}

async function main() {
  const stripe = createSeedStripeClient();

  const before = await inspectStripeSandbox(stripe);
  console.log(`[StripeReset] Before: ${formatStripeSandboxSummary(before)}`);

  const result = await resetStripeSandbox(stripe, {
    dryRun,
    logger: console,
  });

  if (dryRun) {
    console.log(
      "[StripeReset] Dry run only. No Stripe objects were modified."
    );
    return;
  }

  console.log(
    `[StripeReset] After: ${formatStripeSandboxSummary(result.postSummary)}`
  );

  if (result.postSummary.totalSubscriptions > 0) {
    console.warn(
      [
        "[StripeReset] Historical subscriptions still exist in Stripe.",
        "That history is immutable and will continue to contaminate Dashboard analytics.",
        "Use a fresh Stripe test account before running the seed if you need deterministic MRR/history.",
      ].join(" ")
    );
  }
}

main().catch((error) => {
  console.error("[StripeReset] Failed:", error.message);
  process.exit(1);
});
