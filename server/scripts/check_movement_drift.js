const prisma = require('../src/lib/prisma');
const {
  getLatestLedgerMrrMap,
  getLatestStatusMap,
  resolveCustomerStatusFlags,
} = require('../src/services/customerAnalytics');

const CURSOR_LAG_SLA_HOURS = Number(process.env.CURSOR_LAG_SLA_HOURS || 24);

async function checkSubscriptionDrift(integrationId) {
  const activeSubscriptions = await prisma.subscription.findMany({
    where: {
      integrationId,
      status: { in: ['active', 'past_due'] },
    },
    select: {
      id: true,
      platformId: true,
      mrr: true,
    },
  });

  if (activeSubscriptions.length === 0) {
    return [];
  }

  const latestMovements = await prisma.$queryRaw`
    SELECT DISTINCT ON (m."subscriptionId")
      m."subscriptionId",
      m."newMrr",
      m."date"
    FROM "MrrMovement" m
    WHERE m."integrationId" = ${integrationId}
    ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
  `;

  const bySubscription = new Map(
    latestMovements.map((m) => [m.subscriptionId, m])
  );

  const mismatches = [];
  for (const sub of activeSubscriptions) {
    const latest = bySubscription.get(sub.id);
    const ledgerMrr = latest ? Number(latest.newMrr || 0) : 0;

    if (ledgerMrr !== Number(sub.mrr || 0)) {
      mismatches.push({
        subscriptionId: sub.id,
        platformId: sub.platformId,
        subscriptionMrr: Number(sub.mrr || 0),
        ledgerMrr,
        latestMovementDate: latest?.date || null,
      });
    }
  }

  return mismatches;
}

async function checkDuplicateDedupeKeys() {
  return prisma.$queryRaw`
    SELECT
      "integrationId",
      "dedupeKey",
      COUNT(*)::int AS count
    FROM "MrrMovement"
    WHERE "dedupeKey" IS NOT NULL
    GROUP BY "integrationId", "dedupeKey"
    HAVING COUNT(*) > 1
    ORDER BY COUNT(*) DESC
  `;
}

async function checkSnapshotCustomerMath(integrationId) {
  return prisma.$queryRaw`
    SELECT
      id,
      date,
      "activeCustomers",
      "payingCustomers",
      "trialingCustomers"
    FROM "DailySnapshot"
    WHERE "integrationId" = ${integrationId}
      AND COALESCE("activeCustomers", 0)
        <> COALESCE("payingCustomers", 0) + COALESCE("trialingCustomers", 0)
    ORDER BY date DESC
    LIMIT 50
  `;
}

async function checkPayingSubscriptionsWithoutLedger(integrationId) {
  return prisma.$queryRaw`
    SELECT
      s.id,
      s."platformId",
      COALESCE(h.status, s.status) AS status,
      COALESCE(m."newMrr", 0) AS "ledgerMrr"
    FROM "Subscription" s
    LEFT JOIN LATERAL (
      SELECT h.status
      FROM "SubscriptionStatusHistory" h
      WHERE h."subscriptionId" = s.id
      ORDER BY h."effectiveAt" DESC, h."createdAt" DESC
      LIMIT 1
    ) h ON TRUE
    LEFT JOIN LATERAL (
      SELECT m."newMrr"
      FROM "MrrMovement" m
      WHERE m."subscriptionId" = s.id
      ORDER BY m."date" DESC, m."createdAt" DESC
      LIMIT 1
    ) m ON TRUE
    WHERE s."integrationId" = ${integrationId}
      AND COALESCE(h.status, s.status) IN ('active', 'past_due')
      AND COALESCE(m."newMrr", 0) <= 0
    ORDER BY s."createdAt" DESC
    LIMIT 200
  `;
}

