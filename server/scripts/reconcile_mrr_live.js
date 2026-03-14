#!/usr/bin/env node

require("dotenv").config();

const fs = require("fs");
const path = require("path");
const stripe = require("../src/lib/stripe");
const prisma = require("../src/lib/prisma");
const { startBackfill } = require("../src/services/backfill");

function parseArgs(argv) {
  const parsed = {
    accountId: null,
    secretKey: null,
    integrationId: null,
    runBackfill: false,
    bootstrapLocal: false,
  };

  for (const arg of argv) {
    if (arg.startsWith("--account=")) {
      parsed.accountId = arg.split("=")[1] || null;
    } else if (arg.startsWith("--secret=")) {
      parsed.secretKey = arg.split("=")[1] || null;
    } else if (arg.startsWith("--integration=")) {
      parsed.integrationId = arg.split("=")[1] || null;
    } else if (arg === "--run-backfill") {
      parsed.runBackfill = true;
    } else if (arg === "--bootstrap-local") {
      parsed.bootstrapLocal = true;
    }
  }

  return parsed;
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

function toMoney(amount) {
  return Number((amount / 100).toFixed(2));
}

function isStripeCurrentMrrStatus(status) {
  return status === "active" || status === "past_due";
}

function isRecurringNonMetered(item) {
  return (
    !!item?.price?.recurring &&
    item.price.recurring.usage_type !== "metered"
  );
}

function isRecurringInvoiceLine(line, invoice) {
  const subDetails = line.parent?.subscription_item_details;
  if (!subDetails) return false;
  const isProration =
    invoice.billing_reason === "subscription_create"
      ? false
      : !!subDetails.proration;
  return !isProration && isRecurringNonMetered(line);
}

async function listAllSubscriptions(secretKey) {
  let hasMore = true;
  let startingAfter = undefined;
  const subscriptions = [];

  while (hasMore) {
    const page = await stripe.subscriptions.list(
      {
        limit: 100,
        status: "all",
        starting_after: startingAfter,
        expand: ["data.items.data.price"],
      },
      { apiKey: secretKey }
    );

    subscriptions.push(...page.data);
    hasMore = page.has_more;
    startingAfter = hasMore ? page.data[page.data.length - 1]?.id : undefined;
  }

  return subscriptions;
}

async function fetchStripeCurrentState(secretKey) {
  const subscriptions = await listAllSubscriptions(secretKey);
  const activeOrPastDue = subscriptions.filter((sub) =>
    isStripeCurrentMrrStatus(sub.status)
  );

  const bySubscription = new Map();
  const byCustomer = new Map();

  for (const sub of activeOrPastDue) {
    const recurringItems = (sub.items?.data || []).filter(isRecurringNonMetered);
    let mrr = 0;
    for (const item of recurringItems) {
      mrr += calculateMrr(
        item.price?.unit_amount || 0,
        item.price?.recurring?.interval || "month",
        item.price?.recurring?.interval_count || 1,
        item.quantity || 1
      );
    }

    const customerId =
      typeof sub.customer === "object" ? sub.customer?.id : sub.customer;
    const currency = sub.currency || recurringItems[0]?.price?.currency || null;

    bySubscription.set(sub.id, {
      subscriptionId: sub.id,
      customerId,
      status: sub.status,
      currency,
      mrr,
    });

    const customerKey = `${customerId}:${currency || "unknown"}`;
    const existing = byCustomer.get(customerKey) || {
      customerId,
      currency,
      currentMrr: 0,
      subscriptions: [],
    };
    existing.currentMrr += mrr;
    existing.subscriptions.push(sub.id);
    byCustomer.set(customerKey, existing);
  }

  return { subscriptions, activeOrPastDue, bySubscription, byCustomer };
}

async function fetchLatestPaidInvoiceState(secretKey, activeSubscriptions) {
  const bySubscription = new Map();

  for (const sub of activeSubscriptions) {
    let startingAfter = undefined;
    let found = false;

    while (!found) {
      const page = await stripe.invoices.list(
        {
          limit: 100,
          subscription: sub.id,
          status: "paid",
          starting_after: startingAfter,
          expand: ["data.lines.data.price"],
        },
        { apiKey: secretKey }
      );

      for (const invoice of page.data) {
        const recurringLines = (invoice.lines?.data || []).filter((line) =>
          isRecurringInvoiceLine(line, invoice)
        );
        const mrr = recurringLines.reduce((sum, line) => {
          return (
            sum +
            calculateMrr(
              line.price?.unit_amount || 0,
              line.price?.recurring?.interval || "month",
              line.price?.recurring?.interval_count || 1,
              line.quantity || 1
            )
          );
        }, 0);

        if (mrr > 0) {
          bySubscription.set(sub.id, {
            invoiceId: invoice.id,
            currency: invoice.currency || sub.currency || null,
            paidAt: invoice.status_transitions?.paid_at
              ? new Date(invoice.status_transitions.paid_at * 1000).toISOString()
              : null,
            mrr,
          });
          found = true;
          break;
        }
      }

      if (found || !page.has_more) {
        break;
      }
      startingAfter = page.data[page.data.length - 1]?.id;
    }
  }

  return bySubscription;
}

async function resolveIntegration(accountId, integrationId) {
  if (integrationId) {
    return prisma.integration.findUnique({
      where: { id: integrationId },
    });
  }

  if (!accountId) {
    return null;
  }

  return prisma.integration.findFirst({
    where: {
      provider: "stripe",
      platformId: accountId,
    },
  });
}

async function bootstrapLocalIntegration(accountId, secretKey) {
  const email = `reconcile+${accountId}@local.indiecator.test`;
  const projectName = `Reconcile ${accountId}`;

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name: `Reconcile ${accountId}`,
      subscriptionStatus: "active",
    },
    create: {
      email,
      name: `Reconcile ${accountId}`,
      subscriptionStatus: "active",
    },
  });

  let project = await prisma.project.findFirst({
    where: {
      userId: user.id,
      name: projectName,
    },
  });

  if (!project) {
    project = await prisma.project.create({
      data: {
        userId: user.id,
        name: projectName,
        homeCurrency: "USD",
        timezone: "UTC",
      },
    });
  }

  let integration = await prisma.integration.findFirst({
    where: {
      projectId: project.id,
      provider: "stripe",
      platformId: accountId,
    },
  });

  if (!integration) {
    integration = await prisma.integration.create({
      data: {
        projectId: project.id,
        provider: "stripe",
        platformId: accountId,
        accessToken: secretKey,
        isActive: true,
      },
    });
  } else if (integration.accessToken !== secretKey || !integration.isActive) {
    integration = await prisma.integration.update({
      where: { id: integration.id },
      data: {
        accessToken: secretKey,
        isActive: true,
      },
    });
  }

  return integration;
}

