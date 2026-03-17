/**
 * Daily Sync Service
 *
 * Reliable recovery path for missed webhooks using cursor + overlap windows.
 */

const stripe = require("../lib/stripe");
const prisma = require("../lib/prisma");
const metrics = require("./metrics");
const { calculateMrr, isActiveMrrStatus } = require("./backfill");
const {
  processAndSyncInvoice,
  resolveSubscriptionPlatformId,
} = require("./invoiceMovements");
const { getInvoiceEffectiveDate } = require("./invoiceLedger");
const { ensureSubscription, isRecurringMrrItem } = require("./stripeEntityResolver");
const {
  recordSubscriptionStatusTransition,
} = require("./subscriptionStatusHistory");
const { rebuildMrrLedger, TERMINAL_MRR_ZERO_STATUSES } = require("./mrrLedger");
const { extractStripeChargeAmounts } = require("./stripeChargeAmounts");

const DEFAULT_OVERLAP_HOURS = Number(process.env.SYNC_OVERLAP_HOURS || 72);

function minDate(current, candidate) {
  if (!candidate) return current;
  if (!current) return candidate;
  return candidate < current ? candidate : current;
}

function startOfUtcDay(date) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/**
 * Run daily sync for all active integrations.
 */
async function runDailySync() {
  console.log("[DailySync] Starting daily sync...");
  const startTime = Date.now();

  const integrations = await prisma.integration.findMany({
    where: {
      isActive: true,
      provider: "stripe",
    },
  });

  console.log(`[DailySync] Found ${integrations.length} active integrations`);

  const results = {
    success: 0,
    failed: 0,
    errors: [],
  };

  for (const integration of integrations) {
    try {
      await syncIntegration(integration);
      results.success++;
    } catch (error) {
      console.error(
        `[DailySync] Failed for integration ${integration.id}:`,
        error
      );
      results.failed++;
      results.errors.push({
        integrationId: integration.id,
        error: error.message,
      });
    }
  }

  const duration = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(
    `[DailySync] Completed in ${duration}s. Success: ${results.success}, Failed: ${results.failed}`
  );

  return results;
}

/**
 * Sync one integration using durable cursors + overlap.
 */
