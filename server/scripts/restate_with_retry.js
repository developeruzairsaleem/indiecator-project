#!/usr/bin/env node

require("dotenv").config();

const backfill = require("../src/services/backfill");
const prisma = require("../src/lib/prisma");

const integrationId = process.argv[2];

if (!integrationId) {
  console.error(
    "Usage: node scripts/restate_with_retry.js <integrationId> [maxAttempts]"
  );
  process.exit(1);
}

const maxAttempts = Number(process.argv[3] || process.env.RESTATE_MAX_ATTEMPTS || 20);
const baseDelaySeconds = Number(process.env.RESTATE_RETRY_DELAY_SEC || 30);
const staleMinutes = Number(process.env.RESTATE_STALE_MINUTES || 20);

function isTransientError(error) {
  const code = String(error?.code || "");
  const message = String(error?.message || "");

  if (["P1001", "P1017", "P2024"].includes(code)) {
    return true;
  }

  return (
    message.includes("Can't reach database server") ||
    message.includes("Server has closed the connection") ||
    message.includes("Timed out fetching a new connection from the connection pool")
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function markStaleRunningJobs() {
  const cutoff = new Date(Date.now() - staleMinutes * 60 * 1000);

  const staleJobs = await prisma.syncJob.findMany({
    where: {
      integrationId,
      status: "running",
      type: { in: ["backfill", "daily", "restate"] },
      startedAt: { lt: cutoff },
    },
    select: { id: true, type: true, startedAt: true },
  });

  if (staleJobs.length === 0) {
    return 0;
  }

  await prisma.syncJob.updateMany({
    where: { id: { in: staleJobs.map((job) => job.id) } },
    data: {
      status: "failed",
      endedAt: new Date(),
      error: "Marked stale by restate retry runner",
    },
  });

  console.log(
    `[RestateRetry] Marked ${staleJobs.length} stale running sync job(s) as failed`
  );
  return staleJobs.length;
}

async function getActiveSyncJob() {
  return prisma.syncJob.findFirst({
    where: {
      integrationId,
      status: "running",
      type: { in: ["backfill", "daily", "restate"] },
    },
    orderBy: { startedAt: "desc" },
    select: { id: true, type: true, startedAt: true },
  });
}

async function run() {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      console.log(`[RestateRetry] Attempt ${attempt}/${maxAttempts}`);

      await markStaleRunningJobs();

      const activeJob = await getActiveSyncJob();
      if (activeJob) {
        console.log(
          `[RestateRetry] Active ${activeJob.type} job ${activeJob.id} started at ${activeJob.startedAt.toISOString()}, waiting...`
        );
        await sleep(baseDelaySeconds * 1000);
        continue;
      }

      const result = await backfill.startRestate(integrationId, {
        dryRun: false,
      });

      console.log("[RestateRetry] RESTATE_SUCCESS");
      console.log(JSON.stringify(result, null, 2));
      return;
    } catch (error) {
      console.error(
        `[RestateRetry] Attempt ${attempt} failed: ${error.message}`
      );

      if (!isTransientError(error) || attempt === maxAttempts) {
        throw error;
      }

      const delaySeconds = baseDelaySeconds * Math.min(attempt, 6);
      console.log(`[RestateRetry] Retrying in ${delaySeconds}s...`);
      await sleep(delaySeconds * 1000);
    }
  }
}

run()
  .catch((error) => {
    console.error("[RestateRetry] Fatal failure:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await prisma.$disconnect();
    } catch (_) {
      // ignore
    }
  });
