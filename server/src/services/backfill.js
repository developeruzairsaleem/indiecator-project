/**
 * Backfill Service
 *
 * Responsible for initial data sync when a user connects their Stripe account.
 * Pulls historical data: products, prices, customers, subscriptions, invoices, charges.
 *
 * Data Flow:
 * 1. Sync Products (needed for plan analytics)
 * 2. Sync Prices (links products to subscriptions)
 * 3. Sync Customers (needed for foreign keys)
 * 4. Sync Subscriptions (source of MRR, linked to prices)
 * 5. Sync Invoices + line items (source of committed MRR movement inference)
 * 6. Build invoice-ledger movements
 * 7. Sync Charges (source of Revenue, linked to prices)
 * 8. Calculate Historical Snapshots
 */

const stripe = require("../lib/stripe");
const prisma = require("../lib/prisma");
const metrics = require("./metrics");
const {
  processAndSyncInvoice,
  createMovementFromInvoice,
  detectAndCreateChurnMovement,
  isRecurringMrrPrice,
  resolveSubscriptionPlatformId,
} = require("./invoiceMovements");
const { getInvoiceEffectiveDate } = require("./invoiceLedger");
const { upsertSubscriptionFromStripe } = require("./stripeEntityResolver");
const { rebuildMrrLedger } = require("./mrrLedger");
const { createInitialProgress, getStepDefinitions } = require("./syncJobState");
const { extractStripeChargeAmounts } = require("./stripeChargeAmounts");

const RETRYABLE_DB_ERROR_CODES = new Set(["P1001", "P1017", "P2024"]);

function isRetryableDbError(error) {
  if (!error) return false;
  if (RETRYABLE_DB_ERROR_CODES.has(error.code)) return true;

  const message = String(error.message || "");
  return (
    message.includes("Can't reach database server") ||
    message.includes("Server has closed the connection") ||
    message.includes("Timed out fetching a new connection from the connection pool")
  );
}

