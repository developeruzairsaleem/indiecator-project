#!/usr/bin/env node

"use strict";

require("dotenv").config();

const prisma = require("../src/lib/prisma");
const stripe = require("../src/lib/stripe");
const {
  summarizeLatestSnapshots,
  buildEmptyMetricsMetadata,
} = require("../src/services/reportingMetrics");
const { normalizeCurrency } = require("../src/services/currency");

function parseArgs(argv) {
  const parsed = {
    integrationId: null,
    allActive: false,
    reportingCurrency: null,
  };

  for (const arg of argv) {
    if (arg === "--all-active") {
      parsed.allActive = true;
    } else if (arg.startsWith("--integration=")) {
      parsed.integrationId = arg.split("=")[1] || null;
    } else if (arg.startsWith("--reporting=")) {
      parsed.reportingCurrency = arg.split("=")[1] || null;
    }
  }

  return parsed;
}

function calculateMrr(amount, interval, intervalCount = 1, quantity = 1) {
  const totalAmount = Number(amount || 0) * Number(quantity || 1);
  const intervalsPerMonth = {
    day: 30.44 / intervalCount,
    week: 4.35 / intervalCount,
    month: 1 / intervalCount,
    year: 1 / (12 * intervalCount),
  };
  const multiplier = intervalsPerMonth[interval] || 1;
  return Math.round(totalAmount * multiplier);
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

function addAmount(map, currency, amount) {
  const key = normalizeCurrency(currency, "USD");
  map.set(key, (map.get(key) || 0) + Number(amount || 0));
}

function mapToSortedObject(map) {
  return Object.fromEntries(
    [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  );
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

async function fetchStripeCurrentMrrByCurrency(secretKey) {
  const subscriptions = await listAllSubscriptions(secretKey);
  const totals = new Map();
  const activeSubscriptions = [];

  for (const subscription of subscriptions) {
    if (!["active", "past_due"].includes(subscription.status)) continue;
    const recurringItems = (subscription.items?.data || []).filter(
      isRecurringNonMetered
    );
    if (!recurringItems.length) continue;

    const mrr = recurringItems.reduce((sum, item) => {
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

    if (mrr <= 0) continue;
    const currency =
      subscription.currency || recurringItems[0]?.price?.currency || "USD";
    addAmount(totals, currency, mrr);
    activeSubscriptions.push(subscription);
  }

  return {
    subscriptions: activeSubscriptions,
    totals: mapToSortedObject(totals),
  };
}

async function fetchStripeLatestPaidInvoiceMrrByCurrency(secretKey, activeSubscriptions) {
  const totals = new Map();

  for (const subscription of activeSubscriptions) {
    let startingAfter = undefined;
    let matched = false;

    while (!matched) {
      const page = await stripe.invoices.list(
        {
          limit: 100,
          subscription: subscription.id,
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

        if (mrr <= 0) continue;

        addAmount(totals, invoice.currency || subscription.currency || "USD", mrr);
        matched = true;
        break;
      }

      if (matched || !page.has_more) {
        break;
      }

      startingAfter = page.data[page.data.length - 1]?.id;
    }
  }

  return mapToSortedObject(totals);
}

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

async function getNativeLedgerStateByCurrency(integrationId) {
  const asOf = new Date();
  const [latestMovements, latestStatuses, subscriptions] = await Promise.all([
    prisma.$queryRaw`
      SELECT DISTINCT ON (m."subscriptionId")
        m."subscriptionId",
        m."newMrr",
        m.currency
      FROM "MrrMovement" m
      WHERE m."integrationId" = ${integrationId}
      ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
    `,
    prisma.$queryRaw`
      SELECT DISTINCT ON (h."subscriptionId")
        h."subscriptionId",
        h.status
      FROM "SubscriptionStatusHistory" h
      WHERE h."integrationId" = ${integrationId}
        AND h."effectiveAt" <= ${asOf}
      ORDER BY h."subscriptionId", h."effectiveAt" DESC, h."createdAt" DESC
    `,
    prisma.subscription.findMany({
      where: { integrationId },
      select: {
        id: true,
        currency: true,
        status: true,
        createdAt: true,
        startedAt: true,
        currentPeriodStart: true,
        trialStart: true,
        trialEnd: true,
        canceledAt: true,
        endedAt: true,
      },
    }),
  ]);

  const nonPayingStatuses = new Set([
    "canceled",
    "unpaid",
    "incomplete",
    "incomplete_expired",
    "paused",
  ]);

  const latestMovementBySubscription = new Map(
    latestMovements.map((row) => [row.subscriptionId, row])
  );
  const latestStatusBySubscription = new Map(
    latestStatuses.map((row) => [row.subscriptionId, row.status])
  );

  const totals = new Map();
  for (const subscription of subscriptions) {
    const status =
      latestStatusBySubscription.get(subscription.id) ||
      resolveSubscriptionStatusFallback(subscription, asOf);
    const latestMovement = latestMovementBySubscription.get(subscription.id);
    const mrr = Number(latestMovement?.newMrr || 0);
    if (mrr <= 0 || nonPayingStatuses.has(status)) continue;

    addAmount(
      totals,
      latestMovement?.currency || subscription.currency || "USD",
      mrr
    );
  }

  return mapToSortedObject(totals);
}

async function getLatestSnapshotByCurrency(integrationId) {
  const latest = await prisma.dailySnapshot.aggregate({
    where: { integrationId },
    _max: { date: true },
  });

  if (!latest._max?.date) {
    return { date: null, totals: {}, rows: [] };
  }

  const rows = await prisma.dailySnapshot.findMany({
    where: {
      integrationId,
      date: latest._max.date,
    },
    orderBy: { currency: "asc" },
  });

  const totals = new Map();
  for (const row of rows) {
    addAmount(totals, row.currency, row.mrr);
  }

  return {
    date: latest._max.date,
    totals: mapToSortedObject(totals),
    rows,
  };
}

async function auditIntegration(integration, reportingCurrencyOverride = null) {
  const reportingCurrency = normalizeCurrency(
    reportingCurrencyOverride ||
      integration.project?.user?.reportingCurrency ||
      "USD"
  );

  const [stripeCurrent, nativeLedger, latestSnapshot, invoiceLineCurrencyStats, chargeSettlementStats] =
    await Promise.all([
      fetchStripeCurrentMrrByCurrency(integration.accessToken),
      getNativeLedgerStateByCurrency(integration.id),
      getLatestSnapshotByCurrency(integration.id),
      prisma.invoiceLineItem.groupBy({
        by: ["currency"],
        where: { invoice: { integrationId: integration.id } },
        _count: { _all: true },
      }),
      prisma.charge.groupBy({
        by: ["currency", "settlementCurrency"],
        where: { integrationId: integration.id },
        _count: { _all: true },
      }),
    ]);

  const stripeLatestPaidInvoice =
    await fetchStripeLatestPaidInvoiceMrrByCurrency(
      integration.accessToken,
      stripeCurrent.subscriptions
    );

  const reportingSummary = latestSnapshot.rows.length
    ? await summarizeLatestSnapshots(
        latestSnapshot.rows,
        reportingCurrency,
        prisma
      )
    : {
        summary: { mrr: 0, arr: 0 },
        sourceCurrencies: [],
        missingConversionCurrencies: [],
      };

  return {
    integrationId: integration.id,
    platformId: integration.platformId,
    projectId: integration.projectId,
    projectName: integration.project?.name || null,
    reportingCurrency,
    stripeCurrentMrrByCurrency: stripeCurrent.totals,
    stripeLatestPaidInvoiceMrrByCurrency: stripeLatestPaidInvoice,
    nativeLedgerMrrByCurrency: nativeLedger,
    latestSnapshotDate: latestSnapshot.date,
    nativeSnapshotMrrByCurrency: latestSnapshot.totals,
    reportingSummary: {
      mrr: reportingSummary.summary.mrr,
      arr: reportingSummary.summary.arr,
      sourceCurrencies:
        reportingSummary.sourceCurrencies ||
        buildEmptyMetricsMetadata(reportingCurrency).sourceCurrencies,
      missingConversionCurrencies:
        reportingSummary.missingConversionCurrencies ||
        buildEmptyMetricsMetadata(reportingCurrency).missingConversionCurrencies,
    },
    invoiceLineItemCurrencies: invoiceLineCurrencyStats
      .map((row) => ({
        currency: normalizeCurrency(row.currency),
        count: row._count._all,
      }))
      .sort((a, b) => a.currency.localeCompare(b.currency)),
    chargeSettlementPairs: chargeSettlementStats
      .map((row) => ({
        currency: normalizeCurrency(row.currency),
        settlementCurrency: normalizeCurrency(
          row.settlementCurrency || row.currency
        ),
        count: row._count._all,
      }))
      .sort((a, b) =>
        `${a.currency}:${a.settlementCurrency}`.localeCompare(
          `${b.currency}:${b.settlementCurrency}`
        )
      ),
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  const integrations = options.integrationId
    ? await prisma.integration.findMany({
        where: { id: options.integrationId },
        include: {
          project: {
            select: {
              name: true,
              user: { select: { reportingCurrency: true } },
            },
          },
        },
      })
    : await prisma.integration.findMany({
        where: { isActive: true },
        include: {
          project: {
            select: {
              name: true,
              user: { select: { reportingCurrency: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      });

  if (!integrations.length) {
    throw new Error("No integrations found for audit");
  }

  const results = [];
  for (const integration of integrations) {
    console.log(
      `[Audit] Checking ${integration.id} (${integration.project?.name || "unknown_project"})`
    );
    results.push(
      await auditIntegration(integration, options.reportingCurrency)
    );
  }

  console.log(JSON.stringify({ integrations: results }, null, 2));
}

main()
  .catch((error) => {
    console.error("[Audit] Fatal error:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
