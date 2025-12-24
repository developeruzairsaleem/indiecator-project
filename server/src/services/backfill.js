/**
 * Backfill Service
 *
 * Responsible for initial data sync when a user connects their Stripe account.
 * Pulls historical data: products, prices, customers, subscriptions, charges.
 *
 * Data Flow:
 * 1. Sync Products (needed for plan analytics)
 * 2. Sync Prices (links products to subscriptions)
 * 3. Sync Customers (needed for foreign keys)
 * 4. Sync Subscriptions (source of MRR, linked to prices)
 * 5. Sync Charges (source of Revenue, linked to prices)
 * 6. Calculate Historical Snapshots
 *
 * Note: We do NOT sync invoices separately. Invoices are billing documents.
 * Charges are the actual money movement we care about.
 */

const stripe = require("../lib/stripe");
const prisma = require("../lib/prisma");
const metrics = require("./metrics");
const { createMrrMovement } = require("./mrrMovement");

/**
 * Calculate MRR from subscription pricing
 * Normalizes any interval to monthly amount
 *
 * @param {number} amount - Price in cents
 * @param {string} interval - month, year, week, day
 * @param {number} intervalCount - Every X intervals
 * @param {number} quantity - Number of seats/units
 * @returns {number} Monthly Recurring Revenue in cents
 */
function calculateMrr(amount, interval, intervalCount = 1, quantity = 1) {
  const totalAmount = amount * quantity;
  const intervalsPerMonth = {
    day: 30.44 / intervalCount,
    week: 4.35 / intervalCount,
    month: 1 / intervalCount,
    year: 1 / (12 * intervalCount),
  };

  const multiplier = intervalsPerMonth[interval] || 1;
  return Math.round(totalAmount * multiplier);
}

/**
 * Check if subscription status counts toward MRR
 */
function isActiveMrrStatus(status) {
  return ["active", "trialing"].includes(status);
}

/**
 * Start the backfill process for an integration
 */