async function withDbRetry(taskName, task, options = {}) {
  const maxAttempts = options.maxAttempts || 8;
  const baseDelayMs = options.baseDelayMs || 1000;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await task();
    } catch (error) {
      const shouldRetry = isRetryableDbError(error) && attempt < maxAttempts;
      if (!shouldRetry) {
        throw error;
      }

      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      console.warn(
        `[Backfill] ${taskName} transient DB error (attempt ${attempt}/${maxAttempts}): ${error.code || error.message}. Retrying in ${delayMs}ms...`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function buildProgressTracker(syncJobId, jobType = "backfill") {
  const stepDefinitions = getStepDefinitions(jobType);
  const progress = createInitialProgress(jobType);
  const stepMap = new Map(
    stepDefinitions.map((step) => [step.key, step])
  );
  let currentStepKey = null;
  let lastPersistAt = 0;
  const throttleMs = 1000;

  async function persist(force = false, resultJson = undefined) {
    const now = Date.now();
    if (!force && now - lastPersistAt < throttleMs) {
      return;
    }

    lastPersistAt = now;
    const currentStep = progress.steps.find((step) => step.key === currentStepKey);

    await withDbRetry(`persist sync job progress ${syncJobId}`, () =>
      prisma.syncJob.update({
        where: { id: syncJobId },
        data: {
          currentStepKey,
          currentStepLabel: currentStep?.label || null,
          currentStepOrder: currentStep?.order || null,
          totalSteps: progress.totalSteps,
          lastHeartbeatAt: new Date(),
          progressJson: progress,
          ...(resultJson !== undefined ? { resultJson } : {}),
        },
      })
    );
  }

  async function startStep(stepKey) {
    currentStepKey = stepKey;
    const now = new Date();

    for (const step of progress.steps) {
      if (step.key === stepKey) {
        step.status = "running";
        step.startedAt = step.startedAt || now;
        step.error = null;
      } else if (step.status === "running") {
        step.status = "completed";
        step.endedAt = step.endedAt || now;
      }
    }

    await persist(true);
  }

  async function updateCount(stepKey, count, options = {}) {
    const step = progress.steps.find((item) => item.key === stepKey);
    const definition = stepMap.get(stepKey);
    if (!step || !definition) return;

    step.count = count;
    if (options.unit) {
      step.unit = options.unit;
    }
    progress.summary[definition.summaryKey] = count;
    await persist(Boolean(options.force));
  }

  async function completeStep(stepKey, count, options = {}) {
    const step = progress.steps.find((item) => item.key === stepKey);
    const definition = stepMap.get(stepKey);
    if (!step || !definition) return;

    step.status = "completed";
    step.count = count;
    if (options.unit) {
      step.unit = options.unit;
    }
    step.endedAt = new Date();
    progress.summary[definition.summaryKey] = count;
    await persist(true);
  }

  async function fail(error) {
    const now = new Date();
    const step = progress.steps.find((item) => item.key === currentStepKey);
    if (step) {
      step.status = "failed";
      step.error = error.message;
      step.endedAt = now;
    }
    await persist(true);
  }

  async function finalize(summary) {
    Object.assign(progress.summary, summary);
    await persist(true, { summary, steps: progress.steps });
  }

  return {
    startStep,
    updateCount,
    completeStep,
    fail,
    finalize,
  };
}

async function emitProgress(options, count, force = false) {
  if (typeof options.onProgress !== "function") return;
  const reportEvery = options.reportEvery || 25;
  if (force || count === 0 || count % reportEvery === 0) {
    await options.onProgress(count);
  }
}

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
 * - active: generating revenue
 * - past_due: still technically active, may recover (optimistic approach)
 * - trialing: EXCLUDED — no revenue until trial converts to active
 *   Trial invoices are still stored for tracking conversions later.
 */
function isActiveMrrStatus(status) {
  return ["active", "past_due"].includes(status);
}

/**
 * Calculate MRR from invoice line items
 * Uses price.unit_amount (full price) not discounted amount
 * Skips proration line items (they're adjustments, not recurring)
 *
 * @param {Object} invoice - Stripe invoice object with lines expanded
 * @returns {number} MRR in cents
 */
function calculateInvoiceMrr(invoice) {
  if (!invoice.lines?.data) return 0;

  let mrr = 0;

  for (const line of invoice.lines.data) {
    // Check if this is a subscription line item
    const subDetails = line.parent?.subscription_item_details;
    if (!subDetails) continue;

    // Skip proration adjustments
    if (subDetails.proration) continue;

    // Get price info
    const price = line.price;
    if (!isRecurringMrrPrice(price)) continue;

    // Use unit_amount (full price) not line.amount (may be discounted)
    const amount = price.unit_amount || 0;
    const interval = price.recurring.interval || "month";
    const intervalCount = price.recurring.interval_count || 1;
    const quantity = line.quantity || 1;

    mrr += calculateMrr(amount, interval, intervalCount, quantity);
  }

  return mrr;
}

/**
 * Start the backfill process for an integration
 */
async function startBackfill(integrationId, options = {}) {
  const { restate = false } = options;
  console.log(`[Backfill] Starting for integration ${integrationId}`);

  // Create sync job record
  const syncJob = await withDbRetry("create backfill sync job", () =>
    prisma.syncJob.create({
      data: {
        type: "backfill",
        status: "running",
        integrationId,
        totalSteps: getStepDefinitions("backfill").length,
        progressJson: createInitialProgress("backfill"),
      },
    })
  );
  const progressTracker = buildProgressTracker(syncJob.id, "backfill");

  try {
    const integration = await withDbRetry("load integration", () =>
      prisma.integration.findUnique({
        where: { id: integrationId },
      })
    );

    if (!integration) {
      throw new Error("Integration not found");
    }

    // Update integration status
    await withDbRetry("set integration in_progress", () =>
      prisma.integration.update({
        where: { id: integrationId },
        data: { lastSyncStatus: "in_progress" },
      })
    );

    const { accessToken } = integration;
    let stats = {
      products: 0,
      prices: 0,
      customers: 0,
      subscriptions: 0,
      invoices: 0,
      invoiceMovements: 0,
      churnMovements: 0,
      charges: 0,
      snapshots: 0,
    };

    // ============================================================
    // PHASE 1: Reference Data (no movements)
    // ============================================================

    // 1. Sync Products first (needed for plan hierarchy)
    console.log("[Backfill] Step 1/9: Syncing products...");
    await progressTracker.startStep("products");
    stats.products = await syncProducts(integrationId, accessToken, {
      onProgress: (count) => progressTracker.updateCount("products", count),
    });
    await progressTracker.completeStep("products", stats.products);

    // 2. Sync Prices (links products to subscriptions)
    console.log("[Backfill] Step 2/9: Syncing prices...");
    await progressTracker.startStep("prices");
    stats.prices = await syncPrices(integrationId, accessToken, {
      onProgress: (count) => progressTracker.updateCount("prices", count),
    });
    await progressTracker.completeStep("prices", stats.prices);

    // 3. Sync Customers (needed for foreign keys)
    console.log("[Backfill] Step 3/9: Syncing customers...");
    await progressTracker.startStep("customers");
    stats.customers = await syncCustomers(integrationId, accessToken, {
      onProgress: (count) => progressTracker.updateCount("customers", count),
    });
    await progressTracker.completeStep("customers", stats.customers);

    // 4. Sync Subscriptions (DATA ONLY - no movements!)
    // Movements are created from invoices in the next phase
    console.log("[Backfill] Step 4/9: Syncing subscriptions (data only)...");
    await progressTracker.startStep("subscriptions");
    stats.subscriptions = await syncSubscriptions(integrationId, accessToken, {
      onProgress: (count) =>
        progressTracker.updateCount("subscriptions", count),
    });
    await progressTracker.completeStep("subscriptions", stats.subscriptions);

    // ============================================================
    // PHASE 2: Invoice Data Collection
    // ============================================================

    // 5. Sync Invoices WITH line items (for plan-based tracking)
    console.log("[Backfill] Step 5/9: Syncing invoices with line items...");
    await progressTracker.startStep("invoices");
    stats.invoices = await syncInvoices(integrationId, accessToken, {
      onProgress: (count) => progressTracker.updateCount("invoices", count),
      reportEvery: 10,
    });
    await progressTracker.completeStep("invoices", stats.invoices);

    // ============================================================
    // PHASE 3: Ledger Movement Creation (single source of truth)
    // ============================================================

    if (restate) {
      console.log(
        "[Backfill] Step 6/9: Restate mode cleanup (deleting movements/snapshots)..."
      );
      await prisma.mrrMovement.deleteMany({ where: { integrationId } });
      await prisma.dailySnapshot.deleteMany({ where: { integrationId } });
      await prisma.planDailySnapshot.deleteMany({ where: { integrationId } });
    }

    // 6. Rebuild the canonical committed MRR ledger from paid invoices plus
    // terminal lifecycle events.
    console.log("[Backfill] Step 6/9: Rebuilding canonical MRR ledger...");
    await progressTracker.startStep("invoice_movements");
    const ledgerResult = await rebuildMrrLedger(integrationId);
    stats.invoiceMovements =
      ledgerResult.newCount +
      ledgerResult.reactivationCount +
      ledgerResult.expansionCount +
      ledgerResult.contractionCount;
    stats.churnMovements = ledgerResult.churnCount;
    progressTracker.updateCount(
      "invoice_movements",
      ledgerResult.totalMovements
    );
    await progressTracker.completeStep(
      "invoice_movements",
      stats.invoiceMovements
    );

    // 7. Terminal lifecycle movements are produced in the same ledger rebuild.
    console.log("[Backfill] Step 7/9: Finalizing lifecycle movement counts...");
    await progressTracker.startStep("churn_completion");
    progressTracker.updateCount("churn_completion", stats.churnMovements);
    await progressTracker.completeStep(
      "churn_completion",
      stats.churnMovements
    );

    // ============================================================
    // PHASE 4: Revenue & Snapshots
    // ============================================================

    // 8. Sync Charges (actual revenue)
    console.log("[Backfill] Step 8/9: Syncing charges...");
    await progressTracker.startStep("charges");
    stats.charges = await syncCharges(integrationId, accessToken, {
      onProgress: (count) => progressTracker.updateCount("charges", count),
      reportEvery: 10,
    });
    await progressTracker.completeStep("charges", stats.charges);

    // 9. Full-range historical snapshot rebuild from earliest available data.
    console.log("[Backfill] Step 9/9: Recalculating full historical snapshots...");
    await progressTracker.startStep("snapshots");
    const snapshotResult = await metrics.recalculateHistory(integrationId, {
      fullHistory: true,
      onProgress: ({ daysProcessed }) =>
        progressTracker.updateCount("snapshots", daysProcessed),
    });
    stats.snapshots = snapshotResult.daysProcessed;
    await progressTracker.completeStep("snapshots", stats.snapshots);
    await refreshSyncCursorFromData(integrationId);
    await progressTracker.finalize(stats);

    // Update integration and sync job
    await withDbRetry("set integration success", () =>
      prisma.integration.update({
        where: { id: integrationId },
        data: {
          lastSyncAt: new Date(),
          lastSyncStatus: "success",
        },
      })
    );

    await withDbRetry("complete backfill sync job", () =>
      prisma.syncJob.update({
        where: { id: syncJob.id },
        data: {
          status: "completed",
          endedAt: new Date(),
          customersProcessed: stats.customers,
          subscriptionsProcessed: stats.subscriptions,
          chargesProcessed: stats.charges,
        },
      })
    );

    console.log(`[Backfill] Completed for ${integration.platformId}`);
    console.log(
      `[Backfill] Stats: ${stats.products} products, ${stats.prices} prices, ` +
        `${stats.customers} customers, ${stats.subscriptions} subscriptions, ` +
        `${stats.invoices} invoices, ${stats.invoiceMovements} invoice movements, ` +
        `${stats.churnMovements} churn movements, ` +
        `${stats.charges} charges, ${stats.snapshots} snapshots`
    );

    return stats;
  } catch (error) {
    console.error(`[Backfill] Failed for integration ${integrationId}:`, error);
    await progressTracker.fail(error);

    try {
      await withDbRetry("mark integration failed", () =>
        prisma.integration.update({
          where: { id: integrationId },
          data: { lastSyncStatus: "failed" },
        })
      );
    } catch (statusError) {
      console.error(
        `[Backfill] Failed to mark integration ${integrationId} as failed:`,
        statusError
      );
    }

    try {
      await withDbRetry("mark backfill sync job failed", () =>
        prisma.syncJob.update({
          where: { id: syncJob.id },
          data: {
            status: "failed",
            endedAt: new Date(),
            error: error.message,
          },
        })
      );
    } catch (jobError) {
      console.error(
        `[Backfill] Failed to mark sync job ${syncJob.id} as failed:`,
        jobError
      );
    }

    throw error;
  }
}

/**
 * Sync all products from Stripe
 * Products represent the plans (Pro, Ultra, etc.)
 */
async function syncProducts(integrationId, accessToken, options = {}) {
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
      await emitProgress(options, totalSynced);
    }

    hasMore = products.has_more;
    if (hasMore && products.data.length > 0) {
      startingAfter = products.data[products.data.length - 1].id;
    } else if (hasMore) {
      console.warn(
        "[Backfill] Products pagination returned has_more with empty page, stopping to avoid loop"
      );
      break;
    }
  }

  await emitProgress(options, totalSynced, true);
  console.log(`[Backfill] Synced ${totalSynced} products`);
  return totalSynced;
}

