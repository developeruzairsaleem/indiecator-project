/**
 * Daily Sync Service
 *
 * Handles ongoing data capture for live/real-time data.
 *
 * WHY THIS EXISTS:
 * While webhooks handle real-time updates, we need daily sync for:
 * 1. Catching any missed webhooks
 * 2. Ensuring data consistency
 * 3. Calculating daily snapshots at a consistent time
 * 4. Handling any data that doesn't have webhooks
 *
 * HOW TO RUN:
 * - Call runDailySync() from a cron job (e.g., every day at 00:05 UTC)
 * - Or call it manually for testing
 *
 * FLOW:
 * 1. Get all active integrations
 * 2. For each integration:
 *    a. Sync recent charges (last 24-48 hours)
 *    b. Sync subscription status changes
 *    c. Calculate yesterday's final metrics
 *    d. Calculate today's current metrics
 */

const stripe = require("../lib/stripe");
const prisma = require("../lib/prisma");
const metrics = require("./metrics");
const { calculateMrr, isActiveMrrStatus } = require("./backfill");
const { createMrrMovement } = require("./mrrMovement");

/**
 * Run daily sync for all active integrations
 * This should be called by a cron job daily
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
 * Sync a single integration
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
    const { accessToken } = integration;
    let stats = { charges: 0, subscriptions: 0 };

    // 1. Sync recent charges (last 48 hours to catch any missed)
    // Using 48 hours gives us overlap for timezone edge cases
    const twoDaysAgo = Math.floor(Date.now() / 1000) - 48 * 60 * 60;
    stats.charges = await syncRecentCharges(
      integration.id,
      accessToken,
      twoDaysAgo
    );

    // 2. Sync subscription statuses (in case webhooks were missed)
    stats.subscriptions = await syncSubscriptionStatuses(
      integration.id,
      accessToken
    );

    // 3. Calculate yesterday's final metrics (complete day)
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    yesterday.setUTCHours(0, 0, 0, 0);
    await metrics.calculateDailySnapshot(integration.id, yesterday);

    // 4. Calculate today's current metrics
    await metrics.calculateTodayMetrics(integration.id);

    // Update integration
    await prisma.integration.update({
      where: { id: integration.id },
      data: {
        lastSyncAt: new Date(),
        lastSyncStatus: "success",
      },
    });

    // Update sync job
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
      `[DailySync] Integration ${integration.id} synced. ${stats.charges} charges, ${stats.subscriptions} subscriptions`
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
    throw error;
  }
}

/**
 * Sync recent charges (catches any missed webhooks)
 */
async function syncRecentCharges(integrationId, accessToken, createdAfter) {
  let hasMore = true;
  let startingAfter = undefined;
  let totalSynced = 0;

  while (hasMore) {
    // Expand balance_transaction for fees and invoice for subscription/period data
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
      // Find customer
      let customerId = null;
      if (charge.customer) {
        const customer = await prisma.customer.findUnique({
          where: {
            platformId_integrationId: {
              platformId: charge.customer,
              integrationId,
            },
          },
        });
        if (customer) customerId = customer.id;
      }

      const fee = charge.balance_transaction?.fee || 0;
      const netAmount = charge.balance_transaction?.net || charge.amount - fee;

      // Extract subscription ID and billing period from invoice
      const invoice =
        typeof charge.invoice === "object" ? charge.invoice : null;
      const subscriptionPlatformId = invoice?.subscription || null;
      const periodStart = invoice?.period_start
        ? new Date(invoice.period_start * 1000)
        : null;
      const periodEnd = invoice?.period_end
        ? new Date(invoice.period_end * 1000)
        : null;

      // Find priceId via subscription for plan-based analytics
      let priceId = null;
      if (subscriptionPlatformId) {
        const subscription = await prisma.subscription.findUnique({
          where: {
            platformId_integrationId: {
              platformId: subscriptionPlatformId,
              integrationId,
            },
          },
          select: { priceId: true },
        });
        priceId = subscription?.priceId || null;
      }

      // Upsert charge (won't duplicate if webhook already created it)
      await prisma.charge.upsert({
        where: {
          platformId_integrationId: {
            platformId: charge.id,
            integrationId,
          },
        },
        update: {
          status: charge.status,
          grossAmount: charge.amount,
          fee,
          netAmount,
          refundedAmount: charge.amount_refunded || 0,
          // Also update subscription/period/price in case they were missing
          subscriptionPlatformId,
          periodStart,
          periodEnd,
          priceId,
        },
        create: {
          platformId: charge.id,
          integrationId,
          customerId,
          priceId,
          status: charge.status,
          grossAmount: charge.amount,
          fee,
          netAmount,
          currency: charge.currency,
          chargeDate: new Date(charge.created * 1000),
          refundedAmount: charge.amount_refunded || 0,
          isRefund: false,
          subscriptionPlatformId,
          periodStart,
          periodEnd,
          description: charge.description,
        },
      });
      totalSynced++;

      // Handle refunds
      if (charge.refunds?.data) {
        for (const refund of charge.refunds.data) {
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
            },
            create: {
              platformId: refund.id,
              integrationId,
              customerId,
              priceId, // Same price as original charge
              status: refund.status,
              grossAmount: refund.amount,
              fee: 0,
              netAmount: refund.amount,
              currency: refund.currency,
              chargeDate: new Date(refund.created * 1000),
              isRefund: true,
              description: `Refund for ${charge.id}`,
            },
          });
        }
      }
    }

    hasMore = charges.has_more;
    if (hasMore && charges.data.length > 0) {
      startingAfter = charges.data[charges.data.length - 1].id;
    }
  }

  return totalSynced;
}

