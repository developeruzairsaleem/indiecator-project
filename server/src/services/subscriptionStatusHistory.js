const prisma = require("../lib/prisma");

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toSecondIso(date) {
  const d = toDate(date) || new Date();
  return new Date(Math.floor(d.getTime() / 1000) * 1000).toISOString();
}

function buildStatusHistoryDedupeKey({
  subscriptionId,
  status,
  pauseCollectionBehavior = null,
  pauseCollectionResumesAt = null,
  effectiveAt,
  source,
  sourceId,
}) {
  const pauseKey = pauseCollectionBehavior || "none";
  const resumesKey = toDate(pauseCollectionResumesAt)
    ? toSecondIso(pauseCollectionResumesAt)
    : "none";
  if (sourceId) {
    return `status:${source}:${subscriptionId}:${sourceId}:${status}:${pauseKey}:${resumesKey}:${toSecondIso(
      effectiveAt
    )}`;
  }

  return `status:${source}:${subscriptionId}:${status}:${pauseKey}:${resumesKey}:${toSecondIso(effectiveAt)}`;
}

async function getLatestStatusHistoryRow(subscriptionId, dbClient = prisma) {
  return dbClient.subscriptionStatusHistory.findFirst({
    where: { subscriptionId },
    orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }],
  });
}

async function recordSubscriptionStatusTransition(params) {
  const {
    subscriptionId,
    integrationId,
    status,
    pauseCollectionBehavior = null,
    pauseCollectionResumesAt = null,
    effectiveAt,
    source = "manual",
    sourceId = null,
    dedupeKey = null,
    dbClient = prisma,
  } = params;

  if (!subscriptionId || !integrationId || !status) {
    return null;
  }

  const resolvedEffectiveAt = toDate(effectiveAt) || new Date();

  const latest = await getLatestStatusHistoryRow(subscriptionId, dbClient);
  if (
    latest &&
    latest.status === status &&
    (latest.pauseCollectionBehavior || null) === (pauseCollectionBehavior || null) &&
    (toDate(latest.pauseCollectionResumesAt)?.getTime() || null) ===
      (toDate(pauseCollectionResumesAt)?.getTime() || null) &&
    latest.effectiveAt.getTime() === resolvedEffectiveAt.getTime()
  ) {
    return latest;
  }

  const finalDedupeKey =
    dedupeKey ||
    buildStatusHistoryDedupeKey({
      subscriptionId,
      status,
      pauseCollectionBehavior,
      pauseCollectionResumesAt,
      effectiveAt: resolvedEffectiveAt,
      source,
      sourceId,
    });

  try {
    return await dbClient.subscriptionStatusHistory.create({
      data: {
        subscriptionId,
        integrationId,
        status,
        pauseCollectionBehavior,
        pauseCollectionResumesAt,
        effectiveAt: resolvedEffectiveAt,
        source,
        sourceId,
        dedupeKey: finalDedupeKey,
      },
    });
  } catch (error) {
    if (error.code !== "P2002") {
      throw error;
    }

    if (!finalDedupeKey) {
      return dbClient.subscriptionStatusHistory.findFirst({
        where: {
          subscriptionId,
          status,
          pauseCollectionBehavior,
          pauseCollectionResumesAt,
          effectiveAt: resolvedEffectiveAt,
        },
        orderBy: { createdAt: "desc" },
      });
    }

    return dbClient.subscriptionStatusHistory.findUnique({
      where: { dedupeKey: finalDedupeKey },
    });
  }
}

