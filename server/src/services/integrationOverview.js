const { Prisma } = require("@prisma/client");
const prisma = require("../lib/prisma");
const { buildSyncStatusPayload } = require("./syncJobState");

function buildLatestJobMap(syncJobs) {
  const latestJobByIntegration = new Map();

  for (const job of syncJobs) {
    if (!latestJobByIntegration.has(job.integrationId)) {
      latestJobByIntegration.set(job.integrationId, job);
      continue;
    }

    const existing = latestJobByIntegration.get(job.integrationId);
    if (existing.status !== "running" && job.status === "running") {
      latestJobByIntegration.set(job.integrationId, job);
    }
  }

  return latestJobByIntegration;
}

function mapCountRows(rows) {
  return new Map(
    rows.map((row) => [row.integrationId, row._count?._all || 0])
  );
}

function mapRawCountRows(rows) {
  return new Map(
    rows.map((row) => [row.integrationId, Number(row.count || 0)])
  );
}

function buildCursorLagHours(lastRunAt) {
  if (!lastRunAt) return null;

  return Number(
    ((Date.now() - new Date(lastRunAt).getTime()) / (1000 * 60 * 60)).toFixed(2)
  );
}

async function loadIntegrationOverviewRows(integrationIds) {
  if (!integrationIds.length) {
    return {
      latestJobByIntegration: new Map(),
      cursorByIntegration: new Map(),
      productCounts: new Map(),
      priceCounts: new Map(),
      customerCounts: new Map(),
      subscriptionCounts: new Map(),
      invoiceCounts: new Map(),
      chargeCounts: new Map(),
      movementCounts: new Map(),
      snapshotCounts: new Map(),
      snapshotRanges: new Map(),
    };
  }

  const [
    syncJobs,
    syncCursors,
    productRows,
    priceRows,
    customerRows,
    subscriptionRows,
    invoiceRows,
    chargeRows,
    movementRows,
    snapshotRows,
  ] = await Promise.all([
    prisma.syncJob.findMany({
      where: {
        integrationId: { in: integrationIds },
        type: { in: ["backfill", "restate", "daily"] },
      },
      orderBy: [{ integrationId: "asc" }, { startedAt: "desc" }],
    }),
    prisma.syncCursor.findMany({
      where: { integrationId: { in: integrationIds } },
      select: {
        integrationId: true,
        lastInvoiceCreatedAt: true,
        lastChargeCreatedAt: true,
        lastRunAt: true,
      },
    }),
    prisma.product.groupBy({
      by: ["integrationId"],
      where: { integrationId: { in: integrationIds } },
      _count: { _all: true },
    }),
    prisma.price.groupBy({
      by: ["integrationId"],
      where: { integrationId: { in: integrationIds } },
      _count: { _all: true },
    }),
    prisma.customer.groupBy({
      by: ["integrationId"],
      where: { integrationId: { in: integrationIds } },
      _count: { _all: true },
    }),
    prisma.subscription.groupBy({
      by: ["integrationId"],
      where: { integrationId: { in: integrationIds } },
      _count: { _all: true },
    }),
    prisma.invoice.groupBy({
      by: ["integrationId"],
      where: { integrationId: { in: integrationIds } },
      _count: { _all: true },
    }),
    prisma.charge.groupBy({
      by: ["integrationId"],
      where: { integrationId: { in: integrationIds } },
      _count: { _all: true },
    }),
    prisma.mrrMovement.groupBy({
      by: ["integrationId"],
      where: { integrationId: { in: integrationIds } },
      _count: { _all: true },
    }),
    prisma.$queryRaw`
      SELECT
        ds."integrationId",
        COUNT(DISTINCT ds.date)::int AS count,
        MIN(ds.date) AS "minDate",
        MAX(ds.date) AS "maxDate"
      FROM "DailySnapshot" ds
      WHERE ds."integrationId" IN (${Prisma.join(integrationIds)})
      GROUP BY ds."integrationId"
    `,
  ]);

  return {
    latestJobByIntegration: buildLatestJobMap(syncJobs),
    cursorByIntegration: new Map(
      syncCursors.map((cursor) => [cursor.integrationId, cursor])
    ),
    productCounts: mapCountRows(productRows),
    priceCounts: mapCountRows(priceRows),
    customerCounts: mapCountRows(customerRows),
    subscriptionCounts: mapCountRows(subscriptionRows),
    invoiceCounts: mapCountRows(invoiceRows),
    chargeCounts: mapCountRows(chargeRows),
    movementCounts: mapCountRows(movementRows),
    snapshotCounts: mapRawCountRows(snapshotRows),
    snapshotRanges: new Map(
      snapshotRows.map((row) => [
        row.integrationId,
        {
          firstSnapshotAt: row.minDate || null,
          lastSnapshotAt: row.maxDate || null,
        },
      ])
    ),
  };
}