/**
 * Sync all prices from Stripe
 * Prices are the specific pricing options (Pro Monthly $10, Pro Yearly $100)
 */
async function syncPrices(integrationId, accessToken, options = {}) {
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
      await emitProgress(options, totalSynced);
    }

    hasMore = prices.has_more;
    if (hasMore && prices.data.length > 0) {
      startingAfter = prices.data[prices.data.length - 1].id;
    } else if (hasMore) {
      console.warn(
        "[Backfill] Prices pagination returned has_more with empty page, stopping to avoid loop"
      );
      break;
    }
  }

  await emitProgress(options, totalSynced, true);
  console.log(`[Backfill] Synced ${totalSynced} prices`);
  return totalSynced;
}

/**
 * Sync all customers from Stripe
 * Customers are the foundation - subscriptions and charges reference them
 */
async function syncCustomers(integrationId, accessToken, options = {}) {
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
      await emitProgress(options, totalSynced);
    }

    hasMore = customers.has_more;
    if (hasMore && customers.data.length > 0) {
      startingAfter = customers.data[customers.data.length - 1].id;
    } else if (hasMore) {
      console.warn(
        "[Backfill] Customers pagination returned has_more with empty page, stopping to avoid loop"
      );
      break;
    }
  }

  await emitProgress(options, totalSynced, true);
  console.log(`[Backfill] Synced ${totalSynced} customers`);
  return totalSynced;
}

