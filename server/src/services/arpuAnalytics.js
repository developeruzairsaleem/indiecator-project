const prisma = require("../lib/prisma");

function toDate(value) {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function startOfUtcDay(date) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function endOfUtcDay(date) {
  const d = new Date(date);
  d.setUTCHours(23, 59, 59, 999);
  return d;
}

function toDayKey(date) {
  return new Date(date).toISOString().split("T")[0];
}

function enumerateDayKeys(start, end) {
  const days = [];
  const current = startOfUtcDay(start);
  const last = startOfUtcDay(end);

  while (current <= last) {
    days.push(toDayKey(current));
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return days;
}

function calculateArpu(mrr, activeCustomers) {
  if (!activeCustomers || activeCustomers <= 0) return 0;
  return Math.round(mrr / activeCustomers);
}

function calculateArppu(mrr, payingCustomers) {
  if (!payingCustomers || payingCustomers <= 0) return 0;
  return Math.round(mrr / payingCustomers);
}

function normalizeArpuPoint(point) {
  const mrr = Number(point.mrr || 0);
  const activeCustomers = Number(point.activeCustomers || 0);
  const payingCustomers = Number(point.payingCustomers || 0);
  const trialingCustomers = Number(point.trialingCustomers || 0);

  return {
    date: point.date,
    mrr,
    activeCustomers,
    payingCustomers,
    trialingCustomers,
    arpu: calculateArpu(mrr, activeCustomers),
    arppu: calculateArppu(mrr, payingCustomers),
  };
}

function aggregateSnapshotsByDate(snapshots) {
  const map = new Map();

  for (const snapshot of snapshots) {
    const date = toDayKey(snapshot.date);
    const existing = map.get(date) || {
      date,
      mrr: 0,
      activeCustomers: 0,
      payingCustomers: 0,
      trialingCustomers: 0,
    };

    existing.mrr += Number(snapshot.mrr || 0);
    existing.activeCustomers += Number(snapshot.activeCustomers || 0);
    existing.payingCustomers += Number(snapshot.payingCustomers || 0);
    existing.trialingCustomers += Number(snapshot.trialingCustomers || 0);

    map.set(date, existing);
  }

  return Array.from(map.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((point) => normalizeArpuPoint(point));
}

function findLatestBeforeOrOn(rows, date) {
  if (!rows || rows.length === 0) return null;

  let result = null;
  const target = date.getTime();

  for (const row of rows) {
    const ts = new Date(row.date || row.effectiveAt).getTime();
    if (ts <= target) {
      result = row;
    } else {
      break;
    }
  }

  return result;
}

function resolvePlanStatusForDay(subscription, statusRows, dayEnd) {
  const latestStatus = findLatestBeforeOrOn(statusRows, dayEnd);
  return latestStatus?.status || subscription.status;
}

function resolvePlanMovementForDay(movementRows, dayEnd) {
  return findLatestBeforeOrOn(movementRows, dayEnd);
}

async function buildNonPlanHistory({ integrationIds, start, end, dbClient }) {
  if (!integrationIds || integrationIds.length === 0) {
    return [];
  }

  const snapshots = await dbClient.dailySnapshot.findMany({
    where: {
      integrationId: { in: integrationIds },
      date: { gte: startOfUtcDay(start), lte: endOfUtcDay(end) },
    },
    select: {
      date: true,
      mrr: true,
      activeCustomers: true,
      payingCustomers: true,
      trialingCustomers: true,
    },
    orderBy: { date: "asc" },
  });

  return aggregateSnapshotsByDate(snapshots);
}

async function buildPlanHistory({
  integrationId,
  planId,
  start,
  end,
  dbClient,
}) {
  const dayKeys = enumerateDayKeys(start, end);

  const subscriptions = await dbClient.subscription.findMany({
    where: {
      integrationId,
      OR: [
        { priceId: planId },
        {
          mrrMovements: {
            some: {
              OR: [{ newPriceId: planId }, { previousPriceId: planId }],
            },
          },
        },
      ],
    },
    select: {
      id: true,
      customerId: true,
      status: true,
      priceId: true,
    },
  });

  if (subscriptions.length === 0) {
    return dayKeys.map((date) =>
      normalizeArpuPoint({
        date,
        mrr: 0,
        activeCustomers: 0,
        payingCustomers: 0,
        trialingCustomers: 0,
      })
    );
  }

  const subscriptionIds = subscriptions.map((s) => s.id);

  const [movements, statuses] = await Promise.all([
    dbClient.mrrMovement.findMany({
      where: {
        integrationId,
        subscriptionId: { in: subscriptionIds },
        date: { lte: endOfUtcDay(end) },
      },
      select: {
        subscriptionId: true,
        date: true,
        newMrr: true,
        newPriceId: true,
      },
      orderBy: [{ subscriptionId: "asc" }, { date: "asc" }, { createdAt: "asc" }],
    }),
    dbClient.subscriptionStatusHistory.findMany({
      where: {
        integrationId,
        subscriptionId: { in: subscriptionIds },
        effectiveAt: { lte: endOfUtcDay(end) },
      },
      select: {
        subscriptionId: true,
        status: true,
        effectiveAt: true,
      },
      orderBy: [{ subscriptionId: "asc" }, { effectiveAt: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const movementsBySubscription = new Map();
  for (const movement of movements) {
    if (!movementsBySubscription.has(movement.subscriptionId)) {
      movementsBySubscription.set(movement.subscriptionId, []);
    }
    movementsBySubscription.get(movement.subscriptionId).push(movement);
  }

  const statusesBySubscription = new Map();
  for (const row of statuses) {
    if (!statusesBySubscription.has(row.subscriptionId)) {
      statusesBySubscription.set(row.subscriptionId, []);
    }
    statusesBySubscription.get(row.subscriptionId).push(row);
  }

  const history = [];

  for (const date of dayKeys) {
    const dayEnd = endOfUtcDay(new Date(`${date}T00:00:00.000Z`));

    const payingCustomerIds = new Set();
    const trialingCustomerIds = new Set();

    let mrr = 0;

    for (const subscription of subscriptions) {
      const movementRows = movementsBySubscription.get(subscription.id) || [];
      const statusRows = statusesBySubscription.get(subscription.id) || [];

      const latestMovement = resolvePlanMovementForDay(movementRows, dayEnd);
      const latestStatus = resolvePlanStatusForDay(subscription, statusRows, dayEnd);

      const fallbackOnPlan = !latestMovement && subscription.priceId === planId;
      const onPlan =
        (latestMovement && latestMovement.newPriceId === planId) || fallbackOnPlan;

      if (!onPlan) {
        continue;
      }

      const ledgerMrr = latestMovement ? Math.max(0, Number(latestMovement.newMrr || 0)) : 0;

      if (ledgerMrr > 0) {
        mrr += ledgerMrr;
        payingCustomerIds.add(subscription.customerId);
        continue;
      }

      if (latestStatus === "trialing") {
        trialingCustomerIds.add(subscription.customerId);
      }
    }

    for (const customerId of payingCustomerIds) {
      trialingCustomerIds.delete(customerId);
    }

    history.push(
      normalizeArpuPoint({
        date,
        mrr,
        activeCustomers: payingCustomerIds.size + trialingCustomerIds.size,
        payingCustomers: payingCustomerIds.size,
        trialingCustomers: trialingCustomerIds.size,
      })
    );
  }

  return history;
}

function buildSummaryFromHistory(history) {
  if (!history || history.length === 0) {
    return {
      mrr: 0,
      activeCustomers: 0,
      payingCustomers: 0,
      trialingCustomers: 0,
      arpu: 0,
      arppu: 0,
    };
  }

  const latest = history[history.length - 1];
  return {
    mrr: latest.mrr,
    activeCustomers: latest.activeCustomers,
    payingCustomers: latest.payingCustomers,
    trialingCustomers: latest.trialingCustomers,
    arpu: latest.arpu,
    arppu: latest.arppu,
  };
}

function safeDelta(current, previous) {
  if (!previous) {
    return current === 0 ? 0 : 100;
  }
  return ((current - previous) / previous) * 100;
}

function buildComparison(currentSummary, previousSummary) {
  return {
    previousPeriodArpu: Number(previousSummary.arpu || 0),
    previousPeriodArppu: Number(previousSummary.arppu || 0),
    arpuDeltaPct: safeDelta(
      Number(currentSummary.arpu || 0),
      Number(previousSummary.arpu || 0)
    ),
    arppuDeltaPct: safeDelta(
      Number(currentSummary.arppu || 0),
      Number(previousSummary.arppu || 0)
    ),
    previousPeriodMrr: Number(previousSummary.mrr || 0),
    mrrDeltaPct: safeDelta(
      Number(currentSummary.mrr || 0),
      Number(previousSummary.mrr || 0)
    ),
  };
}

async function getArpuAnalytics(options = {}, dbClient = prisma) {
  const {
    integrationIds,
    start,
    end,
    planId = null,
    integrationId = null,
  } = options;

  const startDate = toDate(start);
  const endDate = toDate(end);

  if (!startDate || !endDate) {
    throw new Error("Invalid date range for ARPU analytics");
  }

  let history = [];

  if (planId) {
    const resolvedIntegrationId =
      integrationId || (Array.isArray(integrationIds) ? integrationIds[0] : null);

    if (!resolvedIntegrationId) {
      throw new Error("Plan ARPU analytics requires an integration ID");
    }

    history = await buildPlanHistory({
      integrationId: resolvedIntegrationId,
      planId,
      start: startDate,
      end: endDate,
      dbClient,
    });
  } else {
    history = await buildNonPlanHistory({
      integrationIds: integrationIds || [],
      start: startDate,
      end: endDate,
      dbClient,
    });
  }

  return {
    summary: buildSummaryFromHistory(history),
    history,
  };
}

module.exports = {
  getArpuAnalytics,
  buildComparison,
};