async function syncIntegration(integration) {
  console.log(
    `[DailySync] Syncing integration ${integration.id} (${integration.platformId})`
  );

  const syncJob = await prisma.syncJob.create({
    data: {
      type: "daily",
      status: "running",
      integrationId: integration.id,
    },
  });

  try {
    const overlapMs = DEFAULT_OVERLAP_HOURS * 60 * 60 * 1000;
    const now = new Date();

    const cursor = await prisma.syncCursor.upsert({
      where: { integrationId: integration.id },
      update: {},
      create: { integrationId: integration.id },
    });

    // Legacy column name, but the cursor now tracks the latest invoice.paid
    // event timestamp seen by daily sync.
    const invoiceWindowStart = new Date(
      (cursor.lastInvoiceCreatedAt || now).getTime() - overlapMs
    );
    const chargeWindowStart = new Date(
      (cursor.lastChargeCreatedAt || now).getTime() - overlapMs
    );

    const stats = {
      charges: 0,
      invoices: 0,
      subscriptions: 0,
      recoveredSubscriptions: 0,
      churns: 0,
    };

    let earliestImpactedAt = null;

    // 1) Invoices first: canonical committed movement source
    const invoiceResult = await syncRecentInvoices(
      integration.id,
      integration.accessToken,
      invoiceWindowStart
    );
    stats.invoices = invoiceResult.processed;
    stats.recoveredSubscriptions = invoiceResult.recoveredSubscriptions;
    earliestImpactedAt = minDate(
      earliestImpactedAt,
      invoiceResult.earliestImpactedAt
    );

    // 2) Charges for actual revenue
    const chargeResult = await syncRecentCharges(
      integration.id,
      integration.accessToken,
      chargeWindowStart
    );
    stats.charges = chargeResult.processed;
    earliestImpactedAt = minDate(
      earliestImpactedAt,
      chargeResult.earliestImpactedAt
    );

    // 3) Refresh subscription state only.
    const subscriptionResult = await syncSubscriptionData(
      integration.id,
      integration.accessToken
    );
    stats.subscriptions = subscriptionResult.updated;

    // 4) Rebuild canonical movements from the earliest impacted event.
    const ledgerStartDate = minDate(
      invoiceResult.earliestImpactedAt,
      subscriptionResult.earliestTerminalStatusAt
    );
    if (ledgerStartDate) {
      const ledgerResult = await rebuildMrrLedger(integration.id, {
        startDate: ledgerStartDate,
      });
      stats.churns = ledgerResult.churnCount;
      earliestImpactedAt = minDate(
        earliestImpactedAt,
        ledgerResult.earliestImpactedDate || ledgerStartDate
      );
    }

    // 5) Rebuild affected snapshots (or just today if no changes)
    if (earliestImpactedAt) {
      await metrics.recalculateHistory(integration.id, {
        startDate: startOfUtcDay(earliestImpactedAt),
      });
    } else {
      await metrics.calculateTodayMetrics(integration.id);
    }

    // 6) Advance cursor only after full successful integration run.
    // lastInvoiceCreatedAt now stores the latest invoice.paid event time.
    await prisma.syncCursor.update({
      where: { integrationId: integration.id },
      data: {
        lastInvoiceCreatedAt:
          invoiceResult.maxCreatedAt || cursor.lastInvoiceCreatedAt || null,
        lastChargeCreatedAt:
          chargeResult.maxCreatedAt || cursor.lastChargeCreatedAt || null,
        lastRunAt: now,
      },
    });

    await prisma.integration.update({
      where: { id: integration.id },
      data: {
        lastSyncAt: now,
        lastSyncStatus: "success",
      },
    });

    await prisma.syncJob.update({
      where: { id: syncJob.id },
      data: {
        status: "completed",
        endedAt: new Date(),
        chargesProcessed: stats.charges,
        subscriptionsProcessed: stats.subscriptions,
      },
    });

    console.log(
      `[DailySync] Integration ${integration.id} synced. ` +
        `${stats.charges} charges, ${stats.invoices} invoices, ` +
        `${stats.subscriptions} subs, ${stats.recoveredSubscriptions} recovered subs, ` +
        `${stats.churns} churns`
    );
  } catch (error) {
    await prisma.syncJob.update({
      where: { id: syncJob.id },
      data: {
        status: "failed",
        endedAt: new Date(),
        error: error.message,
      },
    });

    await prisma.integration.update({
      where: { id: integration.id },
      data: {
        lastSyncStatus: "failed",
      },
    });

    throw error;
  }
}

/**
 * Sync charges in an overlap window.
 */