async function startBackfill(integrationId) {
  console.log(`[Backfill] Starting for integration ${integrationId}`);

  // Create sync job record
  const syncJob = await prisma.syncJob.create({
    data: {
      type: "backfill",
      status: "running",
      integrationId,
    },
  });

  try {
    const integration = await prisma.integration.findUnique({
      where: { id: integrationId },
    });

    if (!integration) {
      throw new Error("Integration not found");
    }

    // Update integration status
    await prisma.integration.update({
      where: { id: integrationId },
      data: { lastSyncStatus: "in_progress" },
    });

    const { accessToken } = integration;
    let stats = {
      products: 0,
      prices: 0,
      customers: 0,
      subscriptions: 0,
      subscriptionEvents: 0,
      charges: 0,
    };

    // 1. Sync Products first (needed for plan hierarchy)
    console.log("[Backfill] Step 1/7: Syncing products...");
    stats.products = await syncProducts(integrationId, accessToken);

    // 2. Sync Prices (links products to subscriptions)
    console.log("[Backfill] Step 2/7: Syncing prices...");
    stats.prices = await syncPrices(integrationId, accessToken);

    // 3. Sync Customers (needed for foreign keys)
    console.log("[Backfill] Step 3/7: Syncing customers...");
    stats.customers = await syncCustomers(integrationId, accessToken);

    // 4. Sync Subscriptions (THIS IS WHERE MRR COMES FROM)
    console.log("[Backfill] Step 4/7: Syncing subscriptions...");
    stats.subscriptions = await syncSubscriptions(integrationId, accessToken);

    // 5. Sync Subscription Events (for historical MRR movements)
    // This creates EXPANSION/CONTRACTION/CHURN movements from event history
    console.log(
      "[Backfill] Step 5/7: Syncing subscription events for MRR movements..."
    );
    stats.subscriptionEvents = await syncSubscriptionEvents(
      integrationId,
      accessToken
    );

    // 6. Sync Charges (THIS IS ACTUAL REVENUE)
    console.log("[Backfill] Step 6/7: Syncing charges...");
    stats.charges = await syncCharges(integrationId, accessToken);

    // 7. Calculate Historical Daily Snapshots
    console.log("[Backfill] Step 7/7: Calculating historical metrics...");
    await metrics.recalculateHistory(integrationId);

    // Update integration and sync job
    await prisma.integration.update({
      where: { id: integrationId },
      data: {
        lastSyncAt: new Date(),
        lastSyncStatus: "success",
      },
    });

    await prisma.syncJob.update({
      where: { id: syncJob.id },
      data: {
        status: "completed",
        endedAt: new Date(),
        customersProcessed: stats.customers,
        subscriptionsProcessed: stats.subscriptions,
        chargesProcessed: stats.charges,
      },
    });

    console.log(`[Backfill] Completed for ${integration.platformId}`);
    console.log(
      `[Backfill] Stats: ${stats.products} products, ${stats.prices} prices, ${stats.customers} customers, ${stats.subscriptions} subscriptions, ${stats.subscriptionEvents} MRR movements from events, ${stats.charges} charges`
    );

    return stats;
  } catch (error) {
    console.error(`[Backfill] Failed for integration ${integrationId}:`, error);

    await prisma.integration.update({
      where: { id: integrationId },
      data: { lastSyncStatus: "failed" },
    });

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
 * Sync all products from Stripe
 * Products represent the plans (Pro, Ultra, etc.)
 */
async function syncProducts(integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let totalSynced = 0;

  while (hasMore) {
    const products = await stripe.products.list(
      {
        limit: 100,
        starting_after: startingAfter,
      },
      { apiKey: accessToken }
    );

    for (const product of products.data) {
      await prisma.product.upsert({
        where: {
          platformId_integrationId: {
            platformId: product.id,
            integrationId,
          },
        },
        update: {
          name: product.name,
          description: product.description,
          isActive: product.active,
        },
        create: {
          platformId: product.id,
          integrationId,
          name: product.name,
          description: product.description,
          isActive: product.active,
        },
      });
      totalSynced++;
    }

    hasMore = products.has_more;
    if (hasMore && products.data.length > 0) {
      startingAfter = products.data[products.data.length - 1].id;
    }
  }

  console.log(`[Backfill] Synced ${totalSynced} products`);
  return totalSynced;
}

/**
 * Sync all prices from Stripe
 * Prices are the specific pricing options (Pro Monthly $10, Pro Yearly $100)
 */
async function syncPrices(integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let totalSynced = 0;

  while (hasMore) {
    const prices = await stripe.prices.list(
      {
        limit: 100,
        starting_after: startingAfter,
        expand: ["data.product"],
      },
      { apiKey: accessToken }
    );

    for (const price of prices.data) {
      // Get the product ID (could be string or expanded object)
      const productPlatformId =
        typeof price.product === "object" ? price.product.id : price.product;

      // Find our local product
      const product = await prisma.product.findUnique({
        where: {
          platformId_integrationId: {
            platformId: productPlatformId,
            integrationId,
          },
        },
      });

      if (!product) {
        console.warn(
          `[Backfill] Product ${productPlatformId} not found for price ${price.id}, skipping`
        );
        continue;
      }

      // Only sync recurring prices (not one-time)
      if (price.type !== "recurring") {
        continue;
      }

      await prisma.price.upsert({
        where: {
          platformId_integrationId: {
            platformId: price.id,
            integrationId,
          },
        },
        update: {
          nickname: price.nickname,
          amount: price.unit_amount || 0,
          currency: price.currency,
          interval: price.recurring?.interval || "month",
          intervalCount: price.recurring?.interval_count || 1,
          isActive: price.active,
          productId: product.id,
        },
        create: {
          platformId: price.id,
          integrationId,
          productId: product.id,
          nickname: price.nickname,
          amount: price.unit_amount || 0,
          currency: price.currency,
          interval: price.recurring?.interval || "month",
          intervalCount: price.recurring?.interval_count || 1,
          isActive: price.active,
        },
      });
      totalSynced++;
    }

    hasMore = prices.has_more;
    if (hasMore && prices.data.length > 0) {
      startingAfter = prices.data[prices.data.length - 1].id;
    }
  }

  console.log(`[Backfill] Synced ${totalSynced} prices`);
  return totalSynced;
}

/**
 * Sync all customers from Stripe
 * Customers are the foundation - subscriptions and charges reference them
 */
async function syncCustomers(integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let totalSynced = 0;

  while (hasMore) {
    const customers = await stripe.customers.list(
      {
        limit: 100,
        starting_after: startingAfter,
      },
      { apiKey: accessToken }
    );

    for (const customer of customers.data) {
      await prisma.customer.upsert({
        where: {
          platformId_integrationId: {
            platformId: customer.id,
            integrationId,
          },
        },
        update: {
          email: customer.email,
          name: customer.name,
          country: customer.address?.country,
        },
        create: {
          platformId: customer.id,
          integrationId,
          email: customer.email,
          name: customer.name,
          country: customer.address?.country,
          platformCreatedAt: new Date(customer.created * 1000),
        },
      });
      totalSynced++;
    }

    hasMore = customers.has_more;
    if (hasMore && customers.data.length > 0) {
      startingAfter = customers.data[customers.data.length - 1].id;
    }
  }

  console.log(`[Backfill] Synced ${totalSynced} customers`);
  return totalSynced;
}

/**
 * Sync all subscriptions from Stripe
 *
 * IMPORTANT: MRR comes from subscriptions, NOT from charges/invoices!
 * - Active subscriptions = current MRR
 * - Subscription history = MRR over time
 * - Now linked to Price for plan-based analytics
 */
async function syncSubscriptions(integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let totalSynced = 0;

  while (hasMore) {
    const subscriptions = await stripe.subscriptions.list(
      {
        limit: 100,
        status: "all", // Get active, past_due, canceled, trialing, etc.
        starting_after: startingAfter,
      },
      { apiKey: accessToken }
    );

    // Sort by start_date (oldest first) to ensure CHURNs are created
    // before we check for REACTIVATIONs
    const sortedSubs = [...subscriptions.data].sort(
      (a, b) => (a.start_date || 0) - (b.start_date || 0)
    );

    for (const sub of sortedSubs) {
      // Find local customer
      const customer = await prisma.customer.findUnique({
        where: {
          platformId_integrationId: {
            platformId: sub.customer,
            integrationId,
          },
        },
      });

      if (!customer) {
        console.warn(
          `[Backfill] Customer ${sub.customer} not found for subscription ${sub.id}, skipping`
        );
        continue;
      }

      // Get pricing from first subscription item
      const item = sub.items.data[0];
      if (!item) {
        console.warn(
          `[Backfill] Subscription ${sub.id} has no items, skipping`
        );
        continue;
      }

      const amount = item.price.unit_amount || 0;
      const interval = item.price.recurring?.interval || "month";
      const intervalCount = item.price.recurring?.interval_count || 1;
      const quantity = item.quantity || 1;

      // Calculate MRR for this subscription
      const mrr = isActiveMrrStatus(sub.status)
        ? calculateMrr(amount, interval, intervalCount, quantity)
        : 0;

      // Find the Price in our database for plan linking
      const pricePlatformId = item.price.id;
      const price = await prisma.price.findUnique({
        where: {
          platformId_integrationId: {
            platformId: pricePlatformId,
            integrationId,
          },
        },
      });

      // Check if subscription already exists (for MRR movement tracking)
      const existingSub = await prisma.subscription.findUnique({
        where: {
          platformId_integrationId: {
            platformId: sub.id,
            integrationId,
          },
        },
      });

      const previousMrr = existingSub?.mrr || 0;
      const previousPriceId = existingSub?.priceId || null;

      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/9331ddd5-6c63-4c0e-bec6-b87652468fa5",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "backfill.js:438",
            message: "Subscription state check",
            data: {
              subPlatformId: sub.id,
              existingSubFound: !!existingSub,
              existingSubMrr: existingSub?.mrr,
              previousMrr,
              newMrr: mrr,
              subStatus: sub.status,
            },
            timestamp: Date.now(),
            sessionId: "debug-session",
            hypothesisId: "A-B",
          }),
        }
      ).catch(() => {});
      // #endregion

      // Upsert the subscription
      const upsertedSub = await prisma.subscription.upsert({
        where: {
          platformId_integrationId: {
            platformId: sub.id,
            integrationId,
          },
        },
        update: {
          status: sub.status,
          amount,
          currency: sub.currency,
          interval,
          intervalCount,
          quantity,
          mrr,
          priceId: price?.id || null, // Link to Price
          currentPeriodStart: sub.current_period_start
            ? new Date(sub.current_period_start * 1000)
            : null,
          currentPeriodEnd: sub.current_period_end
            ? new Date(sub.current_period_end * 1000)
            : null,
          canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
          endedAt: sub.ended_at ? new Date(sub.ended_at * 1000) : null,
        },
        create: {
          platformId: sub.id,
          integrationId,
          customerId: customer.id,
          priceId: price?.id || null, // Link to Price
          status: sub.status,
          amount,
          currency: sub.currency,
          interval,
          intervalCount,
          quantity,
          mrr,
          currentPeriodStart: sub.current_period_start
            ? new Date(sub.current_period_start * 1000)
            : null,
          currentPeriodEnd: sub.current_period_end
            ? new Date(sub.current_period_end * 1000)
            : null,
          startedAt: sub.start_date ? new Date(sub.start_date * 1000) : null,
          canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
          endedAt: sub.ended_at ? new Date(sub.ended_at * 1000) : null,
          trialStart: sub.trial_start ? new Date(sub.trial_start * 1000) : null,
          trialEnd: sub.trial_end ? new Date(sub.trial_end * 1000) : null,
        },
      });

      // Handle non-active subscriptions that don't exist in our DB yet
      // These need movements to capture their historical MRR:
      // - Canceled/ended: NEW + CHURN movements
      // - Past_due/other: NEW movement only (they had MRR, might recover)
      const isNewNonActiveSub =
        !existingSub && !isActiveMrrStatus(sub.status) && sub.start_date;

      // Check if subscription has fully churned (canceled/ended) vs just past_due
      const hasFullyChurned = sub.canceled_at || sub.ended_at;

      // Calculate what the MRR WOULD HAVE BEEN if this subscription was active
      const historicalMrr = calculateMrr(
        amount,
        interval,
        intervalCount,
        quantity
      );

      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/9331ddd5-6c63-4c0e-bec6-b87652468fa5",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "backfill.js:528",
            message: "Subscription MRR check",
            data: {
              subPlatformId: sub.id,
              subStatus: sub.status,
              previousMrr,
              newMrr: mrr,
              willCreateMovement: previousMrr !== mrr,
              existingSubFound: !!existingSub,
              existingSubMrr: existingSub?.mrr,
              isNewNonActiveSub,
              hasFullyChurned,
              historicalMrr,
            },
            timestamp: Date.now(),
            sessionId: "debug-session",
            hypothesisId: "A-B-D",
          }),
        }
      ).catch(() => {});
      // #endregion

      // Special handling for non-active subscriptions not in our DB
      // Create movements to capture their historical MRR
      if (isNewNonActiveSub && historicalMrr > 0) {
        // #region agent log
        fetch(
          "http://127.0.0.1:7242/ingest/9331ddd5-6c63-4c0e-bec6-b87652468fa5",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              location: "backfill.js:historical-nonactive",
              message: "Creating historical movements for non-active sub",
              data: {
                subPlatformId: sub.id,
                subStatus: sub.status,
                historicalMrr,
                hasFullyChurned,
                startDate: new Date(sub.start_date * 1000).toISOString(),
                endDate: hasFullyChurned
                  ? new Date(
                      (sub.ended_at || sub.canceled_at) * 1000
                    ).toISOString()
                  : null,
              },
              timestamp: Date.now(),
              sessionId: "debug-session",
              hypothesisId: "FIX-HISTORICAL",
            }),
          }
        ).catch(() => {});
        // #endregion

        // 1. Create NEW movement at start date (for all non-active subs)
        await createMrrMovement({
          subscriptionId: upsertedSub.id,
          integrationId,
          previousMrr: 0,
          newMrr: historicalMrr,
          customerId: customer.id,
          previousPriceId: null,
          newPriceId: price?.id || null,
          date: new Date(sub.start_date * 1000),
        });

        // 2. Create CHURN movement ONLY if subscription has fully churned (canceled/ended)
        // Don't create CHURN for past_due - they might recover
        if (hasFullyChurned) {
          await createMrrMovement({
            subscriptionId: upsertedSub.id,
            integrationId,
            previousMrr: historicalMrr,
            newMrr: 0,
            customerId: customer.id,
            previousPriceId: price?.id || null,
            newPriceId: null,
            churnReason: "voluntary",
            date: new Date((sub.ended_at || sub.canceled_at) * 1000),
          });
        }
      } else if (previousMrr !== mrr) {
        // Determine the movement date
        let movementDate = new Date();
        if (!existingSub && sub.start_date) {
          // New subscription - use start date
          movementDate = new Date(sub.start_date * 1000);
        } else if (mrr === 0 && sub.ended_at) {
          // Churn - use ended date
          movementDate = new Date(sub.ended_at * 1000);
        } else if (sub.current_period_start) {
          // Use current period start for other changes
          movementDate = new Date(sub.current_period_start * 1000);
        }

        // Determine churn reason
        let churnReason = null;
        if (mrr === 0 && previousMrr > 0) {
          // Default to voluntary churn during backfill
          // (we can't reliably detect payment failures from historical data)
          churnReason = "voluntary";
        }

        await createMrrMovement({
          subscriptionId: upsertedSub.id,
          integrationId,
          previousMrr,
          newMrr: mrr,
          customerId: customer.id,
          previousPriceId,
          newPriceId: price?.id || null,
          churnReason,
          date: movementDate,
        });
      }

      totalSynced++;
    }

    hasMore = subscriptions.has_more;
    if (hasMore && subscriptions.data.length > 0) {
      startingAfter = subscriptions.data[subscriptions.data.length - 1].id;
    }
  }

  console.log(`[Backfill] Synced ${totalSynced} subscriptions`);
  return totalSynced;
}