async function fetchLocalLedgerState(integrationId) {
  const latestRows = await prisma.$queryRaw`
    SELECT DISTINCT ON (m."subscriptionId")
      s.id AS "subscriptionId",
      s."platformId" AS "subscriptionPlatformId",
      s."customerId",
      c."platformId" AS "customerPlatformId",
      s.currency,
      s.status,
      s.mrr AS "subscriptionStateMrr",
      m.type AS "latestMovementType",
      m.amount AS "latestMovementAmount",
      m."newMrr" AS "ledgerMrr",
      m.date AS "latestMovementDate"
    FROM "Subscription" s
    LEFT JOIN "MrrMovement" m ON m."subscriptionId" = s.id
    LEFT JOIN "Customer" c ON c.id = s."customerId"
    WHERE s."integrationId" = ${integrationId}
    ORDER BY s.id, m.date DESC NULLS LAST, m."createdAt" DESC NULLS LAST
  `;

  const bySubscription = new Map();
  const byCustomer = new Map();

  for (const row of latestRows) {
    const ledgerMrr = Number(row.ledgerMrr || 0);
    const subscriptionStateMrr = Number(row.subscriptionStateMrr || 0);
    const currency = row.currency || "unknown";
    const customerPlatformId = row.customerPlatformId || row.customerId;

    bySubscription.set(row.subscriptionPlatformId, {
      subscriptionPlatformId: row.subscriptionPlatformId,
      customerPlatformId,
      currency,
      status: row.status,
      ledgerMrr,
      subscriptionStateMrr,
      latestMovementType: row.latestMovementType || null,
      latestMovementAmount: Number(row.latestMovementAmount || 0),
      latestMovementDate: row.latestMovementDate
        ? new Date(row.latestMovementDate).toISOString()
        : null,
    });

    const customerKey = `${customerPlatformId}:${currency}`;
    const existing = byCustomer.get(customerKey) || {
      customerPlatformId,
      currency,
      ledgerMrr: 0,
      subscriptionStateMrr: 0,
      subscriptions: [],
    };
    existing.ledgerMrr += ledgerMrr;
    existing.subscriptionStateMrr += subscriptionStateMrr;
    existing.subscriptions.push(row.subscriptionPlatformId);
    byCustomer.set(customerKey, existing);
  }

  return { bySubscription, byCustomer };
}