async function syncRecentCharges(integrationId, accessToken, windowStart) {
  let hasMore = true;
  let startingAfter = undefined;
  let processed = 0;
  let maxCreatedAt = null;
  let earliestImpactedAt = null;

  const createdAfter = Math.floor(windowStart.getTime() / 1000);

  while (hasMore) {
    const charges = await stripe.charges.list(
      {
        limit: 100,
        created: { gte: createdAfter },
        starting_after: startingAfter,
        expand: ["data.balance_transaction", "data.invoice"],
      },
      { apiKey: accessToken }
    );

    for (const charge of charges.data) {
      let customerId = null;
      if (charge.customer) {
        const customer = await prisma.customer.findUnique({
          where: {
            platformId_integrationId: {
              platformId: charge.customer,
              integrationId,
            },
          },
          select: { id: true },
        });
        customerId = customer?.id || null;
      }

      const chargeAmounts = extractStripeChargeAmounts(charge);

      const invoice = typeof charge.invoice === "object" ? charge.invoice : null;
      const tax = invoice?.tax || 0;
      const subscriptionPlatformId = invoice?.subscription || null;
      const periodStart = invoice?.period_start
        ? new Date(invoice.period_start * 1000)
        : null;
      const periodEnd = invoice?.period_end
        ? new Date(invoice.period_end * 1000)
        : null;

      let priceId = null;
      if (invoice?.id) {
        const syncedInvoice = await prisma.invoice.findUnique({
          where: {
            platformId_integrationId: {
              platformId: invoice.id,
              integrationId,
            },
          },
          select: { priceId: true },
        });
        priceId = syncedInvoice?.priceId || null;
      }

      const chargeDate = new Date(charge.created * 1000);
      await prisma.charge.upsert({
        where: {
          platformId_integrationId: {
            platformId: charge.id,
            integrationId,
          },
        },
        update: {
          status: charge.status,
          grossAmount: chargeAmounts.grossAmount,
          fee: chargeAmounts.fee,
          netAmount: chargeAmounts.netAmount,
          tax,
          refundedAmount: charge.amount_refunded || 0,
          description: charge.description,
          subscriptionPlatformId,
          periodStart,
          periodEnd,
          priceId,
          currency: chargeAmounts.presentmentCurrency,
          settlementCurrency: chargeAmounts.settlementCurrency,
          settlementGrossAmount: chargeAmounts.settlementGrossAmount,
          settlementFee: chargeAmounts.settlementFee,
          settlementNetAmount: chargeAmounts.settlementNetAmount,
          settlementExchangeRate: chargeAmounts.settlementExchangeRate,
        },
        create: {
          platformId: charge.id,
          integrationId,
          customerId,
          priceId,
          status: charge.status,
          grossAmount: chargeAmounts.grossAmount,
          fee: chargeAmounts.fee,
          netAmount: chargeAmounts.netAmount,
          tax,
          currency: chargeAmounts.presentmentCurrency,
          settlementCurrency: chargeAmounts.settlementCurrency,
          settlementGrossAmount: chargeAmounts.settlementGrossAmount,
          settlementFee: chargeAmounts.settlementFee,
          settlementNetAmount: chargeAmounts.settlementNetAmount,
          settlementExchangeRate: chargeAmounts.settlementExchangeRate,
          chargeDate,
          refundedAmount: charge.amount_refunded || 0,
          isRefund: false,
          subscriptionPlatformId,
          periodStart,
          periodEnd,
          description: charge.description,
        },
      });

      processed++;
      earliestImpactedAt = minDate(earliestImpactedAt, chargeDate);
      maxCreatedAt = !maxCreatedAt || chargeDate > maxCreatedAt ? chargeDate : maxCreatedAt;

      if (charge.refunds?.data) {
        for (const refund of charge.refunds.data) {
          const refundDate = new Date(refund.created * 1000);
          await prisma.charge.upsert({
            where: {
              platformId_integrationId: {
                platformId: refund.id,
                integrationId,
              },
            },
            update: {
              status: refund.status,
              grossAmount: refund.amount,
              netAmount: refund.amount,
              priceId,
            },
            create: {
              platformId: refund.id,
              integrationId,
              customerId,
              priceId,
              status: refund.status,
              grossAmount: refund.amount,
              fee: 0,
              netAmount: refund.amount,
              currency: refund.currency,
              chargeDate: refundDate,
              isRefund: true,
              description: `Refund for ${charge.id}`,
            },
          });

          processed++;
          earliestImpactedAt = minDate(earliestImpactedAt, refundDate);
        }
      }
    }

    hasMore = charges.has_more;
    if (hasMore && charges.data.length > 0) {
      startingAfter = charges.data[charges.data.length - 1].id;
    } else if (hasMore) {
      console.warn(
        "[DailySync] Charges pagination returned has_more with empty page, stopping to avoid loop"
      );
      break;
    }
  }

  return {
    processed,
    maxCreatedAt,
    earliestImpactedAt,
  };
}

/**
 * Sync recent invoices using invoice events plus recently-created open/draft invoices.
 *
 * We still rely on invoice events so late-paid invoices are not missed when
 * their invoice.created timestamp falls outside the overlap window, but we also
 * pull open/draft invoices directly so past_due, paused collection, and
 * awaiting-payment activity remains visible even when no successful payment
 * exists yet.
 */
