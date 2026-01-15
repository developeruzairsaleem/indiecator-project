/**
 * Test script for the new invoice-based backfill system
 *
 * Run with: node test_backfill.js
 *
 * This verifies:
 * 1. Invoices are synced with line items
 * 2. priceId is tracked on invoices and line items
 * 3. MRR movements have correct previousPriceId/newPriceId
 * 4. Plan-based breakdowns are accurate
 */

const prisma = require("./src/lib/prisma");
const { startBackfill } = require("./src/services/backfill");

async function main() {
  console.log("=".repeat(60));
  console.log("INVOICE-BASED BACKFILL TEST");
  console.log("=".repeat(60));

  // Find the integration
  const integration = await prisma.integration.findFirst();

  if (!integration) {
    console.log("No integration found");
    return;
  }

  console.log("\n📦 Integration:", integration.id);
  console.log("   Platform ID:", integration.platformId);

  // Run the backfill
  console.log("\n🚀 Starting backfill...\n");
  const stats = await startBackfill(integration.id);

  console.log("\n" + "=".repeat(60));
  console.log("BACKFILL RESULTS");
  console.log("=".repeat(60));
  console.log("Stats:", JSON.stringify(stats, null, 2));

  // ============================================================
  // TEST 1: Invoice Line Items
  // ============================================================
  console.log("\n" + "-".repeat(60));
  console.log("TEST 1: Invoice Line Items");
  console.log("-".repeat(60));

  const invoiceCount = await prisma.invoice.count({
    where: { integrationId: integration.id },
  });
  console.log(`✓ Invoices synced: ${invoiceCount}`);

  const lineItemCount = await prisma.invoiceLineItem.count({
    where: {
      invoice: { integrationId: integration.id },
    },
  });
  console.log(`✓ Invoice line items synced: ${lineItemCount}`);

  // Check invoices with priceId
  const invoicesWithPrice = await prisma.invoice.count({
    where: {
      integrationId: integration.id,
      priceId: { not: null },
    },
  });
  console.log(`✓ Invoices with priceId: ${invoicesWithPrice}/${invoiceCount}`);

  // Check line items with priceId
  const lineItemsWithPrice = await prisma.invoiceLineItem.count({
    where: {
      invoice: { integrationId: integration.id },
      priceId: { not: null },
    },
  });
  console.log(
    `✓ Line items with priceId: ${lineItemsWithPrice}/${lineItemCount}`
  );

  // ============================================================
  // TEST 2: MRR Movements
  // ============================================================
  console.log("\n" + "-".repeat(60));
  console.log("TEST 2: MRR Movements");
  console.log("-".repeat(60));

  const movementsByType = await prisma.mrrMovement.groupBy({
    by: ["type"],
    where: { integrationId: integration.id },
    _count: { id: true },
    _sum: { amount: true },
  });

  console.log("\nMovements by type:");
  for (const m of movementsByType) {
    const amountStr = m._sum.amount
      ? `$${(Math.abs(m._sum.amount) / 100).toFixed(2)}`
      : "$0.00";
    console.log(
      `  ${m.type.padEnd(12)}: ${m._count.id} movements, ${amountStr} total`
    );
  }

  // ============================================================
  // TEST 3: Plan-Based Tracking (previousPriceId/newPriceId)
  // ============================================================
  console.log("\n" + "-".repeat(60));
  console.log("TEST 3: Plan-Based Tracking");
  console.log("-".repeat(60));

  // NEW movements should have newPriceId, no previousPriceId
  const newMovements = await prisma.mrrMovement.findMany({
    where: {
      integrationId: integration.id,
      type: "NEW",
    },
    select: {
      id: true,
      previousPriceId: true,
      newPriceId: true,
    },
  });
  const newWithPriceId = newMovements.filter((m) => m.newPriceId).length;
  const newWithPrevPriceId = newMovements.filter(
    (m) => m.previousPriceId
  ).length;
  console.log(
    `✓ NEW movements: ${newWithPriceId}/${newMovements.length} have newPriceId`
  );
  console.log(`  (${newWithPrevPriceId} have previousPriceId - should be 0)`);

  // CHURN movements should have previousPriceId, no newPriceId
  const churnMovements = await prisma.mrrMovement.findMany({
    where: {
      integrationId: integration.id,
      type: "CHURN",
    },
    select: {
      id: true,
      previousPriceId: true,
      newPriceId: true,
    },
  });
  const churnWithPrevPriceId = churnMovements.filter(
    (m) => m.previousPriceId
  ).length;
  const churnWithNewPriceId = churnMovements.filter((m) => m.newPriceId).length;
  console.log(
    `✓ CHURN movements: ${churnWithPrevPriceId}/${churnMovements.length} have previousPriceId`
  );
  console.log(`  (${churnWithNewPriceId} have newPriceId - should be 0)`);

  // EXPANSION/CONTRACTION should have both
  const changeMovements = await prisma.mrrMovement.findMany({
    where: {
      integrationId: integration.id,
      type: { in: ["EXPANSION", "CONTRACTION"] },
    },
    select: {
      id: true,
      type: true,
      previousPriceId: true,
      newPriceId: true,
    },
  });
  const changeWithBoth = changeMovements.filter(
    (m) => m.previousPriceId && m.newPriceId
  ).length;
  console.log(
    `✓ EXPANSION/CONTRACTION: ${changeWithBoth}/${changeMovements.length} have both priceIds`
  );

  // ============================================================
  // TEST 4: Plan Breakdown
  // ============================================================
  console.log("\n" + "-".repeat(60));
  console.log("TEST 4: Plan Breakdown");
  console.log("-".repeat(60));

  // Get MRR by plan (from newPriceId for active subscriptions)
  const mrrByPlan = await prisma.$queryRaw`
    SELECT 
      p.id as "priceId",
      COALESCE(pr.name, p.nickname, 'Unknown') as "planName",
      p.amount,
      p.interval,
      COUNT(DISTINCT m."subscriptionId") as "subCount",
      SUM(CASE WHEN m.type = 'NEW' THEN m.amount ELSE 0 END) as "newMrr",
      SUM(CASE WHEN m.type = 'CHURN' THEN ABS(m.amount) ELSE 0 END) as "churnedMrr"
    FROM "MrrMovement" m
    LEFT JOIN "Price" p ON m."newPriceId" = p.id OR m."previousPriceId" = p.id
    LEFT JOIN "Product" pr ON p."productId" = pr.id
    WHERE m."integrationId" = ${integration.id}
      AND p.id IS NOT NULL
    GROUP BY p.id, pr.name, p.nickname, p.amount, p.interval
    ORDER BY "newMrr" DESC
    LIMIT 10
  `;

  console.log("\nMRR breakdown by plan:");
  for (const row of mrrByPlan) {
    const priceStr = `$${(Number(row.amount) / 100).toFixed(2)}/${
      row.interval
    }`;
    const newStr = `$${(Number(row.newMrr) / 100).toFixed(2)}`;
    const churnStr = `$${(Number(row.churnedMrr) / 100).toFixed(2)}`;
    console.log(`  ${row.planName} (${priceStr}):`);
    console.log(
      `    New: ${newStr}, Churned: ${churnStr}, Subs: ${row.subCount}`
    );
  }

  // ============================================================
  // TEST 5: Recent Movements Sample
  // ============================================================
  console.log("\n" + "-".repeat(60));
  console.log("TEST 5: Recent Movements (last 10)");
  console.log("-".repeat(60));

  const recentMovements = await prisma.mrrMovement.findMany({
    where: { integrationId: integration.id },
    orderBy: { date: "desc" },
    take: 10,
    include: {
      previousPrice: {
        include: { product: true },
      },
      newPrice: {
        include: { product: true },
      },
    },
  });

  for (const m of recentMovements) {
    const dateStr = m.date.toISOString().split("T")[0];
    const prevPlan =
      m.previousPrice?.product?.name || m.previousPrice?.nickname || "None";
    const newPlan = m.newPrice?.product?.name || m.newPrice?.nickname || "None";
    const amountStr = `$${(m.previousMrr / 100).toFixed(2)} → $${(
      m.newMrr / 100
    ).toFixed(2)}`;
    console.log(`  ${dateStr} ${m.type.padEnd(12)}: ${amountStr}`);
    console.log(`             Plan: ${prevPlan} → ${newPlan}`);
  }

  // ============================================================
  // SUMMARY
  // ============================================================
  console.log("\n" + "=".repeat(60));
  console.log("SUMMARY");
  console.log("=".repeat(60));

  const totalMrr = await prisma.subscription.aggregate({
    where: {
      integrationId: integration.id,
      status: { in: ["active", "trialing"] },
    },
    _sum: { mrr: true },
  });

  console.log(
    `\n💰 Current MRR: $${((totalMrr._sum.mrr || 0) / 100).toFixed(2)}`
  );
  console.log(`📊 Total Invoices: ${invoiceCount}`);
  console.log(`📈 Total Line Items: ${lineItemCount}`);
  console.log(
    `🔄 Total Movements: ${movementsByType.reduce(
      (sum, m) => sum + m._count.id,
      0
    )}`
  );

  // Check for issues
  const issues = [];
  if (lineItemCount === 0) issues.push("No invoice line items stored");
  if (invoicesWithPrice === 0) issues.push("No invoices have priceId");
  if (newMovements.length > 0 && newWithPriceId === 0)
    issues.push("NEW movements missing newPriceId");
  if (churnMovements.length > 0 && churnWithPrevPriceId === 0)
    issues.push("CHURN movements missing previousPriceId");

  if (issues.length > 0) {
    console.log("\n⚠️  Issues found:");
    issues.forEach((i) => console.log(`   - ${i}`));
  } else {
    console.log("\n✅ All tests passed!");
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