function buildSubscriptionMismatchReport({
  stripeCurrent,
  stripeLatestPaid,
  localState,
}) {
  const subscriptionIds = new Set([
    ...stripeCurrent.bySubscription.keys(),
    ...localState.bySubscription.keys(),
  ]);

  const mismatches = [];
  for (const subscriptionId of subscriptionIds) {
    const liveCurrent = stripeCurrent.bySubscription.get(subscriptionId) || null;
    const livePaid = stripeLatestPaid.get(subscriptionId) || null;
    const local = localState.bySubscription.get(subscriptionId) || null;

    const stripeCurrentMrr = liveCurrent?.mrr || 0;
    const stripePaidMrr = livePaid?.mrr || 0;
    const localLedgerMrr = local?.ledgerMrr || 0;
    const localSubscriptionMrr = local?.subscriptionStateMrr || 0;

    const mismatch =
      stripeCurrentMrr !== localLedgerMrr ||
      stripePaidMrr !== localLedgerMrr ||
      stripeCurrentMrr !== localSubscriptionMrr;

    if (!mismatch) continue;

    const hints = [];
    if (stripePaidMrr === localLedgerMrr && stripeCurrentMrr !== localLedgerMrr) {
      hints.push("ledger_matches_latest_paid_invoice");
    }
    if (
      stripeCurrentMrr === localSubscriptionMrr &&
      stripeCurrentMrr !== localLedgerMrr
    ) {
      hints.push("local_subscription_state_matches_live_current_state");
    }
    if (!livePaid && stripeCurrentMrr > 0) {
      hints.push("no_paid_recurring_invoice_found_for_current_subscription");
    }
    if (!local) {
      hints.push("missing_local_subscription_or_movement_state");
    }

    mismatches.push({
      subscriptionId,
      customerId:
        liveCurrent?.customerId ||
        local?.customerPlatformId ||
        null,
      currency:
        liveCurrent?.currency ||
        livePaid?.currency ||
        local?.currency ||
        null,
      status: liveCurrent?.status || local?.status || null,
      stripeCurrentMrr: toMoney(stripeCurrentMrr),
      stripeLatestPaidMrr: toMoney(stripePaidMrr),
      localLedgerMrr: toMoney(localLedgerMrr),
      localSubscriptionMrr: toMoney(localSubscriptionMrr),
      latestMovementType: local?.latestMovementType || null,
      latestMovementAmount: toMoney(local?.latestMovementAmount || 0),
      latestMovementDate: local?.latestMovementDate || null,
      hints,
    });
  }

  mismatches.sort((a, b) => {
    const deltaA = Math.abs(a.stripeCurrentMrr - a.localLedgerMrr);
    const deltaB = Math.abs(b.stripeCurrentMrr - b.localLedgerMrr);
    return deltaB - deltaA;
  });

  return mismatches;
}

function buildCustomerMismatchReport({ stripeCurrent, localState }) {
  const customerKeys = new Set([
    ...stripeCurrent.byCustomer.keys(),
    ...localState.byCustomer.keys(),
  ]);
  const mismatches = [];

  for (const key of customerKeys) {
    const live = stripeCurrent.byCustomer.get(key) || null;
    const local = localState.byCustomer.get(key) || null;

    const liveMrr = live?.currentMrr || 0;
    const localLedgerMrr = local?.ledgerMrr || 0;
    const localSubscriptionMrr = local?.subscriptionStateMrr || 0;

    if (
      liveMrr === localLedgerMrr &&
      liveMrr === localSubscriptionMrr
    ) {
      continue;
    }

    mismatches.push({
      customerId: live?.customerId || local?.customerPlatformId || null,
      currency: live?.currency || local?.currency || null,
      stripeCurrentMrr: toMoney(liveMrr),
      localLedgerMrr: toMoney(localLedgerMrr),
      localSubscriptionMrr: toMoney(localSubscriptionMrr),
      liveSubscriptions: live?.subscriptions || [],
      localSubscriptions: local?.subscriptions || [],
    });
  }

  mismatches.sort((a, b) => {
    const deltaA = Math.abs(a.stripeCurrentMrr - a.localLedgerMrr);
    const deltaB = Math.abs(b.stripeCurrentMrr - b.localLedgerMrr);
    return deltaB - deltaA;
  });

  return mismatches;
}