async function syncRecentInvoices(integrationId, accessToken, windowStart) {
  let hasMore = true;
  let startingAfter = undefined;
  let processed = 0;
  let maxCreatedAt = null;
  let earliestImpactedAt = null;
  const invoicesById = new Map();
  const referencedSubscriptionIds = new Set();

  const createdAfter = Math.floor(windowStart.getTime() / 1000);

  while (hasMore) {
    const events = await stripe.events.list(
      {
        limit: 100,
        created: { gte: createdAfter },
        types: ["invoice.paid", "invoice.payment_failed"],
        starting_after: startingAfter,
      },
      { apiKey: accessToken }
    );

    for (const event of events.data) {
      const invoice = event.data?.object;
      if (!invoice?.id) continue;

      const invoiceCreatedAt = event.created
        ? new Date(event.created * 1000)
        : null;
      maxCreatedAt =
        invoiceCreatedAt && (!maxCreatedAt || invoiceCreatedAt > maxCreatedAt)
          ? invoiceCreatedAt
          : maxCreatedAt;

      const fullInvoice = await stripe.invoices.retrieve(invoice.id, {
        expand: ["lines.data.price", "subscription"],
        apiKey: accessToken,
      });

      invoicesById.set(fullInvoice.id, fullInvoice);

      const subscriptionPlatformId = resolveSubscriptionPlatformId(fullInvoice);
      if (subscriptionPlatformId) {
        referencedSubscriptionIds.add(subscriptionPlatformId);
      }
    }

    hasMore = events.has_more;
    if (hasMore && events.data.length > 0) {
      startingAfter = events.data[events.data.length - 1].id;
    } else if (hasMore) {
      console.warn(
        "[DailySync] invoice events pagination returned has_more with empty page, stopping to avoid loop"
      );
      break;
    }
  }

  async function collectInvoicesByStatus(status, label) {
    let hasMoreInvoices = true;
    let localStartingAfter = undefined;

    while (hasMoreInvoices) {
      const batch = await stripe.invoices.list(
        {
          limit: 100,
          status,
          created: { gte: createdAfter },
          starting_after: localStartingAfter,
          expand: ["data.lines.data.price", "data.subscription"],
        },
        { apiKey: accessToken }
      );

      for (const invoice of batch.data) {
        invoicesById.set(invoice.id, invoice);

        const invoiceCreatedAt = invoice.created
          ? new Date(invoice.created * 1000)
          : null;
        maxCreatedAt =
          invoiceCreatedAt && (!maxCreatedAt || invoiceCreatedAt > maxCreatedAt)
            ? invoiceCreatedAt
            : maxCreatedAt;

        const subscriptionPlatformId = resolveSubscriptionPlatformId(invoice);
        if (subscriptionPlatformId) {
          referencedSubscriptionIds.add(subscriptionPlatformId);
        }
      }

      hasMoreInvoices = batch.has_more;
      if (hasMoreInvoices && batch.data.length > 0) {
        localStartingAfter = batch.data[batch.data.length - 1].id;
      } else if (hasMoreInvoices) {
        console.warn(
          `[DailySync] ${label} invoices pagination returned has_more with empty page, stopping to avoid loop`
        );
        break;
      }
    }
  }

  await collectInvoicesByStatus("open", "open");
  await collectInvoicesByStatus("draft", "draft");

  const invoicesToProcess = Array.from(invoicesById.values()).sort((a, b) => {
    const effectiveDiff =
      getInvoiceEffectiveDate(a).getTime() - getInvoiceEffectiveDate(b).getTime();
    if (effectiveDiff !== 0) return effectiveDiff;

    const aPaidAt = Number(a.status_transitions?.paid_at || 0);
    const bPaidAt = Number(b.status_transitions?.paid_at || 0);
    if (aPaidAt !== bPaidAt) return aPaidAt - bPaidAt;

    const aCreated = Number(a.created || 0);
    const bCreated = Number(b.created || 0);
    if (aCreated !== bCreated) return aCreated - bCreated;

    return String(a.id || "").localeCompare(String(b.id || ""));
  });

  for (const invoice of invoicesToProcess) {
    const dbInvoice = await processAndSyncInvoice(invoice, integrationId, {
      accessToken,
      stripeSubscriptionHint:
        typeof invoice.subscription === "object" ? invoice.subscription : null,
      forceSubscriptionRefresh: invoice.status !== "paid",
      statusSource: "daily_sync",
      sourcePlatformId: invoice.id,
    });
    if (!dbInvoice) continue;

    processed++;
    earliestImpactedAt = minDate(
      earliestImpactedAt,
      getInvoiceEffectiveDate(dbInvoice)
    );
  }

  let recoveredSubscriptions = 0;
  if (referencedSubscriptionIds.size > 0) {
    const referenced = Array.from(referencedSubscriptionIds);
    const existing = await prisma.subscription.findMany({
      where: {
        integrationId,
        platformId: { in: referenced },
      },
      select: { platformId: true },
    });
    const existingSet = new Set(existing.map((sub) => sub.platformId));
    const missing = referenced.filter((subId) => !existingSet.has(subId));

    for (const subscriptionPlatformId of missing) {
      const ensured = await ensureSubscription(
        integrationId,
        subscriptionPlatformId,
        accessToken,
        null,
        {
          dbClient: prisma,
          statusSource: "daily_sync",
          sourcePlatformId: subscriptionPlatformId,
        }
      );
      if (ensured.subscription && ensured.created) {
        recoveredSubscriptions++;
      }
    }
  }

  return {
    processed,
    maxCreatedAt,
    earliestImpactedAt,
    recoveredSubscriptions,
  };
}

