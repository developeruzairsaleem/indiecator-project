const prisma = require("../src/lib/prisma");

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = {
    integrationId: null,
  };

  for (const arg of args) {
    if (arg.startsWith("--integration=")) {
      parsed.integrationId = arg.split("=")[1] || null;
    }
  }

  return parsed;
}

function centsToUsd(cents) {
  return `$${(Number(cents || 0) / 100).toFixed(2)}`;
}

async function getIntegrations(targetIntegrationId) {
  if (targetIntegrationId) {
    const integration = await prisma.integration.findUnique({
      where: { id: targetIntegrationId },
      select: {
        id: true,
        provider: true,
        platformId: true,
        isActive: true,
      },
    });
    return integration ? [integration] : [];
  }

  return prisma.integration.findMany({
    where: { provider: "stripe", isActive: true },
    select: {
      id: true,
      provider: true,
      platformId: true,
      isActive: true,
    },
    orderBy: { createdAt: "desc" },
  });
}

async function auditIntegration(integration) {
  console.log("");
  console.log("============================================================");
  console.log(
    `[AUDIT] Integration ${integration.id} (${integration.platformId || "n/a"})`
  );
  console.log("============================================================");

  const missingInvoiceSubscriptionRefs = await prisma.$queryRaw`
    SELECT
      i."subscriptionPlatformId",
      COUNT(*)::int AS "invoiceCount"
    FROM "Invoice" i
    LEFT JOIN "Subscription" s
      ON s."platformId" = i."subscriptionPlatformId"
     AND s."integrationId" = i."integrationId"
    WHERE i."integrationId" = ${integration.id}
      AND i."subscriptionPlatformId" IS NOT NULL
      AND s.id IS NULL
    GROUP BY i."subscriptionPlatformId"
    ORDER BY COUNT(*) DESC, i."subscriptionPlatformId" ASC
    LIMIT 20
  `;

  const missingInvoiceSubscriptionTotal = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS count
    FROM "Invoice" i
    LEFT JOIN "Subscription" s
      ON s."platformId" = i."subscriptionPlatformId"
     AND s."integrationId" = i."integrationId"
    WHERE i."integrationId" = ${integration.id}
      AND i."subscriptionPlatformId" IS NOT NULL
      AND s.id IS NULL
  `;

  const stubCustomers = await prisma.$queryRaw`
    SELECT
      c.id,
      c."platformId",
      COUNT(s.id)::int AS "subscriptionCount"
    FROM "Customer" c
    LEFT JOIN "Subscription" s ON s."customerId" = c.id
    WHERE c."integrationId" = ${integration.id}
      AND c.email IS NULL
      AND c.name IS NULL
      AND c.country IS NULL
      AND c."platformCreatedAt" IS NULL
    GROUP BY c.id, c."platformId"
    ORDER BY COUNT(s.id) DESC, c."platformId" ASC
    LIMIT 20
  `;

  const stubCustomerCount = await prisma.customer.count({
    where: {
      integrationId: integration.id,
      email: null,
      name: null,
      country: null,
      platformCreatedAt: null,
    },
  });

  const dateSourceDistribution = await prisma.$queryRaw`
    SELECT
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM "InvoiceLineItem" li
          WHERE li."invoiceId" = i.id
            AND li."isSubscription" = true
            AND li."isProration" = false
            AND li."periodStart" IS NOT NULL
        ) THEN 'line_period_start'
        WHEN i."periodStart" IS NOT NULL THEN 'invoice_period_start'
        WHEN i."paidAt" IS NOT NULL THEN 'invoice_paid_at'
        WHEN i."platformCreatedAt" IS NOT NULL THEN 'invoice_platform_created_at'
        WHEN i."invoiceDate" IS NOT NULL THEN 'invoice_date'
        ELSE 'record_created_at'
      END AS source,
      COUNT(*)::int AS count
    FROM "Invoice" i
    WHERE i."integrationId" = ${integration.id}
      AND i.status = 'paid'
      AND i."subscriptionPlatformId" IS NOT NULL
    GROUP BY source
    ORDER BY count DESC, source ASC
  `;

  const movementSourceDistribution = await prisma.$queryRaw`
    SELECT
      m.source,
      COUNT(*)::int AS count,
      COALESCE(SUM(m.amount), 0)::bigint AS "amount",
      MIN(m.date) AS "earliestDate",
      MAX(m.date) AS "latestDate"
    FROM "MrrMovement" m
    WHERE m."integrationId" = ${integration.id}
    GROUP BY m.source
    ORDER BY count DESC, m.source ASC
  `;

  const movementHistogram = await prisma.$queryRaw`
    SELECT
      DATE_TRUNC('day', m.date)::date AS day,
      COUNT(*)::int AS count,
      COALESCE(SUM(m.amount), 0)::bigint AS "amount"
    FROM "MrrMovement" m
    WHERE m."integrationId" = ${integration.id}
    GROUP BY day
    ORDER BY count DESC, day DESC
    LIMIT 30
  `;

  const activeSubscriptions = await prisma.subscription.findMany({
    where: {
      integrationId: integration.id,
      status: { in: ["active", "past_due"] },
    },
    select: {
      id: true,
      platformId: true,
      mrr: true,
    },
  });

  const latestMovements = await prisma.$queryRaw`
    SELECT DISTINCT ON (m."subscriptionId")
      m."subscriptionId",
      m."newMrr",
      m.date
    FROM "MrrMovement" m
    WHERE m."integrationId" = ${integration.id}
    ORDER BY m."subscriptionId", m.date DESC, m."createdAt" DESC
  `;

  const latestBySubscription = new Map(
    latestMovements.map((m) => [m.subscriptionId, m])
  );

  let totalSubscriptionMrr = 0;
  let totalLedgerMrr = 0;
  const mismatches = [];

  for (const sub of activeSubscriptions) {
    const latest = latestBySubscription.get(sub.id);
    const ledgerMrr = Number(latest?.newMrr || 0);
    const subscriptionMrr = Number(sub.mrr || 0);
    totalSubscriptionMrr += subscriptionMrr;
    totalLedgerMrr += ledgerMrr;

    if (ledgerMrr !== subscriptionMrr) {
      mismatches.push({
        platformId: sub.platformId,
        subscriptionMrr,
        ledgerMrr,
        latestMovementDate: latest?.date || null,
      });
    }
  }

  console.log("");
  console.log("[1] Missing subscription refs from invoices");
  console.log(
    `- Missing invoice->subscription links: ${missingInvoiceSubscriptionTotal?.[0]?.count || 0}`
  );
  for (const row of missingInvoiceSubscriptionRefs) {
    console.log(
      `  - sub ${row.subscriptionPlatformId}: invoices=${row.invoiceCount}`
    );
  }

  console.log("");
  console.log("[2] Missing customers (stub/local placeholders)");
  console.log(`- Stub customers: ${stubCustomerCount}`);
  for (const row of stubCustomers) {
    console.log(
      `  - customer ${row.platformId} (subs=${row.subscriptionCount})`
    );
  }

  console.log("");
  console.log("[3] Invoice effective-date source distribution");
  for (const row of dateSourceDistribution) {
    console.log(`  - ${row.source}: ${row.count}`);
  }

  console.log("");
  console.log("[4] Movement source distribution");
  for (const row of movementSourceDistribution) {
    console.log(
      `  - ${row.source}: count=${row.count}, amount=${centsToUsd(
        row.amount
      )}, range=${row.earliestDate?.toISOString?.() || row.earliestDate} -> ${
        row.latestDate?.toISOString?.() || row.latestDate
      }`
    );
  }

  console.log("");
  console.log("[5] Movement daily histogram (top 30 by count)");
  for (const row of movementHistogram) {
    console.log(
      `  - ${row.day?.toISOString?.().slice(0, 10) || row.day}: count=${
        row.count
      }, amount=${centsToUsd(row.amount)}`
    );
  }

  console.log("");
  console.log("[6] Current subscription-vs-ledger drift");
  console.log(`- Active subscriptions: ${activeSubscriptions.length}`);
  console.log(`- Subscription MRR total: ${centsToUsd(totalSubscriptionMrr)}`);
  console.log(`- Ledger latest-state MRR total: ${centsToUsd(totalLedgerMrr)}`);
  console.log(`- Drift: ${centsToUsd(totalLedgerMrr - totalSubscriptionMrr)}`);
  console.log(`- Mismatched subscriptions: ${mismatches.length}`);
  for (const mismatch of mismatches.slice(0, 20)) {
    console.log(
      `  - sub ${mismatch.platformId}: subscription=${centsToUsd(
        mismatch.subscriptionMrr
      )}, ledger=${centsToUsd(mismatch.ledgerMrr)}, latestMovement=${mismatch.latestMovementDate}`
    );
  }
}

async function main() {
  const { integrationId } = parseArgs();
  const integrations = await getIntegrations(integrationId);

  if (integrations.length === 0) {
    console.log(
      integrationId
        ? `[AUDIT] Integration not found: ${integrationId}`
        : "[AUDIT] No active Stripe integrations found"
    );
    return;
  }

  for (const integration of integrations) {
    await auditIntegration(integration);
  }
}

main()
  .catch((error) => {
    console.error("[AUDIT] Failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
