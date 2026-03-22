#!/usr/bin/env node

require("dotenv").config();

const fs = require("fs");
const path = require("path");
const Stripe = require("stripe");
const { Prisma } = require("@prisma/client");
const prisma = require("../src/lib/prisma");
const {
  loadSubscriptionBillabilityMap,
} = require("../src/services/subscription-billability");
const {
  getLatestStatusesAsOf,
  buildStatusStateMap,
} = require("../src/services/subscriptionStatusHistory");

function parseArgs(argv) {
  const parsed = {
    accountId: null,
    secretKey: null,
    integrationId: null,
    outputDir: path.join(process.cwd(), "reconciliation-reports"),
  };

  for (const arg of argv) {
    if (arg.startsWith("--account=")) {
      parsed.accountId = arg.split("=")[1] || null;
    } else if (arg.startsWith("--secret=")) {
      parsed.secretKey = arg.split("=")[1] || null;
    } else if (arg.startsWith("--integration=")) {
      parsed.integrationId = arg.split("=")[1] || null;
    } else if (arg.startsWith("--output-dir=")) {
      parsed.outputDir = arg.split("=")[1] || parsed.outputDir;
    }
  }

  return parsed;
}

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toIso(value) {
  const date = toDate(value);
  return date ? date.toISOString() : null;
}

function centsToDecimal(cents) {
  return Number((Number(cents || 0) / 100).toFixed(2));
}

function normalizeCurrency(value, fallback = "usd") {
  return String(value || fallback).toUpperCase();
}

function calculateMrr(amount, interval, intervalCount = 1, quantity = 1) {
  const totalAmount = Number(amount || 0) * Number(quantity || 1);
  const intervalsPerMonth = {
    day: 30.44 / intervalCount,
    week: 4.35 / intervalCount,
    month: 1 / intervalCount,
    year: 1 / (12 * intervalCount),
  };
  return Math.round(totalAmount * (intervalsPerMonth[interval] || 1));
}

function isRecurringNonMeteredItem(item) {
  return !!item?.price?.recurring && item.price.recurring.usage_type !== "metered";
}

function isRecurringInvoiceLine(line, invoice) {
  const subDetails = line.parent?.subscription_item_details;
  if (!subDetails) return false;
  const isProration =
    invoice.billing_reason === "subscription_create"
      ? false
      : !!subDetails.proration;
  return !isProration && isRecurringNonMeteredItem(line);
}

function calculateSubscriptionCurrentMrr(subscription) {
  return (subscription.items?.data || []).reduce((sum, item) => {
    if (!isRecurringNonMeteredItem(item)) return sum;
    return (
      sum +
      calculateMrr(
        item.price?.unit_amount || 0,
        item.price?.recurring?.interval || "month",
        item.price?.recurring?.interval_count || 1,
        item.quantity || 1
      )
    );
  }, 0);
}