function summarizeByCurrency(map, field) {
  const summary = {};
  for (const row of map.values()) {
    const currency = row.currency || "unknown";
    summary[currency] = (summary[currency] || 0) + Number(row[field] || 0);
  }
  return Object.fromEntries(
    Object.entries(summary).map(([currency, amount]) => [currency, toMoney(amount)])
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const accountId = args.accountId || process.env.STRIPE_ACCOUNT_ID || null;
  const secretKey = args.secretKey || process.env.STRIPE_SECRET_KEY || null;

  if (!accountId || !secretKey) {
    throw new Error(
      "Usage: node scripts/reconcile_mrr_live.js --account=acct_xxx --secret=sk_xxx [--integration=uuid] [--run-backfill] [--bootstrap-local]"
    );
  }

  let integration = await resolveIntegration(accountId, args.integrationId);
  if (!integration && args.bootstrapLocal) {
    console.log(
      `[Reconcile] Bootstrapping a temporary local integration for ${accountId}...`
    );
    integration = await bootstrapLocalIntegration(accountId, secretKey);
  }

  if (!integration) {
    console.log(
      `[Reconcile] No local integration found for ${accountId}; direct Stripe comparison will run without local backfill data`
    );
  }
  if (args.runBackfill) {
    if (!integration) {
      throw new Error(
        `No local integration found for account ${accountId}; cannot run backfill`
      );
    }
    console.log(`[Reconcile] Running backfill for integration ${integration.id}...`);
    await startBackfill(integration.id, { restate: true });
  }

  console.log(`[Reconcile] Fetching live Stripe state for ${accountId}...`);
  const stripeCurrent = await fetchStripeCurrentState(secretKey);
  const stripeLatestPaid = await fetchLatestPaidInvoiceState(
    secretKey,
    stripeCurrent.activeOrPastDue
  );

  let localState = {
    bySubscription: new Map(),
    byCustomer: new Map(),
  };
  if (integration) {
    console.log(`[Reconcile] Loading local ledger state for ${integration.id}...`);
    localState = await fetchLocalLedgerState(integration.id);
  }

  const subscriptionMismatches = buildSubscriptionMismatchReport({
    stripeCurrent,
    stripeLatestPaid,
    localState,
  });
  const customerMismatches = buildCustomerMismatchReport({
    stripeCurrent,
    localState,
  });

  const report = {
    generatedAt: new Date().toISOString(),
    accountId,
    integrationId: integration?.id || null,
    ranBackfill: Boolean(args.runBackfill),
    stripeCurrentMrrByCurrency: summarizeByCurrency(
      stripeCurrent.bySubscription,
      "mrr"
    ),
    stripeLatestPaidMrrByCurrency: summarizeByCurrency(
      new Map(
        Array.from(stripeLatestPaid.entries()).map(([subscriptionId, row]) => [
          subscriptionId,
          { currency: row.currency, mrr: row.mrr },
        ])
      ),
      "mrr"
    ),
    localLedgerMrrByCurrency: summarizeByCurrency(
      new Map(
        Array.from(localState.bySubscription.entries()).map(([subscriptionId, row]) => [
          subscriptionId,
          { currency: row.currency, mrr: row.ledgerMrr },
        ])
      ),
      "mrr"
    ),
    localSubscriptionMrrByCurrency: summarizeByCurrency(
      new Map(
        Array.from(localState.bySubscription.entries()).map(([subscriptionId, row]) => [
          subscriptionId,
          { currency: row.currency, mrr: row.subscriptionStateMrr },
        ])
      ),
      "mrr"
    ),
    subscriptionMismatchCount: subscriptionMismatches.length,
    customerMismatchCount: customerMismatches.length,
    topSubscriptionMismatches: subscriptionMismatches.slice(0, 100),
    topCustomerMismatches: customerMismatches.slice(0, 100),
  };

  const outputDir = path.join(__dirname, "..", "reconciliation-reports");
  fs.mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(
    outputDir,
    `reconcile_${accountId}_${new Date().toISOString().replace(/[:.]/g, "-")}.json`
  );
  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2));

  console.log(`[Reconcile] Report written to ${outputPath}`);
  console.log("[Reconcile] Stripe current MRR by currency:", report.stripeCurrentMrrByCurrency);
  console.log(
    "[Reconcile] Stripe latest paid invoice MRR by currency:",
    report.stripeLatestPaidMrrByCurrency
  );
  console.log("[Reconcile] Local ledger MRR by currency:", report.localLedgerMrrByCurrency);
  console.log(
    "[Reconcile] Local subscription-state MRR by currency:",
    report.localSubscriptionMrrByCurrency
  );
  console.log(
    `[Reconcile] Subscription mismatches: ${report.subscriptionMismatchCount}, customer mismatches: ${report.customerMismatchCount}`
  );
}

main()
  .catch((error) => {
    console.error("[Reconcile] Failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
