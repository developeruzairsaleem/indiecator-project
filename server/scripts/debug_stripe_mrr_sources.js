const { PrismaClient } = require("@prisma/client");
const Stripe = require("stripe");

const prisma = new PrismaClient();

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = {
    integrationId: null,
    platformId: null,
    limit: 25,
  };

  for (const arg of args) {
    if (arg.startsWith("--integration=")) {
      parsed.integrationId = arg.split("=")[1] || null;
      continue;
    }
    if (arg.startsWith("--platform=")) {
      parsed.platformId = arg.split("=")[1] || null;
      continue;
    }
    if (arg.startsWith("--limit=")) {
      parsed.limit = Number(arg.split("=")[1] || 25);
    }
  }

  return parsed;
}

function centsToUsd(cents) {
  return `$${(Number(cents || 0) / 100).toFixed(2)}`;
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

function calculateInvoiceMrr(invoice) {
  let total = 0;

  for (const line of invoice.lines?.data || []) {
    const subDetails = line.parent?.subscription_item_details;
    const isSubscription = !!subDetails;
    const rawProration = subDetails?.proration || false;
    const isProration =
      invoice.billing_reason === "subscription_create" ? false : rawProration;
    const price = line.price;

    if (!isSubscription || isProration || !price?.recurring) {
      continue;
    }

    total += calculateMrr(
      price.unit_amount || 0,
      price.recurring.interval || "month",
      price.recurring.interval_count || 1,
      line.quantity || 1
    );
  }

  if ((invoice.total || 0) <= 0) {
    return 0;
  }

  return total;
}

async function loadIntegration(args) {
  if (args.integrationId) {
    return prisma.integration.findUnique({
      where: { id: args.integrationId },
      select: {
        id: true,
        platformId: true,
        accessToken: true,
        provider: true,
        isActive: true,
      },
    });
  }

  if (args.platformId) {
    return prisma.integration.findFirst({
      where: {
        platformId: args.platformId,
        provider: "stripe",
      },
      select: {
        id: true,
        platformId: true,
        accessToken: true,
        provider: true,
        isActive: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  return prisma.integration.findFirst({
    where: {
      provider: "stripe",
      isActive: true,
    },
    select: {
      id: true,
      platformId: true,
      accessToken: true,
      provider: true,
      isActive: true,
    },
    orderBy: { createdAt: "desc" },
  });
}

async function fetchStripeCurrentSubscriptions(stripe) {
  let hasMore = true;
  let startingAfter = undefined;
  const rows = [];

  while (hasMore) {
    const page = await stripe.subscriptions.list({
      status: "all",
      limit: 100,
      starting_after: startingAfter,
      expand: ["data.items.data.price"],
    });

    for (const sub of page.data) {
      const itemRows = [];
      let currentMrr = 0;

      for (const item of sub.items?.data || []) {
        if (!item.price?.recurring) continue;

        const itemMrr = calculateMrr(
          item.price.unit_amount || 0,
          item.price.recurring.interval || "month",
          item.price.recurring.interval_count || 1,
          item.quantity || 1
        );

        currentMrr += itemMrr;
        itemRows.push({
          priceId: item.price.id,
          amount: item.price.unit_amount || 0,
          currency: item.price.currency,
          interval: item.price.recurring.interval || "month",
          intervalCount: item.price.recurring.interval_count || 1,
          quantity: item.quantity || 1,
          usageType: item.price.recurring.usage_type || null,
          itemMrr,
        });
      }

      rows.push({
        id: sub.id,
        livemode: sub.livemode,
        status: sub.status,
        currentMrr,
        cancelAtPeriodEnd: !!sub.cancel_at_period_end,
        currentPeriodEnd: sub.current_period_end
          ? new Date(sub.current_period_end * 1000)
          : null,
        items: itemRows,
      });
    }

    hasMore = page.has_more;
    startingAfter =
      hasMore && page.data.length > 0
        ? page.data[page.data.length - 1].id
        : undefined;
  }

  return rows;
}

async function fetchLatestStripePaidInvoiceMap(stripe, subscriptions) {
  const result = new Map();

  for (const sub of subscriptions) {
    const page = await stripe.invoices.list({
      subscription: sub.id,
      status: "paid",
      limit: 1,
      expand: ["data.lines.data.price"],
    });

    const invoice = page.data[0] || null;
    result.set(sub.id, {
      invoiceId: invoice?.id || null,
      billingReason: invoice?.billing_reason || null,
      invoiceMrr: invoice ? calculateInvoiceMrr(invoice) : 0,
      paidAt: invoice?.status_transitions?.paid_at
        ? new Date(invoice.status_transitions.paid_at * 1000)
        : null,
      periodStart: invoice?.period_start
        ? new Date(invoice.period_start * 1000)
        : null,
    });
  }

  return result;
}

async function fetchLocalMaps(integrationId) {
  const [subscriptions, latestMovements, latestInvoices] = await Promise.all([
    prisma.subscription.findMany({
      where: { integrationId },
      select: {
        id: true,
        platformId: true,
        status: true,
        mrr: true,
        price: {
          select: {
            platformId: true,
            amount: true,
            interval: true,
            intervalCount: true,
          },
        },
      },
    }),
    prisma.$queryRaw`
      SELECT DISTINCT ON (m."subscriptionId")
        m."subscriptionId",
        m."newMrr",
        m.date,
        m.type
      FROM "MrrMovement" m
      WHERE m."integrationId" = ${integrationId}
      ORDER BY m."subscriptionId", m.date DESC, m."createdAt" DESC
    `,
    prisma.$queryRaw`
      SELECT DISTINCT ON (i."subscriptionPlatformId")
        i."subscriptionPlatformId",
        i."platformId",
        i."calculatedMrr",
        i."billingReason",
        i."paidAt",
        i."periodStart"
      FROM "Invoice" i
      WHERE i."integrationId" = ${integrationId}
        AND i.status = 'paid'
        AND i."subscriptionPlatformId" IS NOT NULL
      ORDER BY i."subscriptionPlatformId", i."periodStart" DESC NULLS LAST, i."paidAt" DESC NULLS LAST, i."platformCreatedAt" DESC NULLS LAST, i."createdAt" DESC
    `,
  ]);

  const subByPlatformId = new Map(
    subscriptions.map((sub) => [sub.platformId, sub])
  );
  const movementBySubscriptionId = new Map(
    latestMovements.map((row) => [row.subscriptionId, row])
  );
  const latestInvoiceBySubscriptionPlatformId = new Map(
    latestInvoices.map((row) => [row.subscriptionPlatformId, row])
  );

  return {
    subByPlatformId,
    movementBySubscriptionId,
    latestInvoiceBySubscriptionPlatformId,
  };
}

async function main() {
  const args = parseArgs();
  const integration = await loadIntegration(args);

  if (!integration) {
    throw new Error("Stripe integration not found");
  }

  if (!integration.accessToken) {
    throw new Error("Integration is missing access token");
  }

  const stripe = new Stripe(integration.accessToken, {
    apiVersion: "2023-10-16",
  });

  const account = await stripe.accounts.retrieve();
  const stripeSubs = await fetchStripeCurrentSubscriptions(stripe);
  const relevantStripeSubs = stripeSubs.filter((sub) =>
    ["active", "past_due"].includes(sub.status)
  );
  const latestStripeInvoiceBySubId = await fetchLatestStripePaidInvoiceMap(
    stripe,
    relevantStripeSubs
  );
  const {
    subByPlatformId,
    movementBySubscriptionId,
    latestInvoiceBySubscriptionPlatformId,
  } = await fetchLocalMaps(integration.id);

  let stripeCurrentTotal = 0;
  let stripeLatestPaidInvoiceTotal = 0;
  let localSubscriptionTotal = 0;
  let localLatestPaidInvoiceTotal = 0;
  let ledgerTotal = 0;

  const driftRows = [];
  const statusSummary = new Map();

  for (const stripeSub of stripeSubs) {
    const bucket = statusSummary.get(stripeSub.status) || { count: 0, mrr: 0 };
    bucket.count += 1;
    bucket.mrr += stripeSub.currentMrr;
    statusSummary.set(stripeSub.status, bucket);
  }

  for (const stripeSub of relevantStripeSubs) {
    const localSub = subByPlatformId.get(stripeSub.id) || null;
    const latestStripeInvoice = latestStripeInvoiceBySubId.get(stripeSub.id) || {
      invoiceMrr: 0,
      invoiceId: null,
      billingReason: null,
      paidAt: null,
      periodStart: null,
    };
    const latestLocalInvoice =
      latestInvoiceBySubscriptionPlatformId.get(stripeSub.id) || null;
    const latestLedger = localSub
      ? movementBySubscriptionId.get(localSub.id) || null
      : null;

    const localSubscriptionMrr = Number(localSub?.mrr || 0);
    const localInvoiceMrr = Number(latestLocalInvoice?.calculatedMrr || 0);
    const ledgerMrr = Number(latestLedger?.newMrr || 0);

    stripeCurrentTotal += stripeSub.currentMrr;
    stripeLatestPaidInvoiceTotal += Number(latestStripeInvoice.invoiceMrr || 0);
    localSubscriptionTotal += localSubscriptionMrr;
    localLatestPaidInvoiceTotal += localInvoiceMrr;
    ledgerTotal += ledgerMrr;

    const currentVsStripeInvoice = stripeSub.currentMrr - latestStripeInvoice.invoiceMrr;
    const currentVsLocalInvoice = stripeSub.currentMrr - localInvoiceMrr;
    const currentVsLedger = stripeSub.currentMrr - ledgerMrr;
    const currentVsLocalSub = stripeSub.currentMrr - localSubscriptionMrr;

    if (
      currentVsStripeInvoice !== 0 ||
      currentVsLocalInvoice !== 0 ||
      currentVsLedger !== 0 ||
      currentVsLocalSub !== 0
    ) {
      driftRows.push({
        subscriptionId: stripeSub.id,
        status: stripeSub.status,
        stripeCurrentMrr: stripeSub.currentMrr,
        stripeCurrentPrices: stripeSub.items.map((item) => item.priceId).join(","),
        stripeLatestPaidInvoiceMrr: Number(latestStripeInvoice.invoiceMrr || 0),
        stripeLatestPaidInvoiceId: latestStripeInvoice.invoiceId,
        localSubscriptionMrr,
        localCurrentPriceId: localSub?.price?.platformId || null,
        localLatestInvoiceMrr: localInvoiceMrr,
        localLatestInvoiceId: latestLocalInvoice?.platformId || null,
        ledgerMrr,
        ledgerType: latestLedger?.type || null,
        ledgerDate: latestLedger?.date || null,
        currentVsStripeInvoice,
        currentVsLocalInvoice,
        currentVsLocalSub,
        currentVsLedger,
      });
    }
  }

  driftRows.sort(
    (a, b) =>
      Math.abs(b.currentVsLedger) - Math.abs(a.currentVsLedger) ||
      a.subscriptionId.localeCompare(b.subscriptionId)
  );

  console.log("");
  console.log("============================================================");
  console.log(
    `[MRR DEBUG] Integration ${integration.id} (${integration.platformId})`
  );
  console.log("============================================================");
  console.log(`- Token mode: ${integration.accessToken.slice(0, 7)}`);
  console.log(`- Stripe account: ${account.id}`);
  console.log(`- Sample subscription livemode: ${stripeSubs[0]?.livemode ?? "n/a"}`);
  console.log("");
  console.log("[1] Stripe subscription status summary");
  for (const [status, summary] of Array.from(statusSummary.entries()).sort()) {
    console.log(
      `- ${status}: count=${summary.count}, mrr=${centsToUsd(summary.mrr)}`
    );
  }

  console.log("");
  console.log("[2] Total comparison for active + past_due subscriptions");
  console.log(`- Stripe current subscription MRR: ${centsToUsd(stripeCurrentTotal)}`);
  console.log(
    `- Stripe latest paid invoice MRR: ${centsToUsd(stripeLatestPaidInvoiceTotal)}`
  );
  console.log(`- Local Subscription.mrr: ${centsToUsd(localSubscriptionTotal)}`);
  console.log(
    `- Local latest paid invoice MRR: ${centsToUsd(localLatestPaidInvoiceTotal)}`
  );
  console.log(`- Ledger latest-state MRR: ${centsToUsd(ledgerTotal)}`);

  console.log("");
  console.log("[3] Active subscription drift rows");
  console.log(`- Rows with any mismatch: ${driftRows.length}`);
  for (const row of driftRows.slice(0, args.limit)) {
    console.log(
      `- ${row.subscriptionId} status=${row.status} ` +
        `stripe_current=${centsToUsd(row.stripeCurrentMrr)} ` +
        `stripe_latest_paid_invoice=${centsToUsd(
          row.stripeLatestPaidInvoiceMrr
        )} ` +
        `local_sub=${centsToUsd(row.localSubscriptionMrr)} ` +
        `local_invoice=${centsToUsd(row.localLatestInvoiceMrr)} ` +
        `ledger=${centsToUsd(row.ledgerMrr)} ` +
        `prices=${row.stripeCurrentPrices} ` +
        `stripe_invoice_id=${row.stripeLatestPaidInvoiceId || "n/a"} ` +
        `local_invoice_id=${row.localLatestInvoiceId || "n/a"} ` +
        `ledger_type=${row.ledgerType || "n/a"}`
    );
  }
}

main()
  .catch((error) => {
    console.error("[MRR DEBUG] Failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