/**
 * Sync subscription events from Stripe Events API
 *
 * WHY THIS EXISTS:
 * The subscriptions.list API only returns CURRENT state.
 * To track actual historical MRR movements (expansion, contraction, churn),
 * we need to look at subscription events which contain previous_attributes.
 *
 * This creates proper MRR movements for:
 * - EXPANSION: subscription.updated with higher MRR
 * - CONTRACTION: subscription.updated with lower MRR
 * - CHURN: subscription.deleted or status changed to canceled
 * - REACTIVATION: status changed from canceled to active
 */
async function syncSubscriptionEvents(integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let totalProcessed = 0;

  console.log(
    `[Backfill] Syncing subscription events for historical MRR movements...`
  );

  // Event types we care about for MRR tracking
  const eventTypes = [
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
  ];

  while (hasMore) {
    const events = await stripe.events.list(
      {
        limit: 100,
        starting_after: startingAfter,
        types: eventTypes,
      },
      { apiKey: accessToken }
    );

    for (const event of events.data) {
      const subscription = event.data.object;
      const previousAttributes = event.data.previous_attributes || {};

      // Find local subscription
      const localSub = await prisma.subscription.findUnique({
        where: {
          platformId_integrationId: {
            platformId: subscription.id,
            integrationId,
          },
        },
        include: { customer: true },
      });

      if (!localSub) {
        continue; // Skip if subscription not yet synced
      }

      // Calculate MRR values
      const item = subscription.items?.data?.[0];
      const amount = item?.price?.unit_amount || 0;
      const interval = item?.price?.recurring?.interval || "month";
      const intervalCount = item?.price?.recurring?.interval_count || 1;
      const quantity = item?.quantity || 1;
      const currentMrr = isActiveMrrStatus(subscription.status)
        ? calculateMrr(amount, interval, intervalCount, quantity)
        : 0;

      // For updates, calculate previous MRR from previous_attributes
      let previousMrr = 0;
      let previousPricePlatformId = null;
      if (
        event.type === "customer.subscription.updated" &&
        Object.keys(previousAttributes).length > 0
      ) {
        // Check if items/price/status changed
        const prevItem = previousAttributes.items?.data?.[0] || item;
        const prevAmount = prevItem?.price?.unit_amount || amount;
        const prevInterval = prevItem?.price?.recurring?.interval || interval;
        const prevIntervalCount =
          prevItem?.price?.recurring?.interval_count || intervalCount;
        const prevQuantity = previousAttributes.quantity || quantity;
        const prevStatus = previousAttributes.status || subscription.status;

        // Get previous price platform ID if it changed
        if (previousAttributes.items?.data?.[0]?.price?.id) {
          previousPricePlatformId = previousAttributes.items.data[0].price.id;
        }

        previousMrr = isActiveMrrStatus(prevStatus)
          ? calculateMrr(
              prevAmount,
              prevInterval,
              prevIntervalCount,
              prevQuantity
            )
          : 0;
      } else if (event.type === "customer.subscription.created") {
        previousMrr = 0; // New subscription, previous is 0
      } else if (event.type === "customer.subscription.deleted") {
        // For deleted subscriptions, calculate MRR from the event's subscription data
        // (which represents the state BEFORE deletion), not from localSub.mrr
        // (which may already be 0 if syncSubscriptions ran first)
        // The subscription in the event still has the pricing info from before deletion
        const wasActive = ["active", "trialing"].includes(subscription.status);
        previousMrr = wasActive
          ? calculateMrr(amount, interval, intervalCount, quantity)
          : 0;
      }

      // Look up prices in our database
      const currentPricePlatformId = item?.price?.id;
      let previousPriceId = null;
      let newPriceId = null;

      if (previousPricePlatformId) {
        const prevPrice = await prisma.price.findUnique({
          where: {
            platformId_integrationId: {
              platformId: previousPricePlatformId,
              integrationId,
            },
          },
        });
        previousPriceId = prevPrice?.id || null;
      } else if (event.type === "customer.subscription.deleted") {
        // For deletions, the previous price is the current subscription's price
        previousPriceId = localSub.priceId;
      }

      if (currentPricePlatformId) {
        const newPrice = await prisma.price.findUnique({
          where: {
            platformId_integrationId: {
              platformId: currentPricePlatformId,
              integrationId,
            },
          },
        });
        newPriceId = newPrice?.id || null;
      }

      // Skip if no MRR change
      if (previousMrr === currentMrr) {
        continue;
      }

      // Check if we already have a movement for this date/subscription
      const eventDate = new Date(event.created * 1000);
      const existingMovement = await prisma.mrrMovement.findFirst({
        where: {
          subscriptionId: localSub.id,
          date: {
            gte: new Date(eventDate.getTime() - 60000), // Within 1 minute
            lte: new Date(eventDate.getTime() + 60000),
          },
        },
      });

      if (existingMovement) {
        continue; // Already processed this event
      }

      // Determine churn reason for deletions
      let churnReason = null;
      if (currentMrr === 0 && previousMrr > 0) {
        churnReason =
          subscription.cancellation_details?.reason === "payment_failed"
            ? "payment_failed"
            : "voluntary";
      }

      // Create MRR movement
      await createMrrMovement({
        subscriptionId: localSub.id,
        integrationId,
        previousMrr,
        newMrr: currentMrr,
        customerId: localSub.customerId,
        previousPriceId,
        newPriceId,
        churnReason,
        date: eventDate,
      });

      totalProcessed++;
    }

    hasMore = events.has_more;
    if (hasMore && events.data.length > 0) {
      startingAfter = events.data[events.data.length - 1].id;
    }
  }

  console.log(
    `[Backfill] Processed ${totalProcessed} subscription events for MRR movements`
  );
  return totalProcessed;
}

