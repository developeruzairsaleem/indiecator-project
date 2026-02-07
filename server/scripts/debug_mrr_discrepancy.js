/**
 * Debug script to find MRR discrepancies between movement totals and actual MRR
 * 
 * Run with: node scripts/debug_mrr_discrepancy.js
 */

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function debugMrrDiscrepancy() {
  console.log("=== MRR DISCREPANCY DEBUG ===\n");

  // Get all integrations
  const integrations = await prisma.integration.findMany({
    where: { isActive: true },
    include: { project: true }
  });

  for (const integration of integrations) {
    console.log(`\n--- Integration: ${integration.platformId} (${integration.project?.name}) ---`);

    // 1. Get current MRR from latest snapshot
    const latestSnapshot = await prisma.dailySnapshot.findFirst({
      where: { integrationId: integration.id },
      orderBy: { date: 'desc' }
    });

    const snapshotMrr = latestSnapshot?.mrr || 0;
    console.log(`\n1. Latest Snapshot MRR: $${(snapshotMrr / 100).toFixed(2)}`);

    // 2. Calculate MRR from active subscriptions (using MrrMovement)
    const mrrData = await prisma.$queryRaw`
      SELECT DISTINCT ON (m."subscriptionId")
        m."subscriptionId",
        m."newMrr",
        m."type",
        m."date"
      FROM "MrrMovement" m
      WHERE m."integrationId" = ${integration.id}
      ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
    `;

    let calculatedMrr = 0;
    let activeSubCount = 0;
    let churnedSubCount = 0;

    for (const row of mrrData) {
      if (row.newMrr > 0) {
        calculatedMrr += row.newMrr;
        activeSubCount++;
      } else {
        churnedSubCount++;
      }
    }

    console.log(`2. Calculated MRR from MrrMovements: $${(calculatedMrr / 100).toFixed(2)}`);
    console.log(`   Active subscriptions: ${activeSubCount}, Churned: ${churnedSubCount}`);

    // 3. Sum all movements by type
    const movementSums = await prisma.mrrMovement.groupBy({
      by: ['type'],
      where: { integrationId: integration.id },
      _sum: { amount: true },
      _count: true
    });

    console.log(`\n3. All-time Movement Totals:`);
    let totalNew = 0, totalExpansion = 0, totalContraction = 0, totalChurn = 0, totalReactivation = 0;

    for (const m of movementSums) {
      const amount = m._sum.amount || 0;
      console.log(`   ${m.type}: ${m._count} movements, $${(amount / 100).toFixed(2)}`);
      
      switch (m.type) {
        case 'NEW': totalNew = amount; break;
        case 'EXPANSION': totalExpansion = amount; break;
        case 'CONTRACTION': totalContraction = Math.abs(amount); break;
        case 'CHURN': totalChurn = Math.abs(amount); break;
        case 'REACTIVATION': totalReactivation = amount; break;
      }
    }

    const netMovement = totalNew + totalExpansion + totalReactivation - totalContraction - totalChurn;
    console.log(`\n4. Net Movement (all-time): $${(netMovement / 100).toFixed(2)}`);
    console.log(`   Formula: ${(totalNew/100).toFixed(0)} + ${(totalExpansion/100).toFixed(0)} + ${(totalReactivation/100).toFixed(0)} - ${(totalContraction/100).toFixed(0)} - ${(totalChurn/100).toFixed(0)}`);

    // 5. Check for discrepancy
    const discrepancy = calculatedMrr - netMovement;
    console.log(`\n5. DISCREPANCY: $${(discrepancy / 100).toFixed(2)}`);
    
    if (Math.abs(discrepancy) > 100) { // More than $1 difference
      console.log(`   ⚠️  WARNING: Significant discrepancy detected!`);
      console.log(`   This means the sum of movements doesn't match current MRR.`);
      
      // Find potential issues
      console.log(`\n6. Investigating potential issues...`);
      
      // Check for duplicate movements
      const duplicates = await prisma.$queryRaw`
        SELECT "subscriptionId", "type", COUNT(*) as count
        FROM "MrrMovement"
        WHERE "integrationId" = ${integration.id}
        GROUP BY "subscriptionId", "type"
        HAVING COUNT(*) > 1
        LIMIT 10
      `;
      
      if (duplicates.length > 0) {
        console.log(`   Found ${duplicates.length} subscription/type combos with multiple movements:`);
        for (const d of duplicates) {
          console.log(`     - Sub ${d.subscriptionId.slice(0,8)}...: ${d.type} x${d.count}`);
        }
      }

      // Check for subscriptions without movements
      const subsWithoutMovements = await prisma.subscription.count({
        where: {
          integrationId: integration.id,
          id: {
            notIn: (await prisma.mrrMovement.findMany({
              where: { integrationId: integration.id },
              select: { subscriptionId: true },
              distinct: ['subscriptionId']
            })).map(m => m.subscriptionId)
          }
        }
      });

      if (subsWithoutMovements > 0) {
        console.log(`   Found ${subsWithoutMovements} subscriptions without any movements!`);
      }

      // Check for NEW movements without matching CHURN for canceled subs
      const canceledWithoutChurn = await prisma.$queryRaw`
        SELECT s.id, s."platformId", s.status, s."endedAt"
        FROM "Subscription" s
        WHERE s."integrationId" = ${integration.id}
          AND (s.status = 'canceled' OR s."endedAt" IS NOT NULL)
          AND NOT EXISTS (
            SELECT 1 FROM "MrrMovement" m
            WHERE m."subscriptionId" = s.id AND m."type" = 'CHURN'
          )
        LIMIT 10
      `;

      if (canceledWithoutChurn.length > 0) {
        console.log(`   Found ${canceledWithoutChurn.length} canceled subscriptions WITHOUT CHURN movement!`);
        for (const s of canceledWithoutChurn) {
          console.log(`     - ${s.platformId} (status: ${s.status})`);
        }
      }
    } else {
      console.log(`   ✅ No significant discrepancy.`);
    }
  }

  console.log("\n=== DEBUG COMPLETE ===");
}

debugMrrDiscrepancy()
  .catch(e => console.error(e))
  .finally(async () => {
    await prisma.$disconnect();
  });