async function buildProjectIntegrationOverview(projectId) {
  const integrations = await prisma.integration.findMany({
    where: { projectId },
    select: {
      id: true,
      provider: true,
      platformId: true,
      isActive: true,
      lastSyncAt: true,
      lastSyncStatus: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const integrationIds = integrations.map((integration) => integration.id);
  const overviewRows = await loadIntegrationOverviewRows(integrationIds);

  return integrations.map((integration) => {
    const cursor = overviewRows.cursorByIntegration.get(integration.id) || null;
    const sync = {
      ...buildSyncStatusPayload(
        integration,
        overviewRows.latestJobByIntegration.get(integration.id) || null
      ),
      integration: {
        id: integration.id,
        provider: integration.provider,
        platformId: integration.platformId,
        isActive: integration.isActive,
      },
      lastInvoiceCursorAt: cursor?.lastInvoiceCreatedAt || null,
      lastChargeCursorAt: cursor?.lastChargeCreatedAt || null,
      cursorLagHours: buildCursorLagHours(cursor?.lastRunAt || null),
    };

    const dbCounts = {
      products: overviewRows.productCounts.get(integration.id) || 0,
      prices: overviewRows.priceCounts.get(integration.id) || 0,
      customers: overviewRows.customerCounts.get(integration.id) || 0,
      subscriptions: overviewRows.subscriptionCounts.get(integration.id) || 0,
      invoices: overviewRows.invoiceCounts.get(integration.id) || 0,
      charges: overviewRows.chargeCounts.get(integration.id) || 0,
      movements: overviewRows.movementCounts.get(integration.id) || 0,
      snapshots: overviewRows.snapshotCounts.get(integration.id) || 0,
    };

    const coverage = overviewRows.snapshotRanges.get(integration.id) || {
      firstSnapshotAt: null,
      lastSnapshotAt: null,
    };

    const hasBackfilledData =
      dbCounts.snapshots > 0 ||
      dbCounts.invoices > 0 ||
      dbCounts.subscriptions > 0 ||
      dbCounts.customers > 0;

    return {
      ...integration,
      sync,
      dbCounts,
      coverage,
      flags: {
        hasBackfilledData,
        needsInitialBackfill:
          !hasBackfilledData &&
          sync.status !== "running" &&
          sync.status !== "pending",
        isSyncing: sync.status === "running",
        syncFailed: sync.status === "failed",
      },
    };
  });
}

function summarizeProjectIntegrationOverview(integrations) {
  let lastSyncedAt = null;

  for (const integration of integrations) {
    if (
      integration.lastSyncAt &&
      (!lastSyncedAt ||
        new Date(integration.lastSyncAt).getTime() >
          new Date(lastSyncedAt).getTime())
    ) {
      lastSyncedAt = integration.lastSyncAt;
    }
  }

  return {
    totalIntegrations: integrations.length,
    activeIntegrations: integrations.filter((item) => item.isActive).length,
    backfilledIntegrations: integrations.filter(
      (item) => item.flags.hasBackfilledData
    ).length,
    syncingIntegrations: integrations.filter((item) => item.flags.isSyncing)
      .length,
    failedIntegrations: integrations.filter((item) => item.flags.syncFailed)
      .length,
    pendingBackfills: integrations.filter((item) => item.flags.needsInitialBackfill)
      .length,
    totalCustomers: integrations.reduce(
      (sum, item) => sum + item.dbCounts.customers,
      0
    ),
    totalSubscriptions: integrations.reduce(
      (sum, item) => sum + item.dbCounts.subscriptions,
      0
    ),
    totalInvoices: integrations.reduce(
      (sum, item) => sum + item.dbCounts.invoices,
      0
    ),
    totalSnapshots: integrations.reduce(
      (sum, item) => sum + item.dbCounts.snapshots,
      0
    ),
    lastSyncedAt,
  };
}

module.exports = {
  buildProjectIntegrationOverview,
  summarizeProjectIntegrationOverview,
};