/**
 * Sync all subscriptions from Stripe (DATA ONLY - NO MOVEMENTS)
 *
 * This function ONLY syncs subscription state from Stripe.
 * It does NOT create any MRR movements.
 *
 * MRR movements are created separately by:
 * - createMovementsFromInvoices() - for NEW and EXPANSION/CONTRACTION
 * - createChurnMovements() - for CHURN (subscriptions that ended)
 *
 * This separation ensures:
 * - Single source of truth for movements (invoices)
 * - No duplicate movements
 * - Correct priceId tracking from invoice line items
 */
async function syncSubscriptions(integrationId, accessToken, options = {}) {
  let hasMore = true;
  let startingAfter = undefined;
  let totalSynced = 0;
  let stubCustomersCreated = 0;
  let subscriptionsRecoveredFromStubs = 0;
  let hardFailures = 0;
  const hardFailureSamples = [];

  while (hasMore) {
    const subscriptions = await stripe.subscriptions.list(
      {
        limit: 100,
        status: "all", // Get active, past_due, canceled, trialing, etc.
        starting_after: startingAfter,
      },
      { apiKey: accessToken }
    );

    for (const sub of subscriptions.data) {
      try {
        const result = await upsertSubscriptionFromStripe(sub, integrationId, {
          accessToken,
          dbClient: prisma,
          seedLifecycle: true,
          statusSource: "backfill",
          sourcePlatformId: sub.id,
        });

        if (!result.subscription) {
          hardFailures++;
          if (hardFailureSamples.length < 5) {
            hardFailureSamples.push(
              `${sub.customer}/${sub.id}:${result.reason || "unknown"}`
            );
          }
          continue;
        }

        if (result.customerStubCreated) stubCustomersCreated++;
        if (result.usedStubCustomer) subscriptionsRecoveredFromStubs++;
        totalSynced++;
        await emitProgress(options, totalSynced);
      } catch (error) {
        hardFailures++;
        if (hardFailureSamples.length < 5) {
          hardFailureSamples.push(
            `${sub.customer}/${sub.id}:${error.code || error.message}`
          );
        }
        console.error(
          `[Backfill] Failed to sync subscription ${sub.id}:`,
          error.message
        );
      }
    }

    hasMore = subscriptions.has_more;
    if (hasMore && subscriptions.data.length > 0) {
      startingAfter = subscriptions.data[subscriptions.data.length - 1].id;
    } else if (hasMore) {
      console.warn(
        "[Backfill] Subscriptions pagination returned has_more with empty page, stopping to avoid loop"
      );
      break;
    }
  }

  await emitProgress(options, totalSynced, true);
  if (hardFailures > 0) {
    console.warn(
      `[Backfill] Subscription sync hard failures: ${hardFailures}. Samples: ${hardFailureSamples.join(
        ", "
      )}`
    );
  }

  console.log(
    `[Backfill] Synced ${totalSynced} subscriptions (data only). ` +
      `stubCustomersCreated=${stubCustomersCreated}, ` +
      `subscriptionsRecoveredFromStubs=${subscriptionsRecoveredFromStubs}, ` +
      `hardFailures=${hardFailures}`
  );
  return totalSynced;
}

/**
 * @deprecated No longer used - movements now come from invoices
 *
 * This function used to sync subscription events from Stripe Events API,
 * but it had a limitation: Stripe only retains events for ~30 days.
 *
 * Now we use createMovementsFromInvoices() instead, which:
 * - Works with full invoice history (years of data)
 * - Gets accurate priceIds from invoice line items
 * - Uses billing_reason for proper movement type detection
 */
