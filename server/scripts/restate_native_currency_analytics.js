#!/usr/bin/env node

"use strict";

require("dotenv").config();

const prisma = require("../src/lib/prisma");
const { startRestate } = require("../src/services/backfill");

function parseArgs(argv) {
  const parsed = {
    integrationId: null,
    projectId: null,
    userId: null,
    allActive: false,
    dryRun: false,
    limit: null,
  };

  for (const arg of argv) {
    if (arg === "--all-active") {
      parsed.allActive = true;
    } else if (arg === "--dry-run") {
      parsed.dryRun = true;
    } else if (arg.startsWith("--integration=")) {
      parsed.integrationId = arg.split("=")[1] || null;
    } else if (arg.startsWith("--project=")) {
      parsed.projectId = arg.split("=")[1] || null;
    } else if (arg.startsWith("--user=")) {
      parsed.userId = arg.split("=")[1] || null;
    } else if (arg.startsWith("--limit=")) {
      const limit = Number(arg.split("=")[1]);
      parsed.limit = Number.isFinite(limit) && limit > 0 ? limit : null;
    }
  }

  return parsed;
}

async function loadTargets(options) {
  if (options.integrationId) {
    const integration = await prisma.integration.findUnique({
      where: { id: options.integrationId },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            userId: true,
            user: { select: { email: true } },
          },
        },
      },
    });
    return integration ? [integration] : [];
  }

  const where = {
    isActive: true,
  };

  if (options.projectId) {
    where.projectId = options.projectId;
  }

  if (options.userId) {
    where.project = { userId: options.userId };
  }

  const integrations = await prisma.integration.findMany({
    where,
    include: {
      project: {
        select: {
          id: true,
          name: true,
          userId: true,
          user: { select: { email: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
    ...(options.limit ? { take: options.limit } : {}),
  });

  return integrations;
}

async function hasRunningSyncJob(integrationId) {
  const activeJob = await prisma.syncJob.findFirst({
    where: {
      integrationId,
      status: "running",
      type: { in: ["backfill", "daily", "restate"] },
    },
    select: {
      id: true,
      type: true,
      startedAt: true,
      currentStepKey: true,
    },
  });

  return activeJob;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const targets = await loadTargets(options);

  if (!targets.length) {
    throw new Error("No integrations matched the provided filters");
  }

  console.log(
    `[Restate] Starting native-currency ${
      options.dryRun ? "dry-run" : "restate"
    } for ${targets.length} integration(s)`
  );

  const results = [];
  const failures = [];

  for (const integration of targets) {
    const runningJob = await hasRunningSyncJob(integration.id);
    if (runningJob) {
      console.log(
        `[Restate] Skipping ${integration.id} (${integration.project.name}) because ${runningJob.type} job ${runningJob.id} is already running`
      );
      results.push({
        integrationId: integration.id,
        projectId: integration.projectId,
        projectName: integration.project.name,
        status: "skipped_running_job",
        runningJob,
      });
      continue;
    }

    console.log(
      `[Restate] ${options.dryRun ? "Dry-running" : "Restating"} ${integration.id} ` +
        `(${integration.project.name} / ${integration.platformId || "unknown_account"})`
    );

    try {
      const result = await startRestate(integration.id, {
        dryRun: options.dryRun,
      });

      results.push({
        integrationId: integration.id,
        projectId: integration.projectId,
        projectName: integration.project.name,
        status: "completed",
        result,
      });
    } catch (error) {
      console.error(
        `[Restate] Failed for ${integration.id} (${integration.project.name}): ${error.message}`
      );
      failures.push({
        integrationId: integration.id,
        projectId: integration.projectId,
        projectName: integration.project.name,
        error: error.message,
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: options.dryRun ? "dry-run" : "restate",
        totalTargets: targets.length,
        completed: results.filter((row) => row.status === "completed").length,
        skipped: results.filter((row) => row.status !== "completed").length,
        failed: failures.length,
        results,
        failures,
      },
      null,
      2
    )
  );

  if (failures.length > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error("[Restate] Fatal error:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