/**
 * Sync subscription statuses (catches status changes from webhooks that might have failed)
 */
async function syncSubscriptionStatuses(integrationId, accessToken) {
  // Get all our subscriptions that aren't ended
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
      customerId: true,
      priceId: true,
    },
  });

  let updated = 0;

  for (const ourSub of ourSubs) {
    try {
      // Fetch current status from Stripe
      const stripeSub = await stripe.subscriptions.retrieve(ourSub.platformId, {
        apiKey: accessToken,
      });

      // Get pricing
      const item = stripeSub.items?.data?.[0];
      const amount = item?.price?.unit_amount || 0;
      const interval = item?.price?.recurring?.interval || "month";
      const intervalCount = item?.price?.recurring?.interval_count || 1;
      const quantity = item?.quantity || 1;

      const newMrr = isActiveMrrStatus(stripeSub.status)
        ? calculateMrr(amount, interval, intervalCount, quantity)
        : 0;

      const previousMrr = ourSub.mrr;
      const previousPriceId = ourSub.priceId;

      // Look up the new price in our database
      let newPriceId = null;
      if (item?.price?.id) {
        const newPrice = await prisma.price.findUnique({
          where: {
            platformId_integrationId: {
              platformId: item.price.id,
              integrationId,
            },
          },
        });
        newPriceId = newPrice?.id || null;
      }

      // Update if status or MRR changed
      if (stripeSub.status !== ourSub.status || newMrr !== previousMrr) {
        await prisma.subscription.update({
          where: { id: ourSub.id },
          data: {
            status: stripeSub.status,
            amount,
            interval,
            intervalCount,
            quantity,
            mrr: newMrr,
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

        // Create MRR movement if MRR changed
        if (newMrr !== previousMrr) {
          await createMrrMovement({
            subscriptionId: ourSub.id,
            integrationId,
            previousMrr,
            newMrr,
            customerId: ourSub.customerId,
            previousPriceId,
            newPriceId,
            churnReason: newMrr === 0 ? "voluntary" : null,
            date: new Date(),
          });
        }

        updated++;
      }
    } catch (error) {
      // Subscription might have been deleted in Stripe
      if (error.code === "resource_missing") {
        const previousMrr = ourSub.mrr;

        await prisma.subscription.update({
          where: { id: ourSub.id },
          data: {
            status: "canceled",
            mrr: 0,
            endedAt: new Date(),
          },
        });

        // Record churn movement
        // For CHURN: previousPriceId = the plan they churned from, newPriceId = null
        if (previousMrr > 0) {
          await createMrrMovement({
            subscriptionId: ourSub.id,
            integrationId,
            previousMrr,
            newMrr: 0,
            customerId: ourSub.customerId,
            previousPriceId: ourSub.priceId,
            newPriceId: null,
            churnReason: "voluntary",
            date: new Date(),
          });
        }

        updated++;
      } else {
        console.error(
          `[DailySync] Failed to sync subscription ${ourSub.platformId}:`,
          error.message
        );
      }
    }
  }

  return updated;
}

/**
 * Manually trigger sync for a specific integration
 * Useful for testing or forcing a refresh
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