async function syncSubscriptionEvents(integrationId, accessToken) {
  console.warn(
    "[Backfill] syncSubscriptionEvents is deprecated - movements now come from invoices"
  );
  return 0;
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
async function syncCharges(integrationId, accessToken, options = {}) {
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

      const chargeAmounts = extractStripeChargeAmounts(charge);

      // Extract invoice data (can be null for one-time charges, string ID only, or expanded object)
      const invoice =
        typeof charge.invoice === "object" ? charge.invoice : null;

      // Get tax from invoice (if available)
      // Note: Tax is on the invoice level, not charge level in Stripe
      const tax = invoice?.tax || 0;

      // Extract subscription ID and billing period from invoice
      let subscriptionPlatformId = invoice
        ? resolveSubscriptionPlatformId(invoice)
        : null;
      const periodStart = invoice?.period_start
        ? new Date(invoice.period_start * 1000)
        : null;
      const periodEnd = invoice?.period_end
        ? new Date(invoice.period_end * 1000)
        : null;

      // Find the Price for this charge from the SYNCED INVOICE (not subscription!)
      // Why: Subscription.priceId is the CURRENT price, not the price at time of charge.
      // If customer upgraded Pro → Enterprise, old charges would wrongly link to Enterprise.
      // The Invoice record (synced earlier) has the correct historical priceId.
      let priceId = null;
      if (invoice?.id) {
        const syncedInvoice = await prisma.invoice.findUnique({
          where: {
            platformId_integrationId: {
              platformId: invoice.id,
              integrationId,
            },
          },
          select: { priceId: true, subscriptionPlatformId: true },
        });
        priceId = syncedInvoice?.priceId || null;
        subscriptionPlatformId =
          subscriptionPlatformId ||
          syncedInvoice?.subscriptionPlatformId ||
          null;
      }
      // If no invoice, leave priceId as null (one-time charge, not tied to a plan)
      // DO NOT fall back to subscription.priceId - it would be the wrong (current) price!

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
          grossAmount: chargeAmounts.grossAmount,
          fee: chargeAmounts.fee,
          netAmount: chargeAmounts.netAmount,
          tax,
          refundedAmount: charge.amount_refunded || 0,
          description: charge.description,
          subscriptionPlatformId,
          periodStart,
          periodEnd,
          priceId, // Link to Price (from synced Invoice for historical accuracy)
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
          priceId, // Link to Price (from synced Invoice for historical accuracy)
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
      await emitProgress(options, totalSynced);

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
              priceId, // Same price as original charge (for plan-based revenue tracking)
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
          await emitProgress(options, totalSynced);
        }
      }
    }

    hasMore = charges.has_more;
    if (hasMore && charges.data.length > 0) {
      startingAfter = charges.data[charges.data.length - 1].id;
    } else if (hasMore) {
      console.warn(
        "[Backfill] Charges pagination returned has_more with empty page, stopping to avoid loop"
      );
      break;
    }
  }

  await emitProgress(options, totalSynced, true);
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

/**
 * Sync all invoices from Stripe WITH line items
 *
 * WHY: Invoices contain billing_reason which tells us when subscriptions changed.
 * This enables detecting EXPANSION/CONTRACTION beyond Stripe's 30-day event window.
 *
 * We store:
 * - Paid, open, and draft invoices with subscription associations
 * - Pre-calculated MRR for quick comparison
 * - Line items with priceId for plan-based tracking
 *
 * KEY: Line items contain the actual price/plan information needed for
 * accurate previousPriceId/newPriceId tracking in MRR movements.
 */
async function syncInvoices(integrationId, accessToken, options = {}) {
  let totalInvoices = 0;
  const syncedInvoiceIds = new Set();

  const syncInvoiceBatch = async (listOptions = {}) => {
    let hasMore = true;
    let startingAfter = undefined;

    while (hasMore) {
      const invoices = await stripe.invoices.list(
        {
          limit: 100,
          starting_after: startingAfter,
          expand: ["data.lines.data.price", "data.subscription"],
          ...listOptions,
        },
        { apiKey: accessToken }
      );

      for (const invoice of invoices.data) {
        const dbInvoice = await processAndSyncInvoice(invoice, integrationId, {
          accessToken,
          stripeSubscriptionHint:
            typeof invoice.subscription === "object" ? invoice.subscription : null,
        });
        if (!dbInvoice || syncedInvoiceIds.has(invoice.id)) {
          continue;
        }

        syncedInvoiceIds.add(invoice.id);
        totalInvoices++;
        await emitProgress(options, totalInvoices);
      }

      hasMore = invoices.has_more;
      if (hasMore && invoices.data.length > 0) {
        startingAfter = invoices.data[invoices.data.length - 1].id;
      } else if (hasMore) {
        console.warn(
          "[Backfill] Invoices pagination returned has_more with empty page, stopping to avoid loop"
        );
        break;
      }
    }
  };

  await syncInvoiceBatch();
  await syncInvoiceBatch({ status: "draft" });

  await emitProgress(options, totalInvoices, true);
  console.log(`[Backfill] Synced ${totalInvoices} invoices with normalized line items`);
  return totalInvoices;
}

/**
 * Create MRR movements from invoices (single source of truth)
 *
 * This is the PRIMARY source of MRR movements during backfill.
 *
 * Movement detection logic:
 * - subscription_create → NEW movement (first invoice)
 * - MRR changed between ANY consecutive invoices → EXPANSION or CONTRACTION
 *   (catches both subscription_update AND subscription_cycle with new price)
 *
 * KEY: Gets previousPriceId/newPriceId from invoice line items for accurate
 * plan-based tracking.
 *
 * @param {string} integrationId - Integration ID
 * @returns {Promise<number>} Number of movements created
 */