async function checkCustomerChurnMarkerConsistency(integrationId) {
  const [customers, ledgerMrrMap, statusMap] = await Promise.all([
    prisma.customer.findMany({
      where: { integrationId },
      select: {
        id: true,
        platformId: true,
        churnedAt: true,
        subscriptions: {
          select: {
            id: true,
            status: true,
            price: {
              select: {
                nickname: true,
                product: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
    getLatestLedgerMrrMap([integrationId], prisma),
    getLatestStatusMap([integrationId], prisma),
  ]);

  const mismatches = [];

  for (const customer of customers) {
    const flags = resolveCustomerStatusFlags(
      customer.subscriptions,
      ledgerMrrMap,
      statusMap
    );

    const shouldBeChurned = flags.status === 'churned';
    const hasChurnMarker = !!customer.churnedAt;

    if (shouldBeChurned !== hasChurnMarker) {
      mismatches.push({
        customerId: customer.id,
        platformId: customer.platformId,
        churnedAt: customer.churnedAt,
        derivedStatus: flags.status,
        isPaying: flags.isPaying,
        isTrialing: flags.isTrialing,
        isAtRisk: flags.isAtRisk,
      });
    }
  }

  return mismatches;
}

function calculateLagHours(lastRunAt) {
  if (!lastRunAt) return null;
  return (Date.now() - new Date(lastRunAt).getTime()) / (1000 * 60 * 60);
}

async function main() {
  const integrations = await prisma.integration.findMany({
    where: { provider: 'stripe', isActive: true },
    select: {
      id: true,
      platformId: true,
      syncCursor: {
        select: {
          lastRunAt: true,
          lastInvoiceCreatedAt: true,
          lastChargeCreatedAt: true,
        },
      },
    },
  });

  let driftTotal = 0;
  let snapshotMathViolations = 0;
  let payingWithoutLedgerTotal = 0;
  let churnMarkerMismatchTotal = 0;
  const lagAlerts = [];

  for (const integration of integrations) {
    const mismatches = await checkSubscriptionDrift(integration.id);
    driftTotal += mismatches.length;

    if (mismatches.length > 0) {
      console.log(
        `\n[DRIFT] Integration ${integration.id} (${integration.platformId}) mismatches: ${mismatches.length}`
      );
      for (const mismatch of mismatches.slice(0, 25)) {
        console.log(
          `  - sub ${mismatch.platformId}: subscription.mrr=${mismatch.subscriptionMrr}, ledger.newMrr=${mismatch.ledgerMrr}`
        );
      }
      if (mismatches.length > 25) {
        console.log(`  ... and ${mismatches.length - 25} more`);
      }
    }

    const [snapshotMismatches, payingWithoutLedger, churnMarkerMismatches] =
      await Promise.all([
        checkSnapshotCustomerMath(integration.id),
        checkPayingSubscriptionsWithoutLedger(integration.id),
        checkCustomerChurnMarkerConsistency(integration.id),
      ]);

    snapshotMathViolations += snapshotMismatches.length;
    payingWithoutLedgerTotal += payingWithoutLedger.length;
    churnMarkerMismatchTotal += churnMarkerMismatches.length;

    if (snapshotMismatches.length > 0) {
      console.log(
        `\n[SNAPSHOT MATH] Integration ${integration.id} (${integration.platformId}) violations: ${snapshotMismatches.length}`
      );
      for (const row of snapshotMismatches.slice(0, 10)) {
        console.log(
          `  - ${new Date(row.date).toISOString().slice(0, 10)} active=${row.activeCustomers}, paying=${row.payingCustomers}, trialing=${row.trialingCustomers}`
        );
      }
      if (snapshotMismatches.length > 10) {
        console.log(`  ... and ${snapshotMismatches.length - 10} more`);
      }
    }

    if (payingWithoutLedger.length > 0) {
      console.log(
        `\n[PAYING NO LEDGER] Integration ${integration.id} (${integration.platformId}) count: ${payingWithoutLedger.length}`
      );
      for (const row of payingWithoutLedger.slice(0, 25)) {
        console.log(
          `  - sub ${row.platformId} status=${row.status} ledgerMrr=${Number(row.ledgerMrr || 0)}`
        );
      }
      if (payingWithoutLedger.length > 25) {
        console.log(`  ... and ${payingWithoutLedger.length - 25} more`);
      }
    }

    if (churnMarkerMismatches.length > 0) {
      console.log(
        `\n[CUSTOMER CHURN MARKER] Integration ${integration.id} (${integration.platformId}) mismatches: ${churnMarkerMismatches.length}`
      );
      for (const row of churnMarkerMismatches.slice(0, 25)) {
        console.log(
          `  - customer ${row.platformId}: churnedAt=${row.churnedAt ? 'set' : 'null'} derivedStatus=${row.derivedStatus}`
        );
      }
      if (churnMarkerMismatches.length > 25) {
        console.log(`  ... and ${churnMarkerMismatches.length - 25} more`);
      }
    }

    const lagHours = calculateLagHours(integration.syncCursor?.lastRunAt);
    if (lagHours !== null && lagHours > CURSOR_LAG_SLA_HOURS) {
      lagAlerts.push({
        integrationId: integration.id,
        platformId: integration.platformId,
        lagHours,
      });
    }
  }

  const duplicateDedupeKeys = await checkDuplicateDedupeKeys();

  console.log('\n=== Movement Drift Check Summary ===');
  console.log(`Integrations checked: ${integrations.length}`);
  console.log(`Subscription MRR mismatches: ${driftTotal}`);
  console.log(`Snapshot active=paying+trialing violations: ${snapshotMathViolations}`);
  console.log(`Paying subscriptions without ledger MRR: ${payingWithoutLedgerTotal}`);
  console.log(`Customer churn marker mismatches: ${churnMarkerMismatchTotal}`);
  console.log(`Duplicate dedupe keys: ${duplicateDedupeKeys.length}`);
  console.log(`Cursor lag alerts (> ${CURSOR_LAG_SLA_HOURS}h): ${lagAlerts.length}`);

  if (duplicateDedupeKeys.length > 0) {
    console.log('\n[DUPLICATE DEDUPE KEYS]');
    for (const row of duplicateDedupeKeys.slice(0, 50)) {
      console.log(
        `  - integration=${row.integrationId}, dedupeKey=${row.dedupeKey}, count=${row.count}`
      );
    }
    if (duplicateDedupeKeys.length > 50) {
      console.log(`  ... and ${duplicateDedupeKeys.length - 50} more`);
    }
  }

  if (lagAlerts.length > 0) {
    console.log('\n[CURSOR LAG ALERTS]');
    for (const alert of lagAlerts) {
      console.log(
        `  - integration=${alert.integrationId} (${alert.platformId}) lag=${alert.lagHours.toFixed(2)}h`
      );
    }
  }

  if (
    driftTotal > 0 ||
    snapshotMathViolations > 0 ||
    payingWithoutLedgerTotal > 0 ||
    churnMarkerMismatchTotal > 0 ||
    duplicateDedupeKeys.length > 0 ||
    lagAlerts.length > 0
  ) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error('[ERROR] Drift checker failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
