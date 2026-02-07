/**
 * Debug script to find subscriptions with MRR mismatches
 * 
 * Run with: node scripts/find_mrr_mismatch.js
 */

const { PrismaClient } = require("@prisma/client");
const fs = require('fs');
const prisma = new PrismaClient();

const LOG_PATH = '/Users/macbookpro/Desktop/indiecator_project/.cursor/debug.log';

function log(data) {
  const entry = JSON.stringify({ ...data, timestamp: Date.now(), sessionId: 'debug-session' }) + '\n';
  fs.appendFileSync(LOG_PATH, entry);
  console.log(JSON.stringify(data, null, 2));
}

async function findMrrMismatch() {
  log({ location: 'find_mrr_mismatch:start', message: 'Starting MRR mismatch analysis', hypothesisId: 'H2' });

  // Get all integrations
  const integrations = await prisma.integration.findMany({
    where: { isActive: true },
    include: { project: true }
  });

  for (const integration of integrations) {
    log({ location: 'find_mrr_mismatch:integration', message: `Analyzing integration ${integration.platformId}`, data: { integrationId: integration.id }, hypothesisId: 'H2' });

    // Get all subscriptions with their current MRR
    const subscriptions = await prisma.subscription.findMany({
      where: { integrationId: integration.id },
      select: { id: true, platformId: true, status: true, mrr: true, endedAt: true, canceledAt: true }
    });

    log({ location: 'find_mrr_mismatch:subCount', message: `Found ${subscriptions.length} subscriptions`, hypothesisId: 'H2' });

    // For each subscription, get its latest movement and compare
    let totalCurrentMrr = 0;
    let totalMovementMrr = 0;
    const mismatches = [];

    for (const sub of subscriptions) {
      // Get latest movement for this subscription
      const latestMovement = await prisma.mrrMovement.findFirst({
        where: { subscriptionId: sub.id },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }]
      });

      const movementMrr = latestMovement?.newMrr || 0;
      const currentMrr = sub.mrr || 0;

      // Only count active subscriptions for current MRR
      const isActive = ['active', 'trialing', 'past_due'].includes(sub.status);
      if (isActive) {
        totalCurrentMrr += currentMrr;
      }

      // Movement MRR counts subscriptions where newMrr > 0 (the calculation method)
      if (movementMrr > 0) {
        totalMovementMrr += movementMrr;
      }

      // Check for mismatches
      const hasEndedWithoutChurn = (sub.status === 'canceled' || sub.endedAt) && latestMovement?.type !== 'CHURN';
      const mrrMismatch = isActive && currentMrr !== movementMrr;
      const activeButNoMovement = isActive && !latestMovement;

      if (hasEndedWithoutChurn || mrrMismatch || activeButNoMovement) {
        mismatches.push({
          platformId: sub.platformId,
          status: sub.status,
          currentMrr,
          movementMrr,
          latestMovementType: latestMovement?.type || 'NONE',
          hasEndedWithoutChurn,
          mrrMismatch,
          activeButNoMovement
        });
      }
    }

    log({
      location: 'find_mrr_mismatch:totals',
      message: 'MRR totals comparison',
      data: {
        totalCurrentMrr,
        totalMovementMrr,
        discrepancy: totalMovementMrr - totalCurrentMrr,
        mismatchCount: mismatches.length
      },
      hypothesisId: 'H2'
    });

    if (mismatches.length > 0) {
      log({
        location: 'find_mrr_mismatch:mismatches',
        message: 'Found subscription mismatches',
        data: { mismatches: mismatches.slice(0, 20) }, // Limit to first 20
        hypothesisId: 'H2'
      });
    }

    // Check for canceled subs without CHURN
    const canceledWithoutChurn = await prisma.$queryRaw`
      SELECT s.id, s."platformId", s.status, s."endedAt", s.mrr,
             m.type as "lastMoveType", m."newMrr" as "lastMoveMrr"
      FROM "Subscription" s
      LEFT JOIN LATERAL (
        SELECT type, "newMrr" FROM "MrrMovement" 
        WHERE "subscriptionId" = s.id 
        ORDER BY date DESC, "createdAt" DESC 
        LIMIT 1
      ) m ON true
      WHERE s."integrationId" = ${integration.id}
        AND (s.status = 'canceled' OR s."endedAt" IS NOT NULL)
        AND (m.type IS NULL OR m.type != 'CHURN')
      LIMIT 20
    `;

    if (canceledWithoutChurn.length > 0) {
      log({
        location: 'find_mrr_mismatch:canceledWithoutChurn',
        message: 'Canceled subscriptions without CHURN movement',
        data: {
          count: canceledWithoutChurn.length,
          samples: canceledWithoutChurn.map(s => ({
            platformId: s.platformId,
            status: s.status,
            mrr: s.mrr,
            lastMoveType: s.lastMoveType,
            lastMoveMrr: s.lastMoveMrr
          }))
        },
        hypothesisId: 'H2'
      });
    }

    // Check for duplicate movements
    const duplicates = await prisma.$queryRaw`
      SELECT "subscriptionId", "type", COUNT(*) as count,
             SUM(amount) as "totalAmount"
      FROM "MrrMovement"
      WHERE "integrationId" = ${integration.id}
      GROUP BY "subscriptionId", "type"
      HAVING COUNT(*) > 1
      ORDER BY count DESC
      LIMIT 10
    `;

    if (duplicates.length > 0) {
      log({
        location: 'find_mrr_mismatch:duplicates',
        message: 'Duplicate movements found',
        data: { duplicates },
        hypothesisId: 'H3'
      });
    }
  }

  log({ location: 'find_mrr_mismatch:done', message: 'Analysis complete', hypothesisId: 'H2' });
}

findMrrMismatch()
  .catch(e => {
    log({ location: 'find_mrr_mismatch:error', message: e.message, hypothesisId: 'H2' });
    console.error(e);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