async function createMovementsFromInvoices(integrationId, options = {}) {
  return createMovementsFromInvoicesWithOptions(integrationId, options);
}

function getDateValue(value) {
  if (!value) return Number.MAX_SAFE_INTEGER;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
}

function sortInvoicesForMovementProcessing(invoices) {
  return [...invoices].sort((a, b) => {
    const effectiveDateDiff =
      getInvoiceEffectiveDate(a).getTime() - getInvoiceEffectiveDate(b).getTime();
    if (effectiveDateDiff !== 0) return effectiveDateDiff;

    const platformCreatedDiff =
      getDateValue(a.platformCreatedAt) - getDateValue(b.platformCreatedAt);
    if (platformCreatedDiff !== 0) return platformCreatedDiff;

    const createdDiff = getDateValue(a.createdAt) - getDateValue(b.createdAt);
    if (createdDiff !== 0) return createdDiff;

    return String(a.platformId || "").localeCompare(String(b.platformId || ""));
  });
}

async function createMovementsFromInvoicesWithOptions(
  integrationId,
  options = {}
) {
  const dbClient = options.dbClient || prisma;
  // Get all paid invoices ordered chronologically.
  // Uses the SAME createMovementFromInvoice function as webhooks and daily sync
  // to ensure consistent movement creation logic across all three systems.
  const invoices = await dbClient.invoice.findMany({
    where: {
      integrationId,
      status: "paid",
      subscriptionPlatformId: { not: null },
    },
    include: {
      lineItems: {
        where: {
          isSubscription: true,
          isProration: false,
        },
        orderBy: { calculatedMrr: "desc" },
      },
    },
  });
  const sortedInvoices = sortInvoicesForMovementProcessing(invoices);

  console.log(
    `[Backfill] Processing ${sortedInvoices.length} invoices for MRR movements...`
  );

  let totalMovements = 0;

  for (const invoice of sortedInvoices) {
    const movement = await createMovementFromInvoice(invoice, integrationId, {
      dbClient,
    });
    if (movement) {
      totalMovements++;
      await emitProgress(options, totalMovements);
    }
  }

  await emitProgress(options, totalMovements, true);
  console.log(
    `[Backfill] Created ${totalMovements} MRR movements from invoices`
  );
  return totalMovements;
}

/**
 * @deprecated Use createMovementsFromInvoices instead
 * Kept for backwards compatibility during migration
 */
async function inferMovementsFromInvoices(integrationId) {
  console.warn(
    "[Backfill] inferMovementsFromInvoices is deprecated, use createMovementsFromInvoices"
  );
  return createMovementsFromInvoices(integrationId);
}

/**
 * Create CHURN movements for subscriptions that have ended
 *
 * This is lifecycle fallback only. It does not synthesize NEW movements.
 *
 * @param {string} integrationId - Integration ID
 * @param {Object} [options]
 * @param {import('@prisma/client').PrismaClient} [options.dbClient]
 * @param {string} [options.churnReason]
 * @returns {Promise<number>} Number of churn movements created
 */
async function createChurnMovements(integrationId, options = {}) {
  const dbClient = options.dbClient || prisma;
  const churnReason = options.churnReason || "voluntary";
  let totalChurns = 0;

  const churnedSubs = await dbClient.subscription.findMany({
    where: {
      integrationId,
      OR: [{ status: "canceled" }, { endedAt: { not: null } }],
    },
    select: {
      id: true,
      platformId: true,
      status: true,
      mrr: true,
      customerId: true,
      priceId: true,
      startedAt: true,
      createdAt: true,
      endedAt: true,
      canceledAt: true,
      amount: true,
      interval: true,
      intervalCount: true,
      quantity: true,
    },
  });

  console.log(
    `[Backfill] Processing ${churnedSubs.length} churned subscriptions...`
  );

  for (const subscription of churnedSubs) {
    const churnMovement = await detectAndCreateChurnMovement(
      subscription,
      integrationId,
      churnReason,
      null,
      {
        dbClient,
        source: "event_churn",
        sourcePlatformId: subscription.platformId,
      }
    );

    if (churnMovement) {
      totalChurns++;
      await emitProgress(options, totalChurns);
    }
  }

  await emitProgress(options, totalChurns, true);
  console.log(`[Backfill] Created ${totalChurns} CHURN movements`);
  return totalChurns;
}

/**
 * Diagnostic report only: count active subscriptions with MRR but no movement.
 * This intentionally does not write synthetic committed movements.
 */
async function createMissingNewMovements(integrationId) {
  const subsWithoutMovements = await prisma.$queryRaw`
    SELECT s.id
    FROM "Subscription" s
    LEFT JOIN "MrrMovement" m ON m."subscriptionId" = s.id
    WHERE s."integrationId" = ${integrationId}
      AND s.mrr > 0
      AND s.status IN ('active', 'past_due')
      AND m.id IS NULL
  `;

  console.warn(
    `[Backfill] Diagnostic only: ${subsWithoutMovements.length} active subscriptions without movements`
  );
  return subsWithoutMovements.length;
}

