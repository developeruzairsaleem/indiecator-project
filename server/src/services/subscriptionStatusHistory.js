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
  effectiveAt,
  source,
  sourceId,
}) {
  if (sourceId) {
    return `status:${source}:${subscriptionId}:${sourceId}:${status}:${toSecondIso(
      effectiveAt
    )}`;
  }

  return `status:${source}:${subscriptionId}:${status}:${toSecondIso(effectiveAt)}`;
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
    latest.effectiveAt.getTime() === resolvedEffectiveAt.getTime()
  ) {
    return latest;
  }

  const finalDedupeKey =
    dedupeKey ||
    buildStatusHistoryDedupeKey({
      subscriptionId,
      status,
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

  if (trialStart) {
    events.push({ status: "trialing", effectiveAt: trialStart });
  } else if (subscription.status === "trialing" && startedAt) {
    events.push({ status: "trialing", effectiveAt: startedAt });
  }

  if (trialEnd && subscription.status !== "trialing") {
    const nextStatus = subscription.status === "past_due" ? "past_due" : "active";
    events.push({ status: nextStatus, effectiveAt: trialEnd });
  }

  if (
    ["active", "past_due", "canceled", "unpaid", "incomplete", "incomplete_expired"].includes(subscription.status) &&
    startedAt
  ) {
    events.push({ status: subscription.status, effectiveAt: startedAt });
  }

  if (endedAt) {
    events.push({ status: "canceled", effectiveAt: endedAt });
  } else if (canceledAt) {
    events.push({ status: "canceled", effectiveAt: canceledAt });
  }

  if (["active", "past_due", "trialing"].includes(subscription.status)) {
    const anchor =
      toDate(subscription.currentPeriodEnd) ||
      toDate(subscription.updatedAt) ||
      new Date();
    events.push({ status: subscription.status, effectiveAt: anchor });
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

async function getLatestStatusesAsOf(integrationId, asOf, dbClient = prisma) {
  const cutoff = toDate(asOf) || new Date();

  return dbClient.$queryRaw`
    SELECT DISTINCT ON (h."subscriptionId")
      h."subscriptionId",
      h.status,
      h."effectiveAt"
    FROM "SubscriptionStatusHistory" h
    WHERE h."integrationId" = ${integrationId}
      AND h."effectiveAt" <= ${cutoff}
    ORDER BY h."subscriptionId", h."effectiveAt" DESC, h."createdAt" DESC
  `;
}

module.exports = {
  buildStatusHistoryDedupeKey,
  recordSubscriptionStatusTransition,
  seedSubscriptionStatusHistory,
  getLatestStatusesAsOf,
};