/**
 * Sync all charges from Stripe
 *
 * IMPORTANT: Charges are ACTUAL REVENUE (money movement)
 * - This is different from MRR (theoretical recurring)
 * - Includes fees for net revenue calculation
 * - Handles refunds as well
 * - Now linked to Price for plan-based revenue analytics
 */
async function syncCharges(integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let totalSynced = 0;

  while (hasMore) {
    // Expand balance_transaction for fees and invoice for subscription/period data
    const charges = await stripe.charges.list(
      {
        limit: 100,
        starting_after: startingAfter,
        expand: ["data.balance_transaction", "data.invoice"],
      },
      { apiKey: accessToken }
    );

    for (const charge of charges.data) {
      // Find local customer (if exists)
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
        if (customer) {
          customerId = customer.id;

          // Update customer lifecycle dates
          await updateCustomerLifecycle(customer.id, charge);
        }
      }

      // Get fee from balance transaction
      const fee = charge.balance_transaction?.fee || 0;
      const netAmount = charge.balance_transaction?.net || charge.amount - fee;

      // Extract subscription ID and billing period from invoice
      // invoice can be null (one-time charge), string (ID only), or object (expanded)
      const invoice =
        typeof charge.invoice === "object" ? charge.invoice : null;
      const subscriptionPlatformId = invoice?.subscription || null;
      const periodStart = invoice?.period_start
        ? new Date(invoice.period_start * 1000)
        : null;
      const periodEnd = invoice?.period_end
        ? new Date(invoice.period_end * 1000)
        : null;

      // Find the Price for this charge (via subscription's price)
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

      // Upsert the charge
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
          description: charge.description,
          subscriptionPlatformId,
          periodStart,
          periodEnd,
          priceId, // Link to Price
        },
        create: {
          platformId: charge.id,
          integrationId,
          customerId,
          priceId, // Link to Price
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

      // Handle refunds separately (if any)
      if (charge.refunds && charge.refunds.data.length > 0) {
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
              description: `Refund for ${charge.id}`,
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
          totalSynced++;
        }
      }
    }

    hasMore = charges.has_more;
    if (hasMore && charges.data.length > 0) {
      startingAfter = charges.data[charges.data.length - 1].id;
    }
  }

  console.log(`[Backfill] Synced ${totalSynced} charges (including refunds)`);
  return totalSynced;
}

/**
 * Update customer lifecycle dates based on charge
 */
async function updateCustomerLifecycle(customerId, charge) {
  if (charge.status !== "succeeded") return;

  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
  });

  if (!customer) return;

  const chargeDate = new Date(charge.created * 1000);
  const updates = {};

  // First charge ever?
  if (!customer.firstChargeAt || chargeDate < customer.firstChargeAt) {
    updates.firstChargeAt = chargeDate;
  }

  // Most recent charge?
  if (!customer.lastChargeAt || chargeDate > customer.lastChargeAt) {
    updates.lastChargeAt = chargeDate;
  }

  if (Object.keys(updates).length > 0) {
    await prisma.customer.update({
      where: { id: customerId },
      data: updates,
    });
  }
}

module.exports = {
  startBackfill,
  calculateMrr,
  isActiveMrrStatus,
};