async function refreshSyncCursorFromData(integrationId) {
  const [latestInvoice, latestCharge] = await Promise.all([
    prisma.invoice.findFirst({
      where: { integrationId },
      orderBy: [{ platformCreatedAt: "desc" }, { createdAt: "desc" }],
      select: { platformCreatedAt: true, createdAt: true },
    }),
    prisma.charge.findFirst({
      where: { integrationId },
      orderBy: { chargeDate: "desc" },
      select: { chargeDate: true },
    }),
  ]);

  await prisma.syncCursor.upsert({
    where: { integrationId },
    update: {
      lastInvoiceCreatedAt:
        latestInvoice?.platformCreatedAt || latestInvoice?.createdAt || null,
      lastChargeCreatedAt: latestCharge?.chargeDate || null,
      lastRunAt: new Date(),
    },
    create: {
      integrationId,
      lastInvoiceCreatedAt:
        latestInvoice?.platformCreatedAt || latestInvoice?.createdAt || null,
      lastChargeCreatedAt: latestCharge?.chargeDate || null,
      lastRunAt: new Date(),
    },
  });
}

/**
 * Summarize movement/snapshot aggregates for restate comparisons.
 */
async function getIntegrationAggregateSummary(integrationId, dbClient = prisma) {
  const [movementCount, movementAmount, movementByType, snapshotCount] =
    await Promise.all([
      dbClient.mrrMovement.count({ where: { integrationId } }),
      dbClient.mrrMovement.aggregate({
        where: { integrationId },
        _sum: { amount: true, netAmount: true },
      }),
      dbClient.mrrMovement.groupBy({
        by: ["type"],
        where: { integrationId },
        _count: { id: true },
        _sum: { amount: true, netAmount: true },
      }),
      dbClient.$queryRaw`
        SELECT COUNT(DISTINCT ds.date)::int AS count
        FROM "DailySnapshot" ds
        WHERE ds."integrationId" = ${integrationId}
      `,
    ]);

  const distinctSnapshotCount = Number(snapshotCount?.[0]?.count || 0);

  return {
    movementCount,
    movementAmount: movementAmount._sum.amount || 0,
    movementNetAmount: movementAmount._sum.netAmount || 0,
    snapshotCount: distinctSnapshotCount,
    movementByType,
  };
}

/**
 * Execute a full per-integration restatement.
 *
 * @param {string} integrationId - Integration ID
 * @param {Object} [options]
 * @param {boolean} [options.dryRun]
 * @returns {Promise<Object>} Restate summary
 */
