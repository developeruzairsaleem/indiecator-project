const Stripe = require("stripe");
const prisma = require("../src/lib/prisma");

function parseArgs() {
  const parsed = {
    integrationId: null,
    accountId: null,
    secret: process.env.STRIPE_SECRET_KEY || null,
  };

  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith("--integration=")) {
      parsed.integrationId = arg.split("=")[1] || null;
    } else if (arg.startsWith("--account=")) {
      parsed.accountId = arg.split("=")[1] || null;
    } else if (arg.startsWith("--secret=")) {
      parsed.secret = arg.slice("--secret=".length) || null;
    }
  }

  return parsed;
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function monthKeyFromUnix(unixTs) {
  if (!unixTs) return null;
  return new Date(unixTs * 1000).toISOString().slice(0, 7);
}

function monthKeyFromDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 7);
}

async function findIntegration(integrationId, accountId) {
  if (integrationId) {
    return prisma.integration.findUnique({
      where: { id: integrationId },
      select: {
        id: true,
        platformId: true,
        provider: true,
        isActive: true,
      },
    });
  }

  if (!accountId) return null;

  return prisma.integration.findFirst({
    where: {
      provider: "stripe",
      platformId: accountId,
      isActive: true,
    },
    select: {
      id: true,
      platformId: true,
      provider: true,
      isActive: true,
    },
  });
}

async function fetchStripeCoverage(secret, accountId) {
  if (!secret || !accountId) {
    return null;
  }

  const stripe = new Stripe(secret, {
    apiVersion: "2025-02-24.acacia",
  });

  let earliestSubscriptionStart = null;
  let earliestPaidInvoiceCreated = null;
  let earliestChargeCreated = null;
  const invoiceMonths = new Map();
  const subscriptionMonths = new Map();

  let startingAfter;
  while (true) {
    const page = await stripe.subscriptions.list(
      {
        limit: 100,
        status: "all",
        starting_after: startingAfter,
      },
      { stripeAccount: accountId }
    );

    for (const sub of page.data) {
      if (sub.start_date) {
        earliestSubscriptionStart = Math.min(
          earliestSubscriptionStart ?? sub.start_date,
          sub.start_date
        );
        const key = monthKeyFromUnix(sub.start_date);
        if (key) {
          subscriptionMonths.set(key, (subscriptionMonths.get(key) || 0) + 1);
        }
      }
    }

    if (!page.has_more || page.data.length === 0) break;
    startingAfter = page.data[page.data.length - 1].id;
  }

  startingAfter = undefined;
  while (true) {
    const page = await stripe.invoices.list(
      {
        limit: 100,
        status: "paid",
        starting_after: startingAfter,
      },
      { stripeAccount: accountId }
    );

    for (const invoice of page.data) {
      earliestPaidInvoiceCreated = Math.min(
        earliestPaidInvoiceCreated ?? invoice.created,
        invoice.created
      );
      const key = monthKeyFromUnix(invoice.created);
      if (key) {
        invoiceMonths.set(key, (invoiceMonths.get(key) || 0) + 1);
      }
    }

    if (!page.has_more || page.data.length === 0) break;
    startingAfter = page.data[page.data.length - 1].id;
  }

  startingAfter = undefined;
  while (true) {
    const page = await stripe.charges.list(
      {
        limit: 100,
        starting_after: startingAfter,
      },
      { stripeAccount: accountId }
    );

    for (const charge of page.data) {
      earliestChargeCreated = Math.min(
        earliestChargeCreated ?? charge.created,
        charge.created
      );
    }

    if (!page.has_more || page.data.length === 0) break;
    startingAfter = page.data[page.data.length - 1].id;
  }

  return {
    earliestSubscriptionStart: earliestSubscriptionStart
      ? new Date(earliestSubscriptionStart * 1000)
      : null,
    earliestPaidInvoiceCreated: earliestPaidInvoiceCreated
      ? new Date(earliestPaidInvoiceCreated * 1000)
      : null,
    earliestChargeCreated: earliestChargeCreated
      ? new Date(earliestChargeCreated * 1000)
      : null,
    invoiceMonths: Object.fromEntries([...invoiceMonths.entries()].sort()),
    subscriptionMonths: Object.fromEntries([...subscriptionMonths.entries()].sort()),
  };
}