/**
 * Sync subscription state from Stripe (no movement creation).
 */
async function syncSubscriptionData(integrationId, accessToken) {
  const ourSubs = await prisma.subscription.findMany({
    where: {
      integrationId,
      status: { not: "canceled" },
    },
    select: {
      id: true,
      platformId: true,
      status: true,
      mrr: true,
      priceId: true,
    },
  });

  let updated = 0;
  let earliestTerminalStatusAt = null;

  for (const ourSub of ourSubs) {
    try {
      const stripeSub = await stripe.subscriptions.retrieve(ourSub.platformId, {
        apiKey: accessToken,
      });

      const recurringItems = (stripeSub.items?.data || []).filter(isRecurringMrrItem);

      if (recurringItems.length === 0) {
        continue;
      }

      let totalMrr = 0;
      let primaryItem = recurringItems[0];
      let primaryItemMrr = 0;

      for (const item of recurringItems) {
        const amount = item.price?.unit_amount || 0;
        const interval = item.price?.recurring?.interval || "month";
        const intervalCount = item.price?.recurring?.interval_count || 1;
        const quantity = item.quantity || 1;
        const itemMrr = calculateMrr(amount, interval, intervalCount, quantity);

        totalMrr += itemMrr;
        if (itemMrr > primaryItemMrr) {
          primaryItem = item;
          primaryItemMrr = itemMrr;
        }
      }

      const amount = primaryItem.price?.unit_amount || 0;
      const interval = primaryItem.price?.recurring?.interval || "month";
      const intervalCount = primaryItem.price?.recurring?.interval_count || 1;
      const quantity = primaryItem.quantity || 1;

      const newMrr = isActiveMrrStatus(stripeSub.status) ? totalMrr : 0;

      let newPriceId = null;
      if (primaryItem?.price?.id) {
        const newPrice = await prisma.price.findUnique({
          where: {
            platformId_integrationId: {
              platformId: primaryItem.price.id,
              integrationId,
            },
          },
          select: { id: true },
        });
        newPriceId = newPrice?.id || null;
      }

      if (
        stripeSub.status !== ourSub.status ||
        newMrr !== ourSub.mrr ||
        newPriceId !== ourSub.priceId
      ) {
        const statusChanged = stripeSub.status !== ourSub.status;
        await prisma.subscription.update({
          where: { id: ourSub.id },
          data: {
            status: stripeSub.status,
            amount,
            interval,
            intervalCount,
            quantity,
            mrr: newMrr,
            priceId: newPriceId,
            currentPeriodStart: stripeSub.current_period_start
              ? new Date(stripeSub.current_period_start * 1000)
              : null,
            currentPeriodEnd: stripeSub.current_period_end
              ? new Date(stripeSub.current_period_end * 1000)
              : null,
            canceledAt: stripeSub.canceled_at
              ? new Date(stripeSub.canceled_at * 1000)
              : null,
            endedAt: stripeSub.ended_at
              ? new Date(stripeSub.ended_at * 1000)
              : null,
          },
        });

        if (statusChanged) {
          const effectiveAt =
            (stripeSub.ended_at && new Date(stripeSub.ended_at * 1000)) ||
            (stripeSub.canceled_at && new Date(stripeSub.canceled_at * 1000)) ||
            (stripeSub.current_period_start &&
              new Date(stripeSub.current_period_start * 1000)) ||
            new Date();

          await recordSubscriptionStatusTransition({
            subscriptionId: ourSub.id,
            integrationId,
            status: stripeSub.status,
            effectiveAt,
            source: "daily_sync",
            sourceId: `${ourSub.platformId}:${Math.floor(effectiveAt.getTime() / 1000)}`,
            dbClient: prisma,
          });

          if (TERMINAL_MRR_ZERO_STATUSES.has(stripeSub.status)) {
            earliestTerminalStatusAt = minDate(
              earliestTerminalStatusAt,
              effectiveAt
            );
          }
        }

        updated++;
      }
    } catch (error) {
      if (error.code === "resource_missing") {
        const effectiveAt = new Date();
        await prisma.subscription.update({
          where: { id: ourSub.id },
          data: {
            status: "canceled",
            mrr: 0,
            endedAt: effectiveAt,
          },
        });
        await recordSubscriptionStatusTransition({
          subscriptionId: ourSub.id,
          integrationId,
          status: "canceled",
          effectiveAt,
          source: "daily_sync",
          sourceId: `${ourSub.platformId}:${Math.floor(
            effectiveAt.getTime() / 1000
          )}`,
          dbClient: prisma,
        });
        earliestTerminalStatusAt = minDate(
          earliestTerminalStatusAt,
          effectiveAt
        );
        updated++;
      } else {
        console.error(
          `[DailySync] Failed to sync subscription ${ourSub.platformId}:`,
          error.message
        );
      }
    }
  }

  return {
    updated,
    earliestTerminalStatusAt,
  };
}