function calculateInvoiceRecurringMrr(invoice) {
  if ((Number(invoice.total) || 0) <= 0) return 0;
  return (invoice.lines?.data || []).reduce((sum, line) => {
    if (!isRecurringInvoiceLine(line, invoice)) return sum;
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
}

function addAmount(map, currency, amount) {
  const normalized = normalizeCurrency(currency);
  map.set(normalized, (map.get(normalized) || 0) + Number(amount || 0));
}

async function listAll(stripeClient, resource, params = {}, expand = []) {
  let hasMore = true;
  let startingAfter;
  const rows = [];

  while (hasMore) {
    const page = await stripeClient[resource].list({
      limit: 100,
      starting_after: startingAfter,
      ...params,
      ...(expand.length ? { expand } : {}),
    });

    rows.push(...page.data);
    hasMore = page.has_more;
    startingAfter = hasMore ? page.data[page.data.length - 1]?.id : undefined;
  }

  return rows;
}

function summarizeStripeStatusForMrr(status, subscription) {
  const pauseCollection = subscription.pause_collection || null;
  if (status === "paused") {
    return {
      countsTowardRawCurrentMrr: false,
      bucket: "true_paused",
      rationale:
        "Stripe true paused subscriptions stop generating invoices and should not count toward current MRR.",
    };
  }

  if (status === "unpaid") {
    return {
      countsTowardRawCurrentMrr: false,
      bucket: "unpaid",
      rationale:
        "Stripe unpaid subscriptions keep generating invoices, but payment attempts stop and they should not count toward current MRR.",
    };
  }

  if (status === "canceled" || status === "incomplete_expired") {
    return {
      countsTowardRawCurrentMrr: false,
      bucket: status,
      rationale: "Terminal status; should not count toward current MRR.",
    };
  }

  if (status === "past_due") {
    return {
      countsTowardRawCurrentMrr: true,
      bucket: pauseCollection ? "past_due_with_pause_collection" : "past_due",
      rationale:
        "Stripe docs treat past_due as still live for subscription state; invoices continue to generate until settings move it to unpaid/canceled or it is recovered.",
    };
  }

  if (status === "active") {
    return {
      countsTowardRawCurrentMrr: true,
      bucket: pauseCollection ? "active_with_pause_collection" : "active",
      rationale:
        "Stripe docs treat active as live. pause_collection changes collection behavior but not the subscription status.",
    };
  }

  return {
    countsTowardRawCurrentMrr: false,
    bucket: status || "unknown",
    rationale: "Status is not in Stripe's normal current-MRR live set.",
  };
}

function classifyInvoiceState(invoice) {
  const recurringMrr = calculateInvoiceRecurringMrr(invoice);
  const status = String(invoice.status || "unknown").toLowerCase();
  const hasRecurringLines = recurringMrr > 0;
  const collectionMethod = invoice.collection_method || null;
  const attempted = Boolean(invoice.attempted);

  let classification = "non_recurring";
  let rationale = "Invoice does not represent committed recurring MRR.";

  if (hasRecurringLines && status === "paid") {
    classification = "committed_recurring";
    rationale = "Paid recurring invoice; this is a committed recurring billing event.";
  } else if (hasRecurringLines && status === "draft") {
    classification = "draft_recurring";
    rationale = "Recurring invoice exists but is still draft; not a committed MRR event yet.";
  } else if (hasRecurringLines && status === "open") {
    classification = attempted
      ? "open_recurring_payment_pending_or_failed"
      : "open_recurring_awaiting_attempt";
    rationale =
      attempted
        ? "Recurring invoice is open after an attempt or payment failure; subscription may be past_due/unpaid depending on Stripe settings."
        : "Recurring invoice is open and awaiting collection/finalization.";
  } else if (hasRecurringLines && status === "uncollectible") {
    classification = "uncollectible_recurring";
    rationale = "Recurring invoice has become uncollectible; this is strong evidence of non-paying state.";
  } else if (hasRecurringLines && status === "void") {
    classification = "void_recurring";
    rationale = "Recurring invoice was voided; it should not count as committed MRR.";
  }

  return {
    recurringMrr,
    classification,
    rationale,
    collectionMethod,
  };
}

async function resolveLocalIntegration(accountId, integrationId) {
  if (integrationId) {
    return prisma.integration.findUnique({
      where: { id: integrationId },
      select: {
        id: true,
        platformId: true,
        provider: true,
        isActive: true,
        accessToken: true,
      },
    });
  }

  return prisma.integration.findFirst({
    where: {
      provider: "stripe",
      platformId: accountId,
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      platformId: true,
      provider: true,
      isActive: true,
      accessToken: true,
    },
  });
}

async function loadLocalState(integrationId) {
  if (!integrationId) {
    return {
      subscriptionsByPlatformId: new Map(),
      latestMovementBySubscriptionId: new Map(),
      statusHistoryBySubscriptionId: new Map(),
      movementsByInvoicePlatformId: new Map(),
      billabilityBySubscriptionId: new Map(),
      latestStatusesBySubscriptionId: new Map(),
      latestSnapshotByCurrency: [],
    };
  }

  const [subscriptions, latestMovements, statusHistory, latestStatuses, latestSnapshot] =
    await Promise.all([
      prisma.subscription.findMany({
        where: { integrationId },
        include: {
          customer: { select: { name: true, email: true, platformId: true } },
          price: { select: { nickname: true, platformId: true, product: { select: { name: true } } } },
        },
      }),
      prisma.$queryRaw`
        SELECT DISTINCT ON (m."subscriptionId")
          m.*
        FROM "MrrMovement" m
        WHERE m."integrationId" = ${integrationId}
        ORDER BY m."subscriptionId", m.date DESC, m."createdAt" DESC
      `,
      prisma.subscriptionStatusHistory.findMany({
        where: { integrationId },
        orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }],
      }),
      getLatestStatusesAsOf(integrationId, new Date(), prisma),
      prisma.dailySnapshot.findMany({
        where: { integrationId, date: { lte: new Date() } },
        orderBy: [{ date: "desc" }],
        take: 20,
      }),
    ]);

  const latestMovementBySubscriptionId = new Map(
    latestMovements.map((row) => [row.subscriptionId, row])
  );
  const statusHistoryBySubscriptionId = new Map();
  for (const row of statusHistory) {
    const existing = statusHistoryBySubscriptionId.get(row.subscriptionId) || [];
    existing.push({
      id: row.id,
      status: row.status,
      pauseCollectionBehavior: row.pauseCollectionBehavior || null,
      pauseCollectionResumesAt: toIso(row.pauseCollectionResumesAt),
      effectiveAt: toIso(row.effectiveAt),
      source: row.source,
      sourceId: row.sourceId,
      dedupeKey: row.dedupeKey,
      createdAt: toIso(row.createdAt),
    });
    statusHistoryBySubscriptionId.set(row.subscriptionId, existing);
  }

  const latestStatusesBySubscriptionId = buildStatusStateMap(latestStatuses);

  const billabilityBySubscriptionId = await loadSubscriptionBillabilityMap(subscriptions, {
    asOf: new Date(),
    dbClient: prisma,
    ledgerMrrMap: latestMovementBySubscriptionId,
    statusMap: latestStatusesBySubscriptionId,
  });

  const subscriptionsByPlatformId = new Map(
    subscriptions.map((sub) => [sub.platformId, sub])
  );

  const movements = await prisma.mrrMovement.findMany({
    where: { integrationId },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  const movementsByInvoicePlatformId = new Map();
  for (const movement of movements) {
    if (!movement.sourcePlatformId) continue;
    const list = movementsByInvoicePlatformId.get(movement.sourcePlatformId) || [];
    list.push({
      id: movement.id,
      type: movement.type,
      source: movement.source,
      date: toIso(movement.date),
      amount: movement.amount,
      previousMrr: movement.previousMrr,
      newMrr: movement.newMrr,
      currency: movement.currency,
      previousPriceId: movement.previousPriceId,
      newPriceId: movement.newPriceId,
      churnReason: movement.churnReason,
      createdAt: toIso(movement.createdAt),
    });
    movementsByInvoicePlatformId.set(movement.sourcePlatformId, list);
  }

  const latestSnapshotDate = latestSnapshot[0]?.date || null;
  const latestSnapshotByCurrency = latestSnapshotDate
    ? latestSnapshot
        .filter((row) => row.date.getTime() === latestSnapshotDate.getTime())
        .map((row) => ({
          date: toIso(row.date),
          currency: normalizeCurrency(row.currency),
          mrr: row.mrr,
          newMrr: row.newMrr,
          expansionMrr: row.expansionMrr,
          contractionMrr: row.contractionMrr,
          churnedMrr: row.churnedMrr,
          reactivationMrr: row.reactivationMrr,
          activeSubscriptions: row.activeSubscriptions,
          activeCustomers: row.activeCustomers,
        }))
    : [];

  return {
    subscriptionsByPlatformId,
    latestMovementBySubscriptionId,
    statusHistoryBySubscriptionId,
    movementsByInvoicePlatformId,
    billabilityBySubscriptionId,
    latestStatusesBySubscriptionId,
    latestSnapshotByCurrency,
  };
}

function mapStripeInvoice(invoice) {
  const invoiceState = classifyInvoiceState(invoice);
  return {
    id: invoice.id,
    status: invoice.status,
    billingReason: invoice.billing_reason || null,
    collectionMethod: invoice.collection_method || null,
    autoAdvance: invoice.auto_advance ?? null,
    attemptCount: invoice.attempt_count ?? 0,
    attempted: Boolean(invoice.attempted),
    currency: normalizeCurrency(invoice.currency),
    total: invoice.total || 0,
    amountDue: invoice.amount_due || 0,
    amountPaid: invoice.amount_paid || 0,
    amountRemaining: invoice.amount_remaining || 0,
    recurringMrr: invoiceState.recurringMrr,
    classification: invoiceState.classification,
    rationale: invoiceState.rationale,
    createdAt: invoice.created ? new Date(invoice.created * 1000).toISOString() : null,
    finalizedAt: invoice.status_transitions?.finalized_at
      ? new Date(invoice.status_transitions.finalized_at * 1000).toISOString()
      : null,
    paidAt: invoice.status_transitions?.paid_at
      ? new Date(invoice.status_transitions.paid_at * 1000).toISOString()
      : null,
    markedUncollectibleAt: invoice.status_transitions?.marked_uncollectible_at
      ? new Date(invoice.status_transitions.marked_uncollectible_at * 1000).toISOString()
      : null,
    voidedAt: invoice.status_transitions?.voided_at
      ? new Date(invoice.status_transitions.voided_at * 1000).toISOString()
      : null,
    dueDate: invoice.due_date ? new Date(invoice.due_date * 1000).toISOString() : null,
    nextPaymentAttempt: invoice.next_payment_attempt
      ? new Date(invoice.next_payment_attempt * 1000).toISOString()
      : null,
    periodStart: invoice.period_start ? new Date(invoice.period_start * 1000).toISOString() : null,
    periodEnd: invoice.period_end ? new Date(invoice.period_end * 1000).toISOString() : null,
    customerId: typeof invoice.customer === "object" ? invoice.customer?.id : invoice.customer,
    customerName: typeof invoice.customer === "object" ? invoice.customer?.name || null : null,
    hostedInvoiceUrl: invoice.hosted_invoice_url || null,
    invoicePdf: invoice.invoice_pdf || null,
    lineSummary: (invoice.lines?.data || []).map((line) => ({
      id: line.id,
      amount: line.amount || 0,
      currency: normalizeCurrency(line.currency || invoice.currency),
      description: line.description || null,
      periodStart: line.period?.start ? new Date(line.period.start * 1000).toISOString() : null,
      periodEnd: line.period?.end ? new Date(line.period.end * 1000).toISOString() : null,
      isSubscription: Boolean(line.parent?.subscription_item_details),
      isProration: Boolean(line.parent?.subscription_item_details?.proration),
      priceId: line.price?.id || null,
      unitAmount: line.price?.unit_amount || 0,
      interval: line.price?.recurring?.interval || null,
      intervalCount: line.price?.recurring?.interval_count || null,
      quantity: line.quantity || 1,
      usageType: line.price?.recurring?.usage_type || null,
      recurringMrr: isRecurringInvoiceLine(line, invoice)
        ? calculateMrr(
            line.price?.unit_amount || 0,
            line.price?.recurring?.interval || "month",
            line.price?.recurring?.interval_count || 1,
            line.quantity || 1
          )
        : 0,
    })),
  };
}

function renderDocFindings() {
  return [
    {
      topic: "true_paused",
      takeaway:
        "Stripe true paused subscriptions stop generating invoices and should not count toward current MRR.",
      source: "https://docs.stripe.com/billing/subscriptions/pause",
    },
    {
      topic: "past_due",
      takeaway:
        "Stripe past_due subscriptions continue generating invoices; they are not churn yet and can return to active when the latest invoice is paid.",
      source: "https://docs.stripe.com/billing/subscriptions/overview",
    },
    {
      topic: "unpaid",
      takeaway:
        "Stripe unpaid subscriptions keep generating invoices but payment attempts stop; revoke service and do not count them toward current MRR.",
      source: "https://docs.stripe.com/billing/subscriptions/overview",
    },
    {
      topic: "pause_collection",
      takeaway:
        "pause_collection stops collecting payment but does not change subscription status; Stripe recommends using subscription.status, not pause_collection, as the service-access trigger.",
      source: "https://docs.stripe.com/billing/subscriptions/cancel",
    },
    {
      topic: "event_retention",
      takeaway:
        "Stripe List events / Retrieve event APIs expose up to the last 30 days of raw event payloads, while Workbench shows up to 13 months in the dashboard.",
      source: "https://docs.stripe.com/event-destinations",
    },
  ];
}

function buildMarkdownReport(report) {
  const lines = [];
  lines.push(`# Stripe Connected Account Audit`);
  lines.push("");
  lines.push(`- Account: ${report.account.id}`);
  lines.push(`- Business Name: ${report.account.businessName || "n/a"}`);
  lines.push(`- Country: ${report.account.country || "n/a"}`);
  lines.push(`- Default Currency: ${report.account.defaultCurrency || "n/a"}`);
  lines.push(`- Generated At: ${report.generatedAt}`);
  lines.push(`- Local Integration: ${report.localIntegration?.id || "not found"}`);
  lines.push("");
  lines.push(`## Stripe Semantics Used`);
  lines.push("");
  for (const finding of report.docFindings) {
    lines.push(`- **${finding.topic}**: ${finding.takeaway} Source: ${finding.source}`);
  }
  lines.push("");
  lines.push(`## Account Summary`);
  lines.push("");
  lines.push(`- Total subscriptions: ${report.summary.totalSubscriptions}`);
  lines.push(`- Stripe current-MRR-eligible subscriptions (active + past_due): ${report.summary.currentMrrEligibleSubscriptions}`);
  lines.push(`- True paused subscriptions: ${report.summary.truePausedSubscriptions}`);
  lines.push(`- pause_collection subscriptions: ${report.summary.pauseCollectionSubscriptions}`);
  lines.push(`- Latest recurring invoice is draft: ${report.summary.latestDraftRecurringSubscriptions}`);
  lines.push(`- Latest recurring invoice is open: ${report.summary.latestOpenRecurringSubscriptions}`);
  lines.push(`- Local app billing-suspended subscriptions: ${report.summary.localBillingSuspendedSubscriptions}`);
  lines.push(`- Local app billing-suspended MRR by currency: ${JSON.stringify(report.summary.localBillingSuspendedMrrByCurrency)}`);
  lines.push(`- Stripe raw current MRR by currency: ${JSON.stringify(report.summary.stripeCurrentMrrByCurrency)}`);
  lines.push(`- Stripe latest paid recurring invoice MRR by currency: ${JSON.stringify(report.summary.stripeLatestPaidInvoiceMrrByCurrency)}`);
  if (report.localIntegration) {
    lines.push(`- Local latest snapshot by currency: ${JSON.stringify(report.summary.localLatestSnapshotMrrByCurrency)}`);
  }
  lines.push("");
  lines.push(`## Top-Level Findings`);
  lines.push("");
  for (const finding of report.topLevelFindings) {
    lines.push(`- ${finding}`);
  }
  lines.push("");
  lines.push(`## Subscriptions`);
  lines.push("");

  for (const subscription of report.subscriptions) {
    lines.push(`### ${subscription.customerName || subscription.customerEmail || subscription.subscriptionId}`);
    lines.push("");
    lines.push(`- Subscription ID: ${subscription.subscriptionId}`);
    lines.push(`- Customer ID: ${subscription.customerId || "n/a"}`);
    lines.push(`- Customer Email: ${subscription.customerEmail || "n/a"}`);
    lines.push(`- Current Stripe Status: ${subscription.currentStatus}`);
    lines.push(`- Current MRR: ${subscription.currentMrrDisplay}`);
    lines.push(`- Currency: ${subscription.currency}`);
    lines.push(`- pause_collection: ${subscription.pauseCollectionDescription || "none"}`);
    lines.push(`- Stripe current-MRR treatment: ${subscription.stripeCurrentMrrTreatment.bucket}`);
    lines.push(`- Stripe rationale: ${subscription.stripeCurrentMrrTreatment.rationale}`);
    lines.push(`- Recommended analytics bucket: ${subscription.recommendedAnalyticsBucket}`);
    if (subscription.local) {
      lines.push(`- Local subscription status: ${subscription.local.subscriptionStatus}`);
      lines.push(`- Local latest movement MRR: ${subscription.local.latestMovementMrrDisplay || "n/a"}`);
      lines.push(`- Local billability: ${subscription.local.billability?.billingState || "n/a"}`);
      lines.push(`- Local countsTowardMrr: ${subscription.local.billability?.countsTowardMrr}`);
      lines.push(`- Local hasBillingSuspended: ${subscription.local.billability?.hasBillingSuspended}`);
    }
    lines.push(`- Latest recurring invoice summary: ${subscription.latestRecurringInvoiceSummary}`);
    lines.push(`- Current-state explanation: ${subscription.currentStateExplanation}`);
    lines.push("");
    lines.push(`#### Status / lifecycle timeline`);
    for (const row of subscription.statusTimeline) {
      lines.push(`- ${row.effectiveAt}: ${row.status} (${row.source || "unknown"})`);
    }
    if (subscription.statusTimeline.length === 0) {
      lines.push(`- No local status history rows available.`);
    }
    lines.push("");
    lines.push(`#### Invoice timeline`);
    for (const invoice of subscription.invoices) {
      const movementText = invoice.localMovements.length
        ? invoice.localMovements
            .map((movement) => `${movement.type} ${normalizeCurrency(movement.currency)} ${centsToDecimal(movement.newMrr)}`)
            .join(", ")
        : "no local movement";
      lines.push(`- ${invoice.createdAt || "n/a"} | ${invoice.id} | status=${invoice.status} | reason=${invoice.billingReason || "n/a"} | total=${centsToDecimal(invoice.total)} ${invoice.currency} | recurringMrr=${centsToDecimal(invoice.recurringMrr)} ${invoice.currency} | class=${invoice.classification} | local=${movementText}`);
    }
    if (subscription.invoices.length === 0) {
      lines.push(`- No invoices found for this subscription.`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.accountId) {
    throw new Error(
      "Usage: node scripts/audit_connected_account_subscription_states.js --account=acct_xxx [--secret=sk_xxx] [--integration=uuid] [--output-dir=/path]"
    );
  }

  const localIntegration = await resolveLocalIntegration(args.accountId, args.integrationId);
  const secretKey = args.secretKey || localIntegration?.accessToken || null;
  if (!secretKey) {
    throw new Error(
      "Provide --secret=<Stripe secret key or connected account access token>, or pass --integration for a locally stored token"
    );
  }

  const stripeClient = new Stripe(secretKey, { apiVersion: "2023-10-16" });
  const account = await stripeClient.accounts.retrieve();

  const [stripeSubscriptions, stripeInvoices, stripeCharges, localState] = await Promise.all([
    listAll(stripeClient, "subscriptions", { status: "all" }, ["data.items.data.price", "data.customer"]),
    listAll(stripeClient, "invoices", {}, ["data.lines.data.price", "data.customer"]),
    listAll(stripeClient, "charges", {}, ["data.balance_transaction", "data.invoice", "data.customer"]),
    loadLocalState(localIntegration?.id || null),
  ]);

  const invoicesBySubscriptionId = new Map();
  for (const invoice of stripeInvoices) {
    const subscriptionId =
      (typeof invoice.subscription === "object" ? invoice.subscription?.id : invoice.subscription) ||
      invoice.parent?.subscription_details?.subscription ||
      invoice.lines?.data?.[0]?.subscription ||
      null;
    if (!subscriptionId) continue;
    const list = invoicesBySubscriptionId.get(subscriptionId) || [];
    list.push(invoice);
    invoicesBySubscriptionId.set(subscriptionId, list);
  }

  const chargesByInvoiceId = new Map();
  for (const charge of stripeCharges) {
    const invoiceId = typeof charge.invoice === "object" ? charge.invoice?.id : charge.invoice;
    if (!invoiceId) continue;
    const list = chargesByInvoiceId.get(invoiceId) || [];
    list.push({
      id: charge.id,
      status: charge.status,
      amount: charge.amount || 0,
      amountRefunded: charge.amount_refunded || 0,
      currency: normalizeCurrency(charge.currency),
      createdAt: charge.created ? new Date(charge.created * 1000).toISOString() : null,
      paid: charge.paid ?? null,
      failureCode: charge.failure_code || null,
      failureMessage: charge.failure_message || null,
      invoiceId,
    });
    chargesByInvoiceId.set(invoiceId, list);
  }

  const stripeCurrentMrrByCurrency = new Map();
  const stripeLatestPaidInvoiceMrrByCurrency = new Map();
  const localLatestSnapshotMrrByCurrency = Object.fromEntries(
    (localState.latestSnapshotByCurrency || []).map((row) => [row.currency, centsToDecimal(row.mrr)])
  );
  const localBillingSuspendedMrrByCurrency = new Map();

  const reportSubscriptions = [];

  for (const subscription of stripeSubscriptions) {
    const subscriptionId = subscription.id;
    const customerId = typeof subscription.customer === "object" ? subscription.customer?.id : subscription.customer;
    const customerName = typeof subscription.customer === "object" ? subscription.customer?.name || null : null;
    const customerEmail = typeof subscription.customer === "object" ? subscription.customer?.email || null : null;
    const currency = normalizeCurrency(subscription.currency || subscription.items?.data?.[0]?.price?.currency || "usd");
    const currentMrr = calculateSubscriptionCurrentMrr(subscription);
    const currentMrrTreatment = summarizeStripeStatusForMrr(subscription.status, subscription);
    if (currentMrrTreatment.countsTowardRawCurrentMrr) {
      addAmount(stripeCurrentMrrByCurrency, currency, currentMrr);
    }

    const localSubscription = localState.subscriptionsByPlatformId.get(subscriptionId) || null;
    const localBillability = localSubscription
      ? localState.billabilityBySubscriptionId.get(localSubscription.id) || null
      : null;
    if (localBillability?.hasBillingSuspended) {
      addAmount(
        localBillingSuspendedMrrByCurrency,
        currency,
        localBillability.ledgerMrr || 0
      );
    }

    const invoices = (invoicesBySubscriptionId.get(subscriptionId) || []).sort(
      (left, right) => (left.created || 0) - (right.created || 0)
    );
    const mappedInvoices = invoices.map(mapStripeInvoice);

    let latestRecurringInvoice = null;
    let latestPaidRecurringInvoice = null;
    for (const invoice of [...mappedInvoices].reverse()) {
      if (!latestRecurringInvoice && invoice.recurringMrr > 0) {
        latestRecurringInvoice = invoice;
      }
      if (!latestPaidRecurringInvoice && invoice.recurringMrr > 0 && invoice.status === "paid") {
        latestPaidRecurringInvoice = invoice;
      }
      if (latestRecurringInvoice && latestPaidRecurringInvoice) break;
    }

    if (latestPaidRecurringInvoice) {
      addAmount(
        stripeLatestPaidInvoiceMrrByCurrency,
        latestPaidRecurringInvoice.currency,
        latestPaidRecurringInvoice.recurringMrr
      );
    }

    const statusTimeline = localSubscription
      ? localState.statusHistoryBySubscriptionId.get(localSubscription.id) || []
      : [];

    const pauseCollectionDescription = subscription.pause_collection
      ? `${subscription.pause_collection.behavior || "unknown"}${subscription.pause_collection.resumes_at ? ` until ${new Date(subscription.pause_collection.resumes_at * 1000).toISOString()}` : ""}`
      : null;

    let recommendedAnalyticsBucket = "count_as_current_mrr";
    if (subscription.status === "paused") {
      recommendedAnalyticsBucket = "true_paused_remove_from_mrr_not_churn";
    } else if (subscription.status === "canceled") {
      recommendedAnalyticsBucket =
        "canceled_terminal_churn_if_committed_otherwise_uncommitted_cancel";
    } else if (subscription.status === "unpaid") {
      recommendedAnalyticsBucket = "unpaid_remove_from_mrr_and_track_nonpaying_terminal";
    } else if (subscription.pause_collection?.behavior === "keep_as_draft") {
      recommendedAnalyticsBucket = "collection_paused_keep_as_draft_remove_from_committed_mrr_not_churn";
    } else if (subscription.status === "past_due") {
      recommendedAnalyticsBucket = "past_due_keep_in_mrr_mark_at_risk";
    }

    let currentStateExplanation = currentMrrTreatment.rationale;
    if (latestRecurringInvoice?.classification === "draft_recurring") {
      currentStateExplanation += " Latest recurring invoice is draft, so invoice-backed committed billing has not occurred for the latest cycle.";
    } else if (latestRecurringInvoice?.classification === "open_recurring_payment_pending_or_failed") {
      currentStateExplanation += " Latest recurring invoice is open after an attempt, which aligns with past_due/unpaid handling rather than churn.";
    }
    if (subscription.pause_collection?.behavior) {
      currentStateExplanation += ` pause_collection.behavior=${subscription.pause_collection.behavior}.`;
    }

    const localSection = localSubscription
      ? {
          subscriptionId: localSubscription.id,
          subscriptionStatus: localSubscription.status,
          latestStatusHistoryStatus:
            localState.latestStatusesBySubscriptionId.get(localSubscription.id)?.status ||
            null,
          latestMovement: localState.latestMovementBySubscriptionId.get(localSubscription.id)
            ? {
                type: localState.latestMovementBySubscriptionId.get(localSubscription.id).type,
                date: toIso(localState.latestMovementBySubscriptionId.get(localSubscription.id).date),
                previousMrr: localState.latestMovementBySubscriptionId.get(localSubscription.id).previousMrr,
                newMrr: localState.latestMovementBySubscriptionId.get(localSubscription.id).newMrr,
                currency: normalizeCurrency(localState.latestMovementBySubscriptionId.get(localSubscription.id).currency || currency),
              }
            : null,
          latestMovementMrrDisplay: localState.latestMovementBySubscriptionId.get(localSubscription.id)
            ? `${normalizeCurrency(localState.latestMovementBySubscriptionId.get(localSubscription.id).currency || currency)} ${centsToDecimal(localState.latestMovementBySubscriptionId.get(localSubscription.id).newMrr)}`
            : null,
          billability: localBillability,
        }
      : null;

    const invoiceRowsWithLocal = mappedInvoices.map((invoice) => ({
      ...invoice,
      chargeAttempts: chargesByInvoiceId.get(invoice.id) || [],
      localMovements: localState.movementsByInvoicePlatformId.get(invoice.id) || [],
    }));

    reportSubscriptions.push({
      subscriptionId,
      customerId,
      customerName,
      customerEmail,
      currentStatus: subscription.status,
      currency,
      currentMrr,
      currentMrrDisplay: `${currency} ${centsToDecimal(currentMrr)}`,
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      cancelAt: subscription.cancel_at ? new Date(subscription.cancel_at * 1000).toISOString() : null,
      canceledAt: subscription.canceled_at ? new Date(subscription.canceled_at * 1000).toISOString() : null,
      endedAt: subscription.ended_at ? new Date(subscription.ended_at * 1000).toISOString() : null,
      currentPeriodStart: subscription.current_period_start
        ? new Date(subscription.current_period_start * 1000).toISOString()
        : null,
      currentPeriodEnd: subscription.current_period_end
        ? new Date(subscription.current_period_end * 1000).toISOString()
        : null,
      pauseCollection: subscription.pause_collection || null,
      pauseCollectionDescription,
      stripeCurrentMrrTreatment: currentMrrTreatment,
      recommendedAnalyticsBucket,
      latestRecurringInvoiceSummary: latestRecurringInvoice
        ? `${latestRecurringInvoice.id} status=${latestRecurringInvoice.status} class=${latestRecurringInvoice.classification} recurringMrr=${currency} ${centsToDecimal(latestRecurringInvoice.recurringMrr)}`
        : "no recurring invoices found",
      latestPaidRecurringInvoiceId: latestPaidRecurringInvoice?.id || null,
      currentStateExplanation,
      itemSummary: (subscription.items?.data || []).map((item) => ({
        id: item.id,
        priceId: item.price?.id || null,
        nickname: item.price?.nickname || null,
        productId: typeof item.price?.product === "object" ? item.price?.product?.id : item.price?.product || null,
        amount: item.price?.unit_amount || 0,
        currency: normalizeCurrency(item.price?.currency || currency),
        interval: item.price?.recurring?.interval || null,
        intervalCount: item.price?.recurring?.interval_count || null,
        usageType: item.price?.recurring?.usage_type || null,
        quantity: item.quantity || 1,
        itemMrr: isRecurringNonMeteredItem(item)
          ? calculateMrr(
              item.price?.unit_amount || 0,
              item.price?.recurring?.interval || "month",
              item.price?.recurring?.interval_count || 1,
              item.quantity || 1
            )
          : 0,
      })),
      statusTimeline,
      invoices: invoiceRowsWithLocal,
      local: localSection,
    });
  }

  reportSubscriptions.sort((a, b) => {
    if (b.currentMrr !== a.currentMrr) return b.currentMrr - a.currentMrr;
    return String(a.subscriptionId).localeCompare(String(b.subscriptionId));
  });

  const latestDraftRecurringSubscriptions = reportSubscriptions.filter(
    (sub) => sub.invoices.length && sub.latestRecurringInvoiceSummary.includes("class=draft_recurring")
  ).length;
  const latestOpenRecurringSubscriptions = reportSubscriptions.filter(
    (sub) => sub.invoices.length && sub.latestRecurringInvoiceSummary.includes("class=open_recurring")
  ).length;
  const truePausedSubscriptions = reportSubscriptions.filter(
    (sub) => sub.currentStatus === "paused"
  ).length;
  const pauseCollectionSubscriptions = reportSubscriptions.filter(
    (sub) => Boolean(sub.pauseCollection)
  ).length;
  const currentMrrEligibleSubscriptions = reportSubscriptions.filter(
    (sub) => sub.stripeCurrentMrrTreatment.countsTowardRawCurrentMrr
  ).length;
  const localBillingSuspendedSubscriptions = reportSubscriptions.filter(
    (sub) => sub.local?.billability?.hasBillingSuspended
  ).length;

  const topLevelFindings = [];
  if (truePausedSubscriptions === 0) {
    topLevelFindings.push(
      "No subscriptions are in Stripe's true paused status right now. If invoices are still being generated, those subscriptions are not true paused by Stripe's definition."
    );
  }
  if (pauseCollectionSubscriptions > 0) {
    topLevelFindings.push(
      `${pauseCollectionSubscriptions} subscriptions have pause_collection set. These are operationally distinct from true paused subscriptions because billing can continue to advance while collection is paused.`
    );
  }
  if (latestDraftRecurringSubscriptions > 0) {
    topLevelFindings.push(
      `${latestDraftRecurringSubscriptions} subscriptions currently have a latest recurring invoice in draft. These should not be treated as committed recurring invoice events, and they should not automatically be labeled churn.`
    );
  }
  if (localBillingSuspendedSubscriptions > 0) {
    topLevelFindings.push(
      `Our local app marks ${localBillingSuspendedSubscriptions} subscriptions as billing suspended from exact Stripe pause_collection.keep_as_draft metadata, not a draft-age heuristic.`
    );
  }
  topLevelFindings.push(
    "Stripe's durable object model distinguishes true paused, pause_collection, past_due, and unpaid. The app should keep those separate instead of using one paused-style label for stale draft billing."
  );

  const report = {
    generatedAt: new Date().toISOString(),
    account: {
      id: account.id,
      businessName: account.business_profile?.name || account.settings?.dashboard?.display_name || null,
      country: account.country || null,
      defaultCurrency: account.default_currency ? normalizeCurrency(account.default_currency) : null,
      email: account.email || null,
    },
    localIntegration,
    docFindings: renderDocFindings(),
    summary: {
      totalSubscriptions: reportSubscriptions.length,
      currentMrrEligibleSubscriptions,
      truePausedSubscriptions,
      pauseCollectionSubscriptions,
      latestDraftRecurringSubscriptions,
      latestOpenRecurringSubscriptions,
      localBillingSuspendedSubscriptions,
      stripeCurrentMrrByCurrency: Object.fromEntries(
        Array.from(stripeCurrentMrrByCurrency.entries()).map(([currency, amount]) => [
          currency,
          centsToDecimal(amount),
        ])
      ),
      stripeLatestPaidInvoiceMrrByCurrency: Object.fromEntries(
        Array.from(stripeLatestPaidInvoiceMrrByCurrency.entries()).map(([currency, amount]) => [
          currency,
          centsToDecimal(amount),
        ])
      ),
      localLatestSnapshotMrrByCurrency,
      localBillingSuspendedMrrByCurrency: Object.fromEntries(
        Array.from(localBillingSuspendedMrrByCurrency.entries()).map(([currency, amount]) => [
          currency,
          centsToDecimal(amount),
        ])
      ),
    },
    topLevelFindings,
    subscriptions: reportSubscriptions,
  };

  fs.mkdirSync(args.outputDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jsonPath = path.join(
    args.outputDir,
    `connected_account_state_audit_${args.accountId}_${timestamp}.json`
  );
  const mdPath = path.join(
    args.outputDir,
    `connected_account_state_audit_${args.accountId}_${timestamp}.md`
  );

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  fs.writeFileSync(mdPath, buildMarkdownReport(report));

  console.log(JSON.stringify({ jsonPath, mdPath, summary: report.summary }, null, 2));
}

main()
  .catch((error) => {
    console.error("[audit_connected_account_subscription_states] Failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