async function startRestate(integrationId, options = {}) {
  const { dryRun = false } = options;

  const integration = await withDbRetry("load integration for restate", () =>
    prisma.integration.findUnique({
      where: { id: integrationId },
      select: {
        id: true,
        accessToken: true,
        platformId: true,
        isActive: true,
        lastSyncStatus: true,
        lastSyncAt: true,
      },
    })
  );

  if (!integration) {
    throw new Error("Integration not found");
  }

  const activeSync = await withDbRetry("check active sync for restate", () =>
    prisma.syncJob.findFirst({
      where: {
        integrationId,
        status: "running",
        type: { in: ["backfill", "daily", "restate"] },
      },
      select: { id: true },
    })
  );

  if (activeSync) {
    throw new Error("Another sync job is already running for this integration");
  }

  const syncJob = await withDbRetry("create restate sync job", () =>
    prisma.syncJob.create({
      data: {
        type: "restate",
        status: "running",
        integrationId,
        totalSteps: getStepDefinitions("restate").length,
        progressJson: createInitialProgress("restate"),
      },
    })
  );
  const progressTracker = buildProgressTracker(syncJob.id, "restate");

  await withDbRetry("set integration in_progress for restate", () =>
    prisma.integration.update({
      where: { id: integrationId },
      data: { lastSyncStatus: "in_progress" },
    })
  );

  try {
    const before = await getIntegrationAggregateSummary(integrationId);

    if (dryRun) {
      const rollbackToken = "__RESTATE_DRY_RUN_ROLLBACK__";
      let simulatedAfter = null;

      try {
        await prisma.$transaction(
          async (tx) => {
            await rebuildMrrLedger(integrationId, {
              dbClient: tx,
            });
            simulatedAfter = await getIntegrationAggregateSummary(
              integrationId,
              tx
            );

            throw new Error(rollbackToken);
          },
          {
            maxWait: 10000,
            timeout: 600000,
          }
        );
      } catch (error) {
        if (error.message !== rollbackToken) {
          throw error;
        }
      }

      await withDbRetry("complete restate dry-run sync job", () =>
        prisma.syncJob.update({
          where: { id: syncJob.id },
          data: {
            status: "completed",
            endedAt: new Date(),
            resultJson: {
              summary: simulatedAfter,
            },
          },
        })
      );

      await withDbRetry("restore integration sync status after dry-run", () =>
        prisma.integration.update({
          where: { id: integrationId },
          data: {
            lastSyncStatus: integration.lastSyncStatus || "success",
            lastSyncAt: integration.lastSyncAt,
          },
        })
      );

      return {
        dryRun: true,
        before,
        after: simulatedAfter,
      };
    }

    // Ensure local Stripe data is refreshed before restating movements.
    await progressTracker.startStep("products");
    const productCount = await syncProducts(integrationId, integration.accessToken, {
      onProgress: (count) => progressTracker.updateCount("products", count),
    });
    await progressTracker.completeStep("products", productCount);

    await progressTracker.startStep("prices");
    const priceCount = await syncPrices(integrationId, integration.accessToken, {
      onProgress: (count) => progressTracker.updateCount("prices", count),
    });
    await progressTracker.completeStep("prices", priceCount);

    await progressTracker.startStep("customers");
    const customerCount = await syncCustomers(
      integrationId,
      integration.accessToken,
      {
        onProgress: (count) => progressTracker.updateCount("customers", count),
      }
    );
    await progressTracker.completeStep("customers", customerCount);

    await prisma.subscriptionStatusHistory.deleteMany({ where: { integrationId } });
    await progressTracker.startStep("subscriptions");
    const subscriptionCount = await syncSubscriptions(
      integrationId,
      integration.accessToken,
      {
        onProgress: (count) =>
          progressTracker.updateCount("subscriptions", count),
      }
    );
    await progressTracker.completeStep("subscriptions", subscriptionCount);

    await progressTracker.startStep("invoices");
    const invoiceCount = await syncInvoices(integrationId, integration.accessToken, {
      onProgress: (count) => progressTracker.updateCount("invoices", count),
      reportEvery: 10,
    });
    await progressTracker.completeStep("invoices", invoiceCount);

    await progressTracker.startStep("charges");
    const chargeCount = await syncCharges(integrationId, integration.accessToken, {
      onProgress: (count) => progressTracker.updateCount("charges", count),
      reportEvery: 10,
    });
    await progressTracker.completeStep("charges", chargeCount);

    await prisma.mrrMovement.deleteMany({ where: { integrationId } });
    await prisma.dailySnapshot.deleteMany({ where: { integrationId } });
    await prisma.planDailySnapshot.deleteMany({ where: { integrationId } });

    await progressTracker.startStep("invoice_movements");
    const ledgerResult = await rebuildMrrLedger(integrationId);
    const movementCount =
      ledgerResult.newCount +
      ledgerResult.reactivationCount +
      ledgerResult.expansionCount +
      ledgerResult.contractionCount;
    progressTracker.updateCount("invoice_movements", ledgerResult.totalMovements);
    await progressTracker.completeStep("invoice_movements", movementCount);

    await progressTracker.startStep("churn_completion");
    const churnCount = ledgerResult.churnCount;
    progressTracker.updateCount("churn_completion", churnCount);
    await progressTracker.completeStep("churn_completion", churnCount);

    await progressTracker.startStep("snapshots");
    const snapshotResult = await metrics.recalculateHistory(integrationId, {
      fullHistory: true,
      onProgress: ({ daysProcessed }) =>
        progressTracker.updateCount("snapshots", daysProcessed),
    });
    await progressTracker.completeStep("snapshots", snapshotResult.daysProcessed);
    await refreshSyncCursorFromData(integrationId);

    const after = await getIntegrationAggregateSummary(integrationId);
    const rebuiltSummary = {
      products: productCount,
      prices: priceCount,
      customers: customerCount,
      subscriptions: subscriptionCount,
      invoices: invoiceCount,
      invoiceMovements: movementCount,
      churnMovements: churnCount,
      charges: chargeCount,
      snapshots: snapshotResult.daysProcessed,
    };
    await progressTracker.finalize(rebuiltSummary);

    await withDbRetry("complete restate sync job", () =>
      prisma.syncJob.update({
        where: { id: syncJob.id },
        data: {
          status: "completed",
          endedAt: new Date(),
          chargesProcessed: chargeCount,
          subscriptionsProcessed: subscriptionCount,
          customersProcessed: customerCount,
        },
      })
    );

    await withDbRetry("set integration success after restate", () =>
      prisma.integration.update({
        where: { id: integrationId },
        data: { lastSyncStatus: "success", lastSyncAt: new Date() },
      })
    );

    return {
      dryRun: false,
      before,
      after,
      rebuilt: {
        invoiceMovements: movementCount,
        churnMovements: churnCount,
      },
    };
  } catch (error) {
    await progressTracker.fail(error);
    try {
      await withDbRetry("mark restate sync job failed", () =>
        prisma.syncJob.update({
          where: { id: syncJob.id },
          data: {
            status: "failed",
            endedAt: new Date(),
            error: error.message,
          },
        })
      );
    } catch (jobError) {
      console.error(
        `[Backfill] Failed to mark restate sync job ${syncJob.id} as failed:`,
        jobError
      );
    }

    try {
      await withDbRetry("mark integration failed after restate error", () =>
        prisma.integration.update({
          where: { id: integrationId },
          data: { lastSyncStatus: "failed" },
        })
      );
    } catch (integrationStatusError) {
      console.error(
        `[Backfill] Failed to mark integration ${integrationId} as failed after restate error:`,
        integrationStatusError
      );
    }

    throw error;
  }
}

async function getRestateStatus(integrationId) {
  const latestRestateJob = await prisma.syncJob.findFirst({
    where: { integrationId, type: "restate" },
    orderBy: { startedAt: "desc" },
  });

  return latestRestateJob;
}

module.exports = {
  startBackfill,
  startRestate,
  getRestateStatus,
  calculateMrr,
  isActiveMrrStatus,
  calculateInvoiceMrr,
  syncInvoices,
  createMovementsFromInvoices,
  createChurnMovements,
  createMissingNewMovements,
  inferMovementsFromInvoices, // Deprecated, use createMovementsFromInvoices
};