/**
 * Find ended subscriptions missing CHURN and create lifecycle fallback churn.
 */
async function detectChurnedSubscriptions(integrationId) {
  const subsWithoutChurn = await prisma.$queryRaw`
    SELECT s.id, s."platformId", s.status, s.mrr, s."customerId", s."priceId",
           s."startedAt", s."createdAt", s."endedAt", s."canceledAt",
           s.amount, s.interval, s."intervalCount", s.quantity
    FROM "Subscription" s
    LEFT JOIN "MrrMovement" m ON m."subscriptionId" = s.id AND m.type = 'CHURN'
    WHERE s."integrationId" = ${integrationId}
      AND (s.status = 'canceled' OR s."endedAt" IS NOT NULL)
      AND m.id IS NULL
  `;

  let count = 0;
  let earliestImpactedAt = null;

  for (const sub of subsWithoutChurn) {
    const churnMovement = await detectAndCreateChurnMovement(
      sub,
      integrationId,
      "voluntary",
      null,
      {
        source: "event_churn",
        sourcePlatformId: sub.platformId,
      }
    );

    if (churnMovement) {
      count++;
      earliestImpactedAt = minDate(earliestImpactedAt, churnMovement.date);
    }
  }

  return { count, earliestImpactedAt };
}

/**
 * Manually trigger sync for a specific integration.
 */
async function syncSingleIntegration(integrationId) {
  const integration = await prisma.integration.findUnique({
    where: { id: integrationId },
  });

  if (!integration) {
    throw new Error("Integration not found");
  }

  if (!integration.isActive) {
    throw new Error("Integration is not active");
  }

  return syncIntegration(integration);
}

module.exports = {
  runDailySync,
  syncSingleIntegration,
};