async function fetchLocalCoverage(integrationId) {
  if (!integrationId) return null;

  const [
    earliestSubscription,
    earliestStatus,
    earliestInvoice,
    earliestCharge,
    earliestMovement,
    earliestSnapshot,
    invoiceMonthRows,
  ] = await Promise.all([
    prisma.subscription.aggregate({
      where: { integrationId },
      _min: {
        trialStart: true,
        startedAt: true,
        currentPeriodStart: true,
        createdAt: true,
      },
    }),
    prisma.subscriptionStatusHistory.aggregate({
      where: { integrationId },
      _min: { effectiveAt: true },
    }),
    prisma.invoice.aggregate({
      where: { integrationId },
      _min: {
        periodStart: true,
        paidAt: true,
        platformCreatedAt: true,
        invoiceDate: true,
        createdAt: true,
      },
    }),
    prisma.charge.aggregate({
      where: { integrationId },
      _min: { chargeDate: true },
    }),
    prisma.mrrMovement.aggregate({
      where: { integrationId },
      _min: { date: true },
    }),
    prisma.dailySnapshot.aggregate({
      where: { integrationId },
      _min: { date: true },
    }),
    prisma.$queryRaw`
      SELECT
        TO_CHAR(DATE_TRUNC('month', COALESCE(i."platformCreatedAt", i."invoiceDate", i."createdAt")), 'YYYY-MM') AS month,
        COUNT(*)::int AS count
      FROM "Invoice" i
      WHERE i."integrationId" = ${integrationId}
        AND i.status = 'paid'
      GROUP BY month
      ORDER BY month ASC
    `,
  ]);

  return {
    earliestSubscriptionStart:
      earliestSubscription?._min?.trialStart ||
      earliestSubscription?._min?.startedAt ||
      earliestSubscription?._min?.currentPeriodStart ||
      earliestSubscription?._min?.createdAt ||
      null,
    earliestStatusEffectiveAt: earliestStatus?._min?.effectiveAt || null,
    earliestInvoiceDate:
      earliestInvoice?._min?.periodStart ||
      earliestInvoice?._min?.paidAt ||
      earliestInvoice?._min?.platformCreatedAt ||
      earliestInvoice?._min?.invoiceDate ||
      earliestInvoice?._min?.createdAt ||
      null,
    earliestChargeDate: earliestCharge?._min?.chargeDate || null,
    earliestMovementDate: earliestMovement?._min?.date || null,
    earliestSnapshotDate: earliestSnapshot?._min?.date || null,
    invoiceMonths: Object.fromEntries(
      invoiceMonthRows.map((row) => [row.month, Number(row.count || 0)])
    ),
  };
}

function compareMonthMaps(stripeMonths, localMonths) {
  const allMonths = new Set([
    ...Object.keys(stripeMonths || {}),
    ...Object.keys(localMonths || {}),
  ]);

  return [...allMonths]
    .sort()
    .map((month) => ({
      month,
      stripe: Number(stripeMonths?.[month] || 0),
      local: Number(localMonths?.[month] || 0),
      delta: Number(localMonths?.[month] || 0) - Number(stripeMonths?.[month] || 0),
    }))
    .filter((row) => row.delta !== 0);
}

async function main() {
  const { integrationId, accountId, secret } = parseArgs();
  const integration = await findIntegration(integrationId, accountId);
  const resolvedAccountId = accountId || integration?.platformId || null;

  if (!resolvedAccountId && !integration?.id) {
    throw new Error(
      "Provide --integration=<id> or --account=<acct_xxx> so coverage can be audited"
    );
  }

  const stripeCoverage = await fetchStripeCoverage(secret, resolvedAccountId);
  const localCoverage = integration?.id
    ? await fetchLocalCoverage(integration.id)
    : null;

  const report = {
    integrationId: integration?.id || null,
    accountId: resolvedAccountId,
    stripe: stripeCoverage
      ? {
          earliestSubscriptionStart: toIso(stripeCoverage.earliestSubscriptionStart),
          earliestPaidInvoiceCreated: toIso(stripeCoverage.earliestPaidInvoiceCreated),
          earliestChargeCreated: toIso(stripeCoverage.earliestChargeCreated),
          invoiceMonths: stripeCoverage.invoiceMonths,
          subscriptionMonths: stripeCoverage.subscriptionMonths,
        }
      : null,
    local: localCoverage
      ? {
          earliestSubscriptionStart: toIso(localCoverage.earliestSubscriptionStart),
          earliestStatusEffectiveAt: toIso(localCoverage.earliestStatusEffectiveAt),
          earliestInvoiceDate: toIso(localCoverage.earliestInvoiceDate),
          earliestChargeDate: toIso(localCoverage.earliestChargeDate),
          earliestMovementDate: toIso(localCoverage.earliestMovementDate),
          earliestSnapshotDate: toIso(localCoverage.earliestSnapshotDate),
          invoiceMonths: localCoverage.invoiceMonths,
        }
      : null,
    invoiceMonthDiffs:
      stripeCoverage && localCoverage
        ? compareMonthMaps(stripeCoverage.invoiceMonths, localCoverage.invoiceMonths)
        : [],
  };

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((error) => {
    console.error("[audit_backfill_coverage] Failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