function buildBackfillSeedEvents(subscription) {
  const events = [];

  const startedAt =
    toDate(subscription.startedAt) ||
    toDate(subscription.currentPeriodStart) ||
    toDate(subscription.createdAt);
  const trialStart = toDate(subscription.trialStart);
  const trialEnd = toDate(subscription.trialEnd);
  const canceledAt = toDate(subscription.canceledAt);
  const endedAt = toDate(subscription.endedAt);
  const currentPeriodStart = toDate(subscription.currentPeriodStart);
  const currentPeriodEnd = toDate(subscription.currentPeriodEnd);
  const updatedAt = toDate(subscription.updatedAt);
  const pastDueAnchor =
    currentPeriodStart ||
    updatedAt ||
    currentPeriodEnd ||
    new Date();

  const statusAnchor =
    endedAt ||
    canceledAt ||
    currentPeriodEnd ||
    currentPeriodStart ||
    updatedAt ||
    new Date();

  if (trialStart) {
    events.push({ status: "trialing", effectiveAt: trialStart });
  } else if (subscription.status === "trialing" && startedAt) {
    events.push({ status: "trialing", effectiveAt: startedAt });
  }

  if (trialEnd && subscription.status !== "trialing") {
    events.push({ status: "active", effectiveAt: trialEnd });
  }

  if (!trialStart && startedAt) {
    const initialStatus =
      subscription.status === "incomplete" ||
      subscription.status === "incomplete_expired"
        ? "incomplete"
        : "active";
    events.push({ status: initialStatus, effectiveAt: startedAt });
  }

  if (subscription.status === "past_due") {
    events.push({ status: "past_due", effectiveAt: pastDueAnchor });
  } else if (subscription.status === "unpaid") {
    events.push({ status: "unpaid", effectiveAt: statusAnchor });
  } else if (subscription.status === "incomplete_expired") {
    events.push({ status: "incomplete_expired", effectiveAt: statusAnchor });
  } else if (subscription.status === "canceled") {
    events.push({ status: "canceled", effectiveAt: endedAt || canceledAt || statusAnchor });
  } else if (
    subscription.status === "active" &&
    statusAnchor &&
    (!startedAt || statusAnchor.getTime() !== startedAt.getTime())
  ) {
    events.push({ status: "active", effectiveAt: statusAnchor });
  } else if (
    subscription.status === "trialing" &&
    statusAnchor &&
    (!trialStart || statusAnchor.getTime() !== trialStart.getTime())
  ) {
    events.push({ status: "trialing", effectiveAt: statusAnchor });
  }

  events.sort((a, b) => a.effectiveAt.getTime() - b.effectiveAt.getTime());

  const deduped = [];
  for (const event of events) {
    const last = deduped[deduped.length - 1];
    if (
      last &&
      last.status === event.status &&
      last.effectiveAt.getTime() === event.effectiveAt.getTime()
    ) {
      continue;
    }
    deduped.push(event);
  }

  return deduped;
}

async function seedSubscriptionStatusHistory(subscription, options = {}) {
  const dbClient = options.dbClient || prisma;
  const source = options.source || "backfill";
  const sourceId = options.sourceId || null;

  if (!subscription?.id || !subscription?.integrationId) {
    return 0;
  }

  const events = buildBackfillSeedEvents(subscription);
  if (events.length === 0) return 0;

  let created = 0;
  for (const event of events) {
    const row = await recordSubscriptionStatusTransition({
      subscriptionId: subscription.id,
      integrationId: subscription.integrationId,
      status: event.status,
      effectiveAt: event.effectiveAt,
      source,
      sourceId,
      dbClient,
    });

    if (row) created++;
  }

  return created;
}

function buildStatusStateMap(rows = []) {
  return new Map(
    rows.map((row) => [
      row.subscriptionId,
      {
        status: row.status,
        pauseCollectionBehavior: row.pauseCollectionBehavior || null,
        pauseCollectionResumesAt: row.pauseCollectionResumesAt || null,
        effectiveAt: row.effectiveAt || null,
      },
    ])
  );
}

async function getLatestStatusesAsOf(integrationId, asOf, dbClient = prisma) {
  const cutoff = toDate(asOf) || new Date();
  const integrationIds = Array.isArray(integrationId)
    ? integrationId.filter(Boolean)
    : [integrationId].filter(Boolean);

  if (!integrationIds.length) {
    return [];
  }

  return dbClient.subscriptionStatusHistory.findMany({
    where: {
      integrationId: { in: integrationIds },
      effectiveAt: { lte: cutoff },
    },
    orderBy: [
      { subscriptionId: "asc" },
      { effectiveAt: "desc" },
      { createdAt: "desc" },
    ],
    distinct: ["subscriptionId"],
    select: {
      subscriptionId: true,
      status: true,
      pauseCollectionBehavior: true,
      pauseCollectionResumesAt: true,
      effectiveAt: true,
    },
  });
}

module.exports = {
  buildStatusHistoryDedupeKey,
  buildStatusStateMap,
  recordSubscriptionStatusTransition,
  seedSubscriptionStatusHistory,
  getLatestStatusesAsOf,
};
