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
 * Includes past_due as these subscriptions are still technically active
 * and may recover (optimistic approach)
 */
function isActiveMrrStatus(status) {
  return ["active", "trialing", "past_due"].includes(status);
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
    if (!price?.recurring) continue;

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
      invoices: 0,
      invoiceMovements: 0,
      churnMovements: 0,
      missingNewMovements: 0,
      charges: 0,
    };

    // ============================================================
    // PHASE 1: Reference Data (no movements)
    // ============================================================

    // 1. Sync Products first (needed for plan hierarchy)
    console.log("[Backfill] Step 1/8: Syncing products...");
    stats.products = await syncProducts(integrationId, accessToken);

    // 2. Sync Prices (links products to subscriptions)
    console.log("[Backfill] Step 2/8: Syncing prices...");
    stats.prices = await syncPrices(integrationId, accessToken);

    // 3. Sync Customers (needed for foreign keys)
    console.log("[Backfill] Step 3/8: Syncing customers...");
    stats.customers = await syncCustomers(integrationId, accessToken);

    // 4. Sync Subscriptions (DATA ONLY - no movements!)
    // Movements are created from invoices in the next phase
    console.log("[Backfill] Step 4/8: Syncing subscriptions (data only)...");
    stats.subscriptions = await syncSubscriptions(integrationId, accessToken);

    // ============================================================
    // PHASE 2: Invoice Data Collection
    // ============================================================

    // 5. Sync Invoices WITH line items (for plan-based tracking)
    console.log("[Backfill] Step 5/8: Syncing invoices with line items...");
    stats.invoices = await syncInvoices(integrationId, accessToken);

    // ============================================================
    // PHASE 3: Movement Creation (single source of truth)
    // ============================================================

    // 6. Create CHURN movements for subscriptions that ended
    // Must run BEFORE createMovementsFromInvoices so that reactivations
    // (customer churned then got a new subscription) are detected correctly
    console.log("[Backfill] Step 6/9: Creating CHURN movements...");
    stats.churnMovements = await createChurnMovements(integrationId);

    // 7. Create MRR movements from invoices
    // This is the PRIMARY source of movements: NEW, EXPANSION, CONTRACTION
    // Uses line items for accurate previousPriceId/newPriceId tracking
    // With CHURN already created, determineMovementType correctly returns
    // REACTIVATION instead of NEW for returning customers
    console.log("[Backfill] Step 7/9: Creating MRR movements from invoices...");
    stats.invoiceMovements = await createMovementsFromInvoices(integrationId);

    // 8. Create NEW movements for active subs that have MRR but no movements
    // This catches subscriptions that never had a paid invoice (e.g., past_due)
    console.log("[Backfill] Step 8/9: Creating missing NEW movements...");
    stats.missingNewMovements = await createMissingNewMovements(integrationId);

    // ============================================================
    // PHASE 4: Revenue & Snapshots
    // ============================================================

    // 9. Sync Charges (actual revenue)
    console.log("[Backfill] Step 9/9: Syncing charges...");
    stats.charges = await syncCharges(integrationId, accessToken);

    // Calculate Historical Daily Snapshots from MrrMovements
    console.log("[Backfill] Calculating historical metrics from movements...");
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
      `[Backfill] Stats: ${stats.products} products, ${stats.prices} prices, ` +
        `${stats.customers} customers, ${stats.subscriptions} subscriptions, ` +
        `${stats.invoices} invoices, ${stats.invoiceMovements} invoice movements, ` +
        `${stats.churnMovements} churn movements, ${stats.missingNewMovements} missing NEW movements, ` +
        `${stats.charges} charges`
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

    for (const sub of subscriptions.data) {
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

      // Calculate MRR for this subscription (current state)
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

      // Upsert the subscription (DATA ONLY - no movements)
      await prisma.subscription.upsert({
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
          priceId: price?.id || null,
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
          priceId: price?.id || null,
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

      totalSynced++;
    }

    hasMore = subscriptions.has_more;
    if (hasMore && subscriptions.data.length > 0) {
      startingAfter = subscriptions.data[subscriptions.data.length - 1].id;
    }
  }

  console.log(`[Backfill] Synced ${totalSynced} subscriptions (data only)`);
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

      // Extract invoice data (can be null for one-time charges, string ID only, or expanded object)
      const invoice =
        typeof charge.invoice === "object" ? charge.invoice : null;

      // Get tax from invoice (if available)
      // Note: Tax is on the invoice level, not charge level in Stripe
      const tax = invoice?.tax || 0;

      // Extract subscription ID and billing period from invoice
      const subscriptionPlatformId = invoice?.subscription || null;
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
          select: { priceId: true },
        });
        priceId = syncedInvoice?.priceId || null;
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
          grossAmount: charge.amount,
          fee,
          netAmount,
          tax,
          refundedAmount: charge.amount_refunded || 0,
          description: charge.description,
          subscriptionPlatformId,
          periodStart,
          periodEnd,
          priceId, // Link to Price (from synced Invoice for historical accuracy)
        },
        create: {
          platformId: charge.id,
          integrationId,
          customerId,
          priceId, // Link to Price (from synced Invoice for historical accuracy)
          status: charge.status,
          grossAmount: charge.amount,
          fee,
          netAmount,
          tax,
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

/**
 * Sync all invoices from Stripe WITH line items
 *
 * WHY: Invoices contain billing_reason which tells us when subscriptions changed.
 * This enables detecting EXPANSION/CONTRACTION beyond Stripe's 30-day event window.
 *
 * We store:
 * - All paid invoices with subscription associations
 * - Pre-calculated MRR for quick comparison
 * - Line items with priceId for plan-based tracking
 *
 * KEY: Line items contain the actual price/plan information needed for
 * accurate previousPriceId/newPriceId tracking in MRR movements.
 */
async function syncInvoices(integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let totalInvoices = 0;
  let totalLineItems = 0;

  while (hasMore) {
    const invoices = await stripe.invoices.list(
      {
        limit: 100,
        starting_after: startingAfter,
        status: "paid",
        expand: ["data.lines.data.price", "data.subscription"],
      },
      { apiKey: accessToken }
    );

    for (const invoice of invoices.data) {
      // Skip invoices without subscriptions (one-time purchases)
      if (!invoice.subscription) continue;

      // Get subscription platform ID
      const subscriptionPlatformId =
        typeof invoice.subscription === "object"
          ? invoice.subscription.id
          : invoice.subscription;

      // Find local customer
      let customerId = null;
      if (invoice.customer) {
        const customerPlatformId =
          typeof invoice.customer === "object"
            ? invoice.customer.id
            : invoice.customer;

        const customer = await prisma.customer.findUnique({
          where: {
            platformId_integrationId: {
              platformId: customerPlatformId,
              integrationId,
            },
          },
        });
        customerId = customer?.id || null;
      }

      // Process line items and extract price info
      const { lineItemsData, primaryPriceId, calculatedMrr } =
        await processInvoiceLineItems(invoice, integrationId);

      // Upsert the invoice
      const dbInvoice = await prisma.invoice.upsert({
        where: {
          platformId_integrationId: {
            platformId: invoice.id,
            integrationId,
          },
        },
        update: {
          billingReason: invoice.billing_reason,
          subscriptionPlatformId,
          amountDue: invoice.amount_due || 0,
          amountPaid: invoice.amount_paid || 0,
          subtotal: invoice.subtotal || 0,
          total: invoice.total || 0,
          currency: invoice.currency,
          calculatedMrr,
          priceId: primaryPriceId, // Primary plan from line items
          status: invoice.status,
          paidAt: invoice.status_transitions?.paid_at
            ? new Date(invoice.status_transitions.paid_at * 1000)
            : null,
          periodStart: invoice.period_start
            ? new Date(invoice.period_start * 1000)
            : null,
          periodEnd: invoice.period_end
            ? new Date(invoice.period_end * 1000)
            : null,
        },
        create: {
          platformId: invoice.id,
          integrationId,
          customerId,
          billingReason: invoice.billing_reason,
          subscriptionPlatformId,
          amountDue: invoice.amount_due || 0,
          amountPaid: invoice.amount_paid || 0,
          subtotal: invoice.subtotal || 0,
          total: invoice.total || 0,
          currency: invoice.currency,
          calculatedMrr,
          priceId: primaryPriceId, // Primary plan from line items
          status: invoice.status,
          invoiceDate: invoice.period_start
            ? new Date(invoice.period_start * 1000)
            : new Date(invoice.created * 1000),
          paidAt: invoice.status_transitions?.paid_at
            ? new Date(invoice.status_transitions.paid_at * 1000)
            : null,
          periodStart: invoice.period_start
            ? new Date(invoice.period_start * 1000)
            : null,
          periodEnd: invoice.period_end
            ? new Date(invoice.period_end * 1000)
            : null,
          hostedInvoiceUrl: invoice.hosted_invoice_url,
          invoicePdf: invoice.invoice_pdf,
        },
      });

      // Create/update line items
      for (const lineItemData of lineItemsData) {
        await prisma.invoiceLineItem.upsert({
          where: {
            platformId_invoiceId: {
              platformId: lineItemData.platformId,
              invoiceId: dbInvoice.id,
            },
          },
          update: {
            priceId: lineItemData.priceId,
            pricePlatformId: lineItemData.pricePlatformId,
            unitAmount: lineItemData.unitAmount,
            quantity: lineItemData.quantity,
            interval: lineItemData.interval,
            intervalCount: lineItemData.intervalCount,
            isProration: lineItemData.isProration,
            isSubscription: lineItemData.isSubscription,
            calculatedMrr: lineItemData.calculatedMrr,
            amount: lineItemData.amount,
            description: lineItemData.description,
          },
          create: {
            platformId: lineItemData.platformId,
            invoiceId: dbInvoice.id,
            priceId: lineItemData.priceId,
            pricePlatformId: lineItemData.pricePlatformId,
            unitAmount: lineItemData.unitAmount,
            quantity: lineItemData.quantity,
            interval: lineItemData.interval,
            intervalCount: lineItemData.intervalCount,
            isProration: lineItemData.isProration,
            isSubscription: lineItemData.isSubscription,
            calculatedMrr: lineItemData.calculatedMrr,
            amount: lineItemData.amount,
            description: lineItemData.description,
          },
        });
        totalLineItems++;
      }

      totalInvoices++;
    }

    hasMore = invoices.has_more;
    if (hasMore && invoices.data.length > 0) {
      startingAfter = invoices.data[invoices.data.length - 1].id;
    }
  }

  console.log(
    `[Backfill] Synced ${totalInvoices} invoices with ${totalLineItems} line items`
  );
  return totalInvoices;
}

/**
 * Process invoice line items and extract price/plan information
 *
 * @param {Object} invoice - Stripe invoice object with lines expanded
 * @param {string} integrationId - Integration ID for price lookup
 * @returns {Object} { lineItemsData, primaryPriceId, calculatedMrr }
 */
async function processInvoiceLineItems(invoice, integrationId) {
  const lineItemsData = [];
  let primaryPriceId = null;
  let calculatedMrr = 0;

  if (!invoice.lines?.data) {
    return { lineItemsData, primaryPriceId, calculatedMrr };
  }

  for (const line of invoice.lines.data) {
    // Check if this is a subscription line item
    const subDetails = line.parent?.subscription_item_details;
    const isSubscription = !!subDetails;
    // For subscription_create invoices, prorations are semantically impossible
    // (there's nothing to prorate from on the first invoice)
    // This also handles incorrectly generated test data
    const rawProration = subDetails?.proration || false;
    const isProration =
      invoice.billing_reason === "subscription_create" ? false : rawProration;

    // Get price info
    const price = line.price;
    const pricePlatformId = price?.id || null;
    const unitAmount = price?.unit_amount || 0;
    const interval = price?.recurring?.interval || null;
    const intervalCount = price?.recurring?.interval_count || 1;
    const quantity = line.quantity || 1;

    // Find our local Price record
    let priceId = null;
    if (pricePlatformId) {
      const localPrice = await prisma.price.findUnique({
        where: {
          platformId_integrationId: {
            platformId: pricePlatformId,
            integrationId,
          },
        },
      });
      priceId = localPrice?.id || null;
    }

    // Calculate MRR for this line item (skip prorations)
    let lineItemMrr = 0;
    if (isSubscription && !isProration && price?.recurring) {
      lineItemMrr = calculateMrr(unitAmount, interval, intervalCount, quantity);
      calculatedMrr += lineItemMrr;

      // Set primary price from first non-proration subscription line item
      if (!primaryPriceId && priceId) {
        primaryPriceId = priceId;
      }
    }

    // Add to line items data
    lineItemsData.push({
      platformId: line.id,
      priceId,
      pricePlatformId,
      unitAmount,
      quantity,
      interval,
      intervalCount,
      isProration,
      isSubscription,
      calculatedMrr: lineItemMrr,
      amount: line.amount || 0,
      description: line.description || null,
    });
  }

  return { lineItemsData, primaryPriceId, calculatedMrr };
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
async function createMovementsFromInvoices(integrationId) {
  let totalMovements = 0;
  let newCount = 0;
  let changeCount = 0;

  // Get all invoices with their line items, grouped by subscription
  const invoices = await prisma.invoice.findMany({
    where: {
      integrationId,
      status: "paid",
      subscriptionPlatformId: { not: null },
    },
    include: {
      lineItems: {
        where: {
          isSubscription: true,
          isProration: false, // Only non-proration subscription items
        },
        orderBy: { calculatedMrr: "desc" }, // Primary price first
      },
    },
    orderBy: [{ subscriptionPlatformId: "asc" }, { invoiceDate: "asc" }],
  });

  // Group invoices by subscription
  const bySubscription = new Map();
  for (const invoice of invoices) {
    const subId = invoice.subscriptionPlatformId;
    if (!bySubscription.has(subId)) {
      bySubscription.set(subId, []);
    }
    bySubscription.get(subId).push(invoice);
  }

  console.log(
    `[Backfill] Processing ${bySubscription.size} subscriptions for MRR movements...`
  );

  // Process each subscription's invoices chronologically
  for (const [subscriptionPlatformId, subInvoices] of bySubscription) {
    // Find our local subscription
    const subscription = await prisma.subscription.findUnique({
      where: {
        platformId_integrationId: {
          platformId: subscriptionPlatformId,
          integrationId,
        },
      },
    });

    if (!subscription) {
      console.warn(
        `[Backfill] Subscription ${subscriptionPlatformId} not found, skipping invoices`
      );
      continue;
    }

    let previousInvoice = null;

    for (const invoice of subInvoices) {
      // Get priceId from line items (first non-proration subscription item)
      const currentPriceId = invoice.lineItems[0]?.priceId || invoice.priceId;
      const previousPriceId =
        previousInvoice?.lineItems[0]?.priceId || previousInvoice?.priceId;

      const currentMrr = invoice.calculatedMrr;
      const previousMrr = previousInvoice?.calculatedMrr || 0;

      // CASE 1: subscription_create with MRR (immediate payment, no trial)
      if (invoice.billingReason === "subscription_create" && currentMrr > 0) {
        await createMrrMovement({
          subscriptionId: subscription.id,
          integrationId,
          previousMrr: 0,
          newMrr: currentMrr,
          customerId: subscription.customerId,
          previousPriceId: null, // NEW: no previous price
          newPriceId: currentPriceId,
          date: invoice.invoiceDate || new Date(),
        });
        totalMovements++;
        newCount++;
      }
      // CASE 2: First invoice with MRR (after trial ended, or reactivation)
      // This handles subscriptions that started with a trial (subscription_create had MRR=0)
      // The createMrrMovement will detect if it's a REACTIVATION vs NEW based on customer history
      else if (previousMrr === 0 && currentMrr > 0) {
        await createMrrMovement({
          subscriptionId: subscription.id,
          integrationId,
          previousMrr: 0,
          newMrr: currentMrr,
          customerId: subscription.customerId,
          previousPriceId: null, // First real payment, no previous price
          newPriceId: currentPriceId,
          date: invoice.invoiceDate || new Date(),
        });
        totalMovements++;
        newCount++; // Will be NEW or REACTIVATION, both count as "new MRR"
      }
      // CASE 3: MRR changed between consecutive invoices (EXPANSION or CONTRACTION)
      // This catches:
      // - subscription_update (mid-cycle upgrade with proration)
      // - subscription_cycle with different MRR (upgrade scheduled for next cycle)
      else if (
        currentMrr !== previousMrr &&
        previousMrr > 0 &&
        currentMrr > 0
      ) {
        await createMrrMovement({
          subscriptionId: subscription.id,
          integrationId,
          previousMrr,
          newMrr: currentMrr,
          customerId: subscription.customerId,
          previousPriceId, // From previous invoice line items
          newPriceId: currentPriceId, // From current invoice line items
          date: invoice.invoiceDate || new Date(),
        });
        totalMovements++;
        changeCount++;
      }
      // CASE 4: subscription_cycle with same MRR = no movement (just renewal)

      previousInvoice = invoice;
    }
  }

  console.log(
    `[Backfill] Created ${totalMovements} MRR movements from invoices (${newCount} NEW, ${changeCount} EXPANSION/CONTRACTION)`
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
 * This handles:
 * 1. Subscriptions that ended but don't have a CHURN movement yet
 * 2. Subscriptions that had invoices (NEW movement created) but no CHURN
 * 3. Subscriptions that never had invoices (creates both NEW and CHURN)
 *
 * Must be called AFTER createMovementsFromInvoices() to avoid duplicates.
 *
 * @param {string} integrationId - Integration ID
 * @returns {Promise<number>} Number of churn movements created
 */
async function createChurnMovements(integrationId) {
  let totalChurns = 0;
  let totalNewForChurn = 0;

  // Find all subscriptions that are canceled or ended
  const churnedSubs = await prisma.subscription.findMany({
    where: {
      integrationId,
      OR: [{ status: "canceled" }, { endedAt: { not: null } }],
    },
    include: {
      customer: true,
      price: true,
    },
  });

  console.log(
    `[Backfill] Processing ${churnedSubs.length} churned subscriptions...`
  );

  for (const subscription of churnedSubs) {
    // Check if this subscription already has a CHURN movement
    const existingChurn = await prisma.mrrMovement.findFirst({
      where: {
        subscriptionId: subscription.id,
        type: "CHURN",
      },
    });

    if (existingChurn) {
      continue; // Already has a churn movement
    }

    // Get the last invoice for this subscription to determine the MRR and priceId
    const lastInvoice = await prisma.invoice.findFirst({
      where: {
        integrationId,
        subscriptionPlatformId: subscription.platformId,
        status: "paid",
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
      orderBy: { invoiceDate: "desc" },
    });

    // Check if this subscription has any movements at all (NEW, EXPANSION, etc.)
    const existingMovements = await prisma.mrrMovement.findFirst({
      where: {
        subscriptionId: subscription.id,
      },
      orderBy: { date: "desc" },
    });

    // Get priceId from last invoice line items, or fallback to subscription's priceId
    const priceId =
      lastInvoice?.lineItems[0]?.priceId ||
      lastInvoice?.priceId ||
      subscription.priceId;

    // Calculate the MRR that was lost
    // Use last invoice's MRR if available, otherwise calculate from subscription
    let churnedMrr = lastInvoice?.calculatedMrr || 0;
    if (churnedMrr === 0) {
      // Calculate from subscription data
      churnedMrr = calculateMrr(
        subscription.amount,
        subscription.interval,
        subscription.intervalCount,
        subscription.quantity
      );
    }

    // If no existing movements, we need to create a NEW movement first
    // This handles subscriptions that never had invoices
    if (!existingMovements && churnedMrr > 0) {
      const startDate = subscription.startedAt || subscription.createdAt;
      await createMrrMovement({
        subscriptionId: subscription.id,
        integrationId,
        previousMrr: 0,
        newMrr: churnedMrr,
        customerId: subscription.customerId,
        previousPriceId: null,
        newPriceId: priceId,
        date: startDate,
      });
      totalNewForChurn++;
    }

    // Determine the churn date
    const churnDate =
      subscription.endedAt || subscription.canceledAt || new Date();

    // Get the most recent MRR (from movements or calculated)
    const lastMovement = await prisma.mrrMovement.findFirst({
      where: {
        subscriptionId: subscription.id,
        newMrr: { gt: 0 }, // Find last movement where sub was active
      },
      orderBy: { date: "desc" },
    });
    const previousMrr = lastMovement?.newMrr || churnedMrr;
    const previousPriceId = lastMovement?.newPriceId || priceId;

    // Skip if no MRR to churn
    if (previousMrr === 0) {
      continue;
    }

    // Create the CHURN movement
    await createMrrMovement({
      subscriptionId: subscription.id,
      integrationId,
      previousMrr,
      newMrr: 0,
      customerId: subscription.customerId,
      previousPriceId, // The plan they churned from
      newPriceId: null, // CHURN: no new price
      churnReason: "voluntary", // Default to voluntary during backfill
      date: churnDate,
    });
    totalChurns++;
  }

  console.log(
    `[Backfill] Created ${totalChurns} CHURN movements (plus ${totalNewForChurn} NEW movements for subs without invoices)`
  );
  return totalChurns;
}

/**
 * Create NEW movements for active subscriptions that have MRR but no movements
 *
 * This catches edge cases where:
 * 1. Subscription was created but never had a PAID invoice (e.g., past_due status)
 * 2. Subscription was synced with MRR but invoice sync failed
 * 3. Test data or migrated data without proper invoice history
 *
 * Must run AFTER createMovementsFromInvoices() and createChurnMovements()
 *
 * @param {string} integrationId - Integration ID
 * @returns {Promise<number>} Number of NEW movements created
 */
async function createMissingNewMovements(integrationId) {
  let totalCreated = 0;

  // Find active subscriptions with MRR > 0 that have NO movements at all
  const subsWithoutMovements = await prisma.$queryRaw`
    SELECT s.id, s."platformId", s.status, s.mrr, s."customerId", s."priceId", 
           s."startedAt", s."createdAt"
    FROM "Subscription" s
    LEFT JOIN "MrrMovement" m ON m."subscriptionId" = s.id
    WHERE s."integrationId" = ${integrationId}
      AND s.mrr > 0
      AND s.status IN ('active', 'trialing', 'past_due')
      AND m.id IS NULL
  `;

  console.log(
    `[Backfill] Found ${subsWithoutMovements.length} active subscriptions without movements`
  );

  for (const sub of subsWithoutMovements) {
    // Use subscription start date or creation date for the movement
    const movementDate = sub.startedAt || sub.createdAt || new Date();

    await createMrrMovement({
      subscriptionId: sub.id,
      integrationId,
      previousMrr: 0,
      newMrr: Number(sub.mrr),
      customerId: sub.customerId,
      previousPriceId: null, // NEW: no previous price
      newPriceId: sub.priceId,
      date: movementDate,
    });

    console.log(
      `[Backfill] Created missing NEW movement for ${sub.platformId}: $${(
        Number(sub.mrr) / 100
      ).toFixed(2)}`
    );
    totalCreated++;
  }

  console.log(
    `[Backfill] Created ${totalCreated} missing NEW movements for active subscriptions`
  );
  return totalCreated;
}

module.exports = {
  startBackfill,
  calculateMrr,
  isActiveMrrStatus,
  calculateInvoiceMrr,
  syncInvoices,
  createMovementsFromInvoices,
  createChurnMovements,
  createMissingNewMovements,
  inferMovementsFromInvoices, // Deprecated, use createMovementsFromInvoices
};
