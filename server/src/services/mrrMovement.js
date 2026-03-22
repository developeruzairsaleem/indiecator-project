/**
 * MRR Movement Service
 *
 * Shared utility for creating and managing MRR movement records.
 * Used by backfill, webhooks, and daily sync to track all MRR changes.
 *
 * KEY CONCEPTS:
 * - NEW: First subscription for a customer who never had one before
 * - EXPANSION: Current MRR > Previous MRR (upgrade, more seats)
 * - CONTRACTION: Current MRR < Previous MRR (downgrade, fewer seats)
 * - CHURN: MRR goes to 0 (subscription ended)
 * - REACTIVATION: New MRR for a customer who previously churned
 * - BILLING_SUSPENDED: committed MRR removed because Stripe pause_collection keeps invoices as draft
 * - BILLING_RESUMED: committed MRR restored after billing suspension ends
 *
 * FEE CALCULATION:
 * - Stripe charges ~2.9% + 30¢ per transaction
 * - We estimate fees on MRR as 2.9% (simplified)
 * - When a charge is linked, we use the actual fee from that charge
 */

const prisma = require("../lib/prisma");
const { normalizeCurrency } = require("./currency");

// Default Stripe fee rate (2.9%)
const DEFAULT_FEE_RATE = 0.029;

/**
 * Classify a 0->positive transition with customer-level semantics:
 * REACTIVATION only if customer had prior churn and no active MRR afterward.
 */
async function classifyZeroToPositiveAtCustomerLevel({
  integrationId = null,
  customerId,
  effectiveDate = new Date(),
  dbClient = prisma,
}) {
  if (!customerId) {
    return "NEW";
  }

  const scopedWhere = integrationId ? { integrationId } : {};

  const priorChurn = await dbClient.mrrMovement.findFirst({
    where: {
      ...scopedWhere,
      subscription: { customerId },
      type: "CHURN",
      date: { lte: effectiveDate },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });

  if (!priorChurn) {
    return "NEW";
  }

  const positiveAfterChurn = await dbClient.mrrMovement.findFirst({
    where: {
      ...scopedWhere,
      subscription: { customerId },
      date: {
        gt: priorChurn.date,
        lt: effectiveDate,
      },
      newMrr: { gt: 0 },
    },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });

  return positiveAfterChurn ? "NEW" : "REACTIVATION";
}

/**
 * Determine the type of MRR movement based on before/after values
 * and customer history (for reactivation detection)
 *
 * @param {number} previousMrr - MRR before the change
 * @param {number} newMrr - MRR after the change
 * @param {string} customerId - Customer ID (for reactivation check)
 * @param {Object} [options]
 * @param {string|null} [options.subscriptionId]
 * @param {Date} [options.effectiveDate]
 * @returns {Promise<string|null>} Movement type or null if no change
 */
async function determineMovementType(
  previousMrr,
  newMrr,
  customerId,
  options = {}
) {
  const {
    subscriptionId = null,
    integrationId = null,
    effectiveDate = new Date(),
    dbClient = prisma,
  } = options;

  // No change in MRR
  if (previousMrr === newMrr) {
    return null;
  }

  // Going from 0 to positive MRR
  if (previousMrr === 0 && newMrr > 0) {
    let resolvedCustomerId = customerId;

    if (!resolvedCustomerId && subscriptionId) {
      const subscription = await dbClient.subscription.findUnique({
        where: { id: subscriptionId },
        select: { customerId: true },
      });
      resolvedCustomerId = subscription?.customerId || null;
    }

    return classifyZeroToPositiveAtCustomerLevel({
      integrationId,
      customerId: resolvedCustomerId,
      effectiveDate,
      dbClient,
    });
  }

  // Going from positive MRR to 0 = CHURN
  if (previousMrr > 0 && newMrr === 0) {
    return "CHURN";
  }

  // MRR increased = EXPANSION
  if (newMrr > previousMrr) {
    return "EXPANSION";
  }

  // MRR decreased but not to 0 = CONTRACTION
  if (newMrr < previousMrr) {
    return "CONTRACTION";
  }

  return null;
}

/**
 * Calculate estimated fee for an MRR amount
 *
 * @param {number} amount - MRR amount in cents
 * @param {number} feeRate - Fee rate (default 0.029 for 2.9%)
 * @returns {number} Estimated fee in cents
 */
function calculateEstimatedFee(amount, feeRate = DEFAULT_FEE_RATE) {
  return Math.round(Math.abs(amount) * feeRate);
}

/**
 * Get the actual fee rate from a charge
 *
 * @param {string} chargeId - Charge ID
 * @returns {Promise<{fee: number, feeRate: number}|null>} Actual fee data or null
 */
async function getActualFeeFromCharge(chargeId, dbClient = prisma) {
  if (!chargeId) return null;

  const charge = await dbClient.charge.findUnique({
    where: { id: chargeId },
    select: { fee: true, grossAmount: true },
  });

  if (!charge || charge.grossAmount === 0) return null;

  return {
    fee: charge.fee,
    feeRate: charge.fee / charge.grossAmount,
  };
}

/**
 * Get a human-readable reason for the movement
 *
 * @param {string} type - Movement type
 * @param {string} churnReason - Churn reason (if applicable)
 * @returns {string} Reason text
 */
function getReasonText(type, churnReason = null) {
  switch (type) {
    case "NEW":
      return "New subscription";
    case "EXPANSION":
      return "Subscription upgrade";
    case "CONTRACTION":
      return "Subscription downgrade";
    case "CHURN":
      if (churnReason === "payment_failed") {
        return "Payment failed - involuntary churn";
      }
      if (churnReason === "involuntary_unpaid") {
        return "Subscription became unpaid - involuntary churn";
      }
      if (churnReason === "card_expired") {
        return "Card expired - involuntary churn";
      }
      return "Subscription canceled";
    case "REACTIVATION":
      return "Customer reactivated";
    case "BILLING_SUSPENDED":
      return "Billing suspended (keep_as_draft)";
    case "BILLING_RESUMED":
      return "Billing resumed";
    default:
      return "MRR change";
  }
}

/**
 * Create an MRR movement record with proper categorization and fee calculation
 *
 * @param {Object} params
 * @param {string} params.subscriptionId - Our subscription ID
 * @param {string} params.integrationId - Integration ID
 * @param {number} params.previousMrr - MRR before change
 * @param {number} params.newMrr - MRR after change
 * @param {string} params.customerId - Customer ID (for reactivation check)
 * @param {string} [params.previousPriceId] - Price ID before the change (where they came FROM)
 * @param {string} [params.newPriceId] - Price ID after the change (where they moved TO)
 * @param {string} [params.chargeId] - Charge ID (optional, for real fee)
 * @param {string} [params.churnReason] - For churn: "voluntary" or "payment_failed"
 * @param {string|null} [params.currency] - Native currency for this movement
 * @param {Date} [params.date] - When movement occurred (defaults to now)
 * @param {string|null} [params.type] - Optional explicit movement type
 * @param {string} [params.source] - invoice | event_churn
 * @param {string|null} [params.sourcePlatformId] - invoice/event platform id
 * @param {string|null} [params.dedupeKey] - deterministic idempotency key
 * @param {Date} [params.detectedAt] - processing timestamp
 * @param {number|null} [params.amountOverride] - explicit movement delta, used for customer-level classification
 * @param {string|null} [params.reasonOverride] - explicit reason text
 * @returns {Promise<Object|null>} Created MrrMovement or null if no change
 */
async function createMrrMovement(params) {
  const {
    subscriptionId,
    integrationId,
    previousMrr,
    newMrr,
    customerId,
    previousPriceId = null,
    newPriceId = null,
    chargeId = null,
    churnReason = null,
    currency = null,
    date = new Date(),
    type: providedType = null,
    source = "invoice",
    sourcePlatformId = null,
    dedupeKey = null,
    detectedAt = new Date(),
    amountOverride = null,
    reasonOverride = null,
    dbClient = prisma,
  } = params;

  // Deterministic idempotency: if we have a dedupe key, use it first.
  if (dedupeKey) {
    const existingByDedupe = await dbClient.mrrMovement.findUnique({
      where: { dedupeKey },
    });
    if (existingByDedupe) {
      return existingByDedupe;
    }
  }

  // Determine movement type unless explicitly provided by caller.
  const type =
    providedType ||
    (await determineMovementType(previousMrr, newMrr, customerId, {
      subscriptionId,
      integrationId,
      effectiveDate: date,
      dbClient,
    }));

  // If no change, don't create a record
  if (!type) {
    return null;
  }

  // Idempotency check: prevent duplicate movements
  // For NEW movements: a subscription should only ever have ONE NEW movement
  // For other types: check within a 1-minute window to allow legitimate multiple changes
  let existingMovement;

  if (!dedupeKey) {
    if (type === "NEW") {
      // Strict check: only one NEW movement per subscription ever
      existingMovement = await dbClient.mrrMovement.findFirst({
        where: {
          subscriptionId,
          type: "NEW",
        },
      });
    } else {
      // Time-window check for legacy callers without deterministic dedupe keys.
      existingMovement = await dbClient.mrrMovement.findFirst({
        where: {
          subscriptionId,
          type,
          date: {
            gte: new Date(date.getTime() - 60000), // Within 1 minute before
            lte: new Date(date.getTime() + 60000), // Within 1 minute after
          },
        },
      });
    }
  }

  if (existingMovement) {
    console.log(
      `[MrrMovement] Duplicate ${type} movement detected for subscription ${subscriptionId}, skipping`
    );
    return existingMovement;
  }

  // Calculate amount (positive for gains, negative for losses)
  const amount =
    typeof amountOverride === "number" ? amountOverride : newMrr - previousMrr;

  // Calculate fees
  let estimatedFeeRate = DEFAULT_FEE_RATE;
  let estimatedFee = calculateEstimatedFee(amount, estimatedFeeRate);

  // Try to get actual fee from linked charge
  const actualFeeData = await getActualFeeFromCharge(chargeId, dbClient);
  if (actualFeeData) {
    // Pro-rate the fee based on MRR vs charge amount
    estimatedFeeRate = actualFeeData.feeRate;
    estimatedFee = Math.round(Math.abs(amount) * actualFeeData.feeRate);
  }

  // Calculate net amount (take-home)
  // For positive amounts (NEW, EXPANSION, REACTIVATION): net = amount - fee
  // For negative amounts (CHURN, CONTRACTION): net = amount + fee (less negative)
  const netAmount = amount > 0 ? amount - estimatedFee : amount + estimatedFee;

  // Get reason text
  const reason = reasonOverride || getReasonText(type, churnReason);

  // Determine price IDs based on movement type:
  // - NEW: previousPriceId=null (no prior plan), newPriceId=the new plan
  // - EXPANSION/CONTRACTION: both prices set (from old plan to new plan)
  // - CHURN: previousPriceId=the plan they left, newPriceId=null (no new plan)
  // - REACTIVATION: previousPriceId=null (was churned), newPriceId=the new plan
  const finalPreviousPriceId =
    type === "NEW" || type === "REACTIVATION" ? null : previousPriceId;
  const finalNewPriceId = type === "CHURN" ? null : newPriceId;

  // Create the movement record
  // Wrapped in try-catch to handle unique constraint violations (race conditions)
  try {
    let resolvedCurrency = currency ? normalizeCurrency(currency) : null;
    if (!resolvedCurrency && subscriptionId) {
      const subscriptionCurrency = await dbClient.subscription.findUnique({
        where: { id: subscriptionId },
        select: { currency: true },
      });
      resolvedCurrency = normalizeCurrency(subscriptionCurrency?.currency, "USD");
    }

    const movement = await dbClient.mrrMovement.create({
      data: {
        date,
        currency: resolvedCurrency || "USD",
        type,
        amount,
        estimatedFeeRate,
        estimatedFee,
        netAmount,
        previousMrr,
        newMrr,
        reason,
        churnReason: type === "CHURN" ? churnReason || "voluntary" : null,
        subscriptionId,
        integrationId,
        chargeId,
        previousPriceId: finalPreviousPriceId,
        newPriceId: finalNewPriceId,
        source,
        sourcePlatformId,
        dedupeKey,
        detectedAt,
      },
    });

    console.log(
      `[MrrMovement] Created ${type} movement: $${(
        Math.abs(amount) / 100
      ).toFixed(2)} (net: $${(Math.abs(netAmount) / 100).toFixed(2)})`
    );

    return movement;
  } catch (error) {
    // If unique constraint violation (P2002), return existing movement
    if (error.code === "P2002") {
      if (dedupeKey) {
        const existingByDedupe = await dbClient.mrrMovement.findUnique({
          where: { dedupeKey },
        });
        if (existingByDedupe) return existingByDedupe;
      }

      if (type === "NEW") {
        console.log(
          `[MrrMovement] Caught race condition: NEW movement already exists for subscription ${subscriptionId}`
        );
        const existingNew = await dbClient.mrrMovement.findFirst({
          where: { subscriptionId, type: "NEW" },
        });
        if (existingNew) return existingNew;
      }
    }
    // Re-throw other errors
    throw error;
  }
}

/**
 * Update an existing movement with actual fee data from a charge
 *
 * @param {string} movementId - Movement ID
 * @param {string} chargeId - Charge ID
 * @returns {Promise<Object|null>} Updated movement or null
 */
async function linkMovementToCharge(movementId, chargeId) {
  const actualFeeData = await getActualFeeFromCharge(chargeId);
  if (!actualFeeData) return null;

  const movement = await prisma.mrrMovement.findUnique({
    where: { id: movementId },
  });

  if (!movement) return null;

  const estimatedFee = Math.round(
    Math.abs(movement.amount) * actualFeeData.feeRate
  );
  const netAmount =
    movement.amount > 0
      ? movement.amount - estimatedFee
      : movement.amount + estimatedFee;

  return prisma.mrrMovement.update({
    where: { id: movementId },
    data: {
      chargeId,
      estimatedFeeRate: actualFeeData.feeRate,
      estimatedFee,
      netAmount,
    },
  });
}

/**
 * Aggregate MRR movements for a specific date range
 * Used for calculating daily snapshot values
 *
 * @param {string} integrationId - Integration ID
 * @param {Date} startDate - Start of date range
 * @param {Date} endDate - End of date range
 * @returns {Promise<Object>} Aggregated movement totals
 */
async function aggregateMovements(integrationId, startDate, endDate) {
  const movements = await prisma.mrrMovement.groupBy({
    by: ["type"],
    where: {
      integrationId,
      date: {
        gte: startDate,
        lte: endDate,
      },
    },
    _sum: {
      amount: true,
      netAmount: true,
    },
    _count: {
      id: true,
    },
  });

  const getMovement = (type) => movements.find((m) => m.type === type);

  return {
    // Gross amounts
    newMrr: getMovement("NEW")?._sum.amount || 0,
    expansionMrr: getMovement("EXPANSION")?._sum.amount || 0,
    contractionMrr: Math.abs(getMovement("CONTRACTION")?._sum.amount || 0),
    churnedMrr: Math.abs(getMovement("CHURN")?._sum.amount || 0),
    reactivationMrr: getMovement("REACTIVATION")?._sum.amount || 0,
    billingSuspendedMrr: Math.abs(getMovement("BILLING_SUSPENDED")?._sum.amount || 0),
    billingResumedMrr: getMovement("BILLING_RESUMED")?._sum.amount || 0,

    // Net amounts (after fees)
    newMrrNet: getMovement("NEW")?._sum.netAmount || 0,
    expansionMrrNet: getMovement("EXPANSION")?._sum.netAmount || 0,
    contractionMrrNet: Math.abs(
      getMovement("CONTRACTION")?._sum.netAmount || 0
    ),
    churnedMrrNet: Math.abs(getMovement("CHURN")?._sum.netAmount || 0),
    reactivationMrrNet: getMovement("REACTIVATION")?._sum.netAmount || 0,
    billingSuspendedMrrNet: Math.abs(
      getMovement("BILLING_SUSPENDED")?._sum.netAmount || 0
    ),
    billingResumedMrrNet: getMovement("BILLING_RESUMED")?._sum.netAmount || 0,

    // Counts
    newCount: getMovement("NEW")?._count.id || 0,
    expansionCount: getMovement("EXPANSION")?._count.id || 0,
    contractionCount: getMovement("CONTRACTION")?._count.id || 0,
    churnCount: getMovement("CHURN")?._count.id || 0,
    reactivationCount: getMovement("REACTIVATION")?._count.id || 0,
    billingSuspendedCount: getMovement("BILLING_SUSPENDED")?._count.id || 0,
    billingResumedCount: getMovement("BILLING_RESUMED")?._count.id || 0,
  };
}

async function aggregateMovementsByCurrency(integrationId, startDate, endDate) {
  const movements = await prisma.mrrMovement.groupBy({
    by: ["currency", "type"],
    where: {
      integrationId,
      date: {
        gte: startDate,
        lte: endDate,
      },
    },
    _sum: {
      amount: true,
      netAmount: true,
    },
    _count: {
      id: true,
    },
  });

  const byCurrency = new Map();

  for (const row of movements) {
    const currency = normalizeCurrency(row.currency, "USD");
    if (!byCurrency.has(currency)) {
      byCurrency.set(currency, {
        currency,
        newMrr: 0,
        expansionMrr: 0,
        contractionMrr: 0,
        churnedMrr: 0,
        reactivationMrr: 0,
        billingSuspendedMrr: 0,
        billingResumedMrr: 0,
        newMrrNet: 0,
        expansionMrrNet: 0,
        contractionMrrNet: 0,
        churnedMrrNet: 0,
        reactivationMrrNet: 0,
        billingSuspendedMrrNet: 0,
        billingResumedMrrNet: 0,
        newCount: 0,
        expansionCount: 0,
        contractionCount: 0,
        churnCount: 0,
        reactivationCount: 0,
        billingSuspendedCount: 0,
        billingResumedCount: 0,
      });
    }

    const bucket = byCurrency.get(currency);
    switch (row.type) {
      case "NEW":
        bucket.newMrr += row._sum.amount || 0;
        bucket.newMrrNet += row._sum.netAmount || 0;
        bucket.newCount += row._count.id || 0;
        break;
      case "EXPANSION":
        bucket.expansionMrr += row._sum.amount || 0;
        bucket.expansionMrrNet += row._sum.netAmount || 0;
        bucket.expansionCount += row._count.id || 0;
        break;
      case "CONTRACTION":
        bucket.contractionMrr += Math.abs(row._sum.amount || 0);
        bucket.contractionMrrNet += Math.abs(row._sum.netAmount || 0);
        bucket.contractionCount += row._count.id || 0;
        break;
      case "CHURN":
        bucket.churnedMrr += Math.abs(row._sum.amount || 0);
        bucket.churnedMrrNet += Math.abs(row._sum.netAmount || 0);
        bucket.churnCount += row._count.id || 0;
        break;
      case "REACTIVATION":
        bucket.reactivationMrr += row._sum.amount || 0;
        bucket.reactivationMrrNet += row._sum.netAmount || 0;
        bucket.reactivationCount += row._count.id || 0;
        break;
      case "BILLING_SUSPENDED":
        bucket.billingSuspendedMrr += Math.abs(row._sum.amount || 0);
        bucket.billingSuspendedMrrNet += Math.abs(row._sum.netAmount || 0);
        bucket.billingSuspendedCount += row._count.id || 0;
        break;
      case "BILLING_RESUMED":
        bucket.billingResumedMrr += row._sum.amount || 0;
        bucket.billingResumedMrrNet += row._sum.netAmount || 0;
        bucket.billingResumedCount += row._count.id || 0;
        break;
      default:
        break;
    }
  }

  return Array.from(byCurrency.values());
}

/**
 * Get churn breakdown by reason for a date range
 *
 * @param {string} integrationId - Integration ID
 * @param {Date} startDate - Start of date range
 * @param {Date} endDate - End of date range
 * @returns {Promise<Object>} Churn breakdown by reason
 */
async function getChurnBreakdown(integrationId, startDate, endDate) {
  const churns = await prisma.mrrMovement.groupBy({
    by: ["churnReason"],
    where: {
      integrationId,
      type: "CHURN",
      date: {
        gte: startDate,
        lte: endDate,
      },
    },
    _sum: {
      amount: true,
      netAmount: true,
    },
    _count: {
      id: true,
    },
  });

  const getChurn = (reason) => churns.find((c) => c.churnReason === reason);

  return {
    voluntary: {
      amount: Math.abs(getChurn("voluntary")?._sum.amount || 0),
      netAmount: Math.abs(getChurn("voluntary")?._sum.netAmount || 0),
      count: getChurn("voluntary")?._count.id || 0,
    },
    paymentFailed: {
      amount: Math.abs(getChurn("payment_failed")?._sum.amount || 0),
      netAmount: Math.abs(getChurn("payment_failed")?._sum.netAmount || 0),
      count: getChurn("payment_failed")?._count.id || 0,
    },
    involuntaryUnpaid: {
      amount: Math.abs(getChurn("involuntary_unpaid")?._sum.amount || 0),
      netAmount: Math.abs(getChurn("involuntary_unpaid")?._sum.netAmount || 0),
      count: getChurn("involuntary_unpaid")?._count.id || 0,
    },
    cardExpired: {
      amount: Math.abs(getChurn("card_expired")?._sum.amount || 0),
      netAmount: Math.abs(getChurn("card_expired")?._sum.netAmount || 0),
      count: getChurn("card_expired")?._count.id || 0,
    },
  };
}

/**
 * Aggregate MRR movements by price for a specific date range
 * Used for plan-level daily snapshots
 *
 * Movement attribution:
 * - NEW/REACTIVATION: attribute to newPriceId (the plan they joined)
 * - CHURN: attribute to previousPriceId (the plan they left)
 * - EXPANSION/CONTRACTION: attribute loss to previousPriceId, gain to newPriceId
 *
 * @param {string} integrationId - Integration ID
 * @param {Date} startDate - Start of date range
 * @param {Date} endDate - End of date range
 * @returns {Promise<Object>} Map of priceId -> aggregated movement totals
 */
async function aggregateMovementsByPrice(integrationId, startDate, endDate) {
  // Get all movements in the date range with price info
  const movements = await prisma.mrrMovement.findMany({
    where: {
      integrationId,
      date: {
        gte: startDate,
        lte: endDate,
      },
    },
    select: {
      type: true,
      amount: true,
      netAmount: true,
      previousMrr: true,
      newMrr: true,
      previousPriceId: true,
      newPriceId: true,
    },
  });

  // Build per-price aggregations
  const byPrice = {};

  const ensurePrice = (priceId) => {
    if (!priceId) return;
    if (!byPrice[priceId]) {
      byPrice[priceId] = {
        // Gains (positive impact on this price's MRR)
        newMrr: 0,
        expansionMrr: 0,
        reactivationMrr: 0,
        billingSuspendedMrr: 0,
        billingResumedMrr: 0,
        // Losses (negative impact on this price's MRR)
        contractionMrr: 0,
        churnedMrr: 0,
        // Net amounts (after fees)
        newMrrNet: 0,
        expansionMrrNet: 0,
        reactivationMrrNet: 0,
        billingSuspendedMrrNet: 0,
        billingResumedMrrNet: 0,
        contractionMrrNet: 0,
        churnedMrrNet: 0,
        // Counts
        newCount: 0,
        expansionCount: 0,
        reactivationCount: 0,
        billingSuspendedCount: 0,
        billingResumedCount: 0,
        contractionCount: 0,
        churnCount: 0,
      };
    }
  };

  for (const m of movements) {
    switch (m.type) {
      case "NEW":
        // New subscription: attribute to the plan they joined
        if (m.newPriceId) {
          ensurePrice(m.newPriceId);
          byPrice[m.newPriceId].newMrr += m.amount;
          byPrice[m.newPriceId].newMrrNet += m.netAmount;
          byPrice[m.newPriceId].newCount += 1;
        }
        break;

      case "REACTIVATION":
        // Reactivation: attribute to the plan they joined
        if (m.newPriceId) {
          ensurePrice(m.newPriceId);
          byPrice[m.newPriceId].reactivationMrr += m.amount;
          byPrice[m.newPriceId].reactivationMrrNet += m.netAmount;
          byPrice[m.newPriceId].reactivationCount += 1;
        }
        break;

      case "BILLING_SUSPENDED":
        if (m.previousPriceId) {
          ensurePrice(m.previousPriceId);
          byPrice[m.previousPriceId].billingSuspendedMrr += Math.abs(m.amount);
          byPrice[m.previousPriceId].billingSuspendedMrrNet += Math.abs(m.netAmount);
          byPrice[m.previousPriceId].billingSuspendedCount += 1;
        }
        break;

      case "BILLING_RESUMED":
        if (m.newPriceId) {
          ensurePrice(m.newPriceId);
          byPrice[m.newPriceId].billingResumedMrr += m.amount;
          byPrice[m.newPriceId].billingResumedMrrNet += m.netAmount;
          byPrice[m.newPriceId].billingResumedCount += 1;
        }
        break;

      case "CHURN":
        // Churn: attribute to the plan they left
        if (m.previousPriceId) {
          ensurePrice(m.previousPriceId);
          byPrice[m.previousPriceId].churnedMrr += Math.abs(m.amount);
          byPrice[m.previousPriceId].churnedMrrNet += Math.abs(m.netAmount);
          byPrice[m.previousPriceId].churnCount += 1;
        }
        break;

      case "EXPANSION":
        // Expansion: previousPrice loses MRR, newPrice gains MRR
        // The movement amount is positive (newMrr - previousMrr)
        if (m.previousPriceId) {
          ensurePrice(m.previousPriceId);
          // Previous price "loses" this customer's MRR (contraction from its perspective)
          byPrice[m.previousPriceId].contractionMrr += m.previousMrr;
          byPrice[m.previousPriceId].contractionCount += 1;
        }
        if (m.newPriceId) {
          ensurePrice(m.newPriceId);
          // New price "gains" this customer's MRR (expansion to its perspective)
          byPrice[m.newPriceId].expansionMrr += m.newMrr;
          byPrice[m.newPriceId].expansionCount += 1;
        }
        break;

      case "CONTRACTION":
        // Contraction: previousPrice loses MRR, newPrice gains MRR
        // The movement amount is negative (newMrr - previousMrr)
        if (m.previousPriceId) {
          ensurePrice(m.previousPriceId);
          // Previous price "loses" this customer's MRR
          byPrice[m.previousPriceId].contractionMrr += m.previousMrr;
          byPrice[m.previousPriceId].contractionCount += 1;
        }
        if (m.newPriceId) {
          ensurePrice(m.newPriceId);
          // New price "gains" this customer's MRR (but at lower amount)
          byPrice[m.newPriceId].expansionMrr += m.newMrr;
          byPrice[m.newPriceId].expansionCount += 1;
        }
        break;
    }
  }

  return byPrice;
}

/**
 * Calculate historical MRR broken down by price as of a specific date
 * Uses MrrMovement history to get accurate historical values
 *
 * @param {string} integrationId - Integration ID
 * @param {Date} asOfDate - Calculate MRR as of this date (end of day)
 * @returns {Promise<Object>} { byPrice: { priceId: mrr }, total: totalMrr, customersByPrice: { priceId: Set } }
 */
async function calculateHistoricalMrrByPrice(integrationId, asOfDate) {
  // Get the most recent MrrMovement for each subscription as of the target date
  // We need to find the latest state of each subscription
  /** @type {Array<{subscriptionId: string, newMrr: number, newPriceId: string|null, type: string, customerId: string}>} */
  const latestMovements = await prisma.$queryRaw`
    SELECT DISTINCT ON (m."subscriptionId")
      m."subscriptionId",
      m."newMrr",
      m."newPriceId",
      m."type",
      s."customerId"
    FROM "MrrMovement" m
    INNER JOIN "Subscription" s ON m."subscriptionId" = s.id
    WHERE m."integrationId" = ${integrationId}
      AND m."date" <= ${asOfDate}
    ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
  `;

  const byPrice = {};
  const customersByPrice = {};
  let total = 0;
  const allCustomerIds = new Set();

  for (const movement of latestMovements) {
    // If the subscription's newMrr is 0 (churned), don't count it
    if (movement.newMrr <= 0) continue;

    const priceId = movement.newPriceId;
    if (!priceId) continue; // Skip if no price assigned

    // Initialize price entry if needed
    if (!byPrice[priceId]) {
      byPrice[priceId] = 0;
      customersByPrice[priceId] = new Set();
    }

    byPrice[priceId] += movement.newMrr;
    total += movement.newMrr;

    if (movement.customerId) {
      customersByPrice[priceId].add(movement.customerId);
      allCustomerIds.add(movement.customerId);
    }
  }

  // Convert Sets to counts for the response
  const customerCountsByPrice = {};
  for (const priceId of Object.keys(customersByPrice)) {
    customerCountsByPrice[priceId] = customersByPrice[priceId].size;
  }

  return {
    byPrice,
    total,
    customerCountsByPrice,
    totalCustomers: allCustomerIds.size,
  };
}

/**
 * Get subscription counts by price as of a specific date
 *
 * @param {string} integrationId - Integration ID
 * @param {Date} asOfDate - Count subscriptions as of this date
 * @returns {Promise<Object>} Map of priceId -> subscription count
 */
async function getSubscriptionCountsByPrice(integrationId, asOfDate) {
  // Similar to calculateHistoricalMrrByPrice, but just counts
  /** @type {Array<{subscriptionId: string, newMrr: number, newPriceId: string|null}>} */
  const latestMovements = await prisma.$queryRaw`
    SELECT DISTINCT ON (m."subscriptionId")
      m."subscriptionId",
      m."newMrr",
      m."newPriceId"
    FROM "MrrMovement" m
    WHERE m."integrationId" = ${integrationId}
      AND m."date" <= ${asOfDate}
    ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
  `;

  const countsByPrice = {};

  for (const movement of latestMovements) {
    // Only count active subscriptions (newMrr > 0)
    if (movement.newMrr <= 0) continue;

    const priceId = movement.newPriceId;
    if (!priceId) continue;

    countsByPrice[priceId] = (countsByPrice[priceId] || 0) + 1;
  }

  return countsByPrice;
}

module.exports = {
  createMrrMovement,
  determineMovementType,
  classifyZeroToPositiveAtCustomerLevel,
  calculateEstimatedFee,
  linkMovementToCharge,
  aggregateMovements,
  aggregateMovementsByCurrency,
  getChurnBreakdown,
  aggregateMovementsByPrice,
  calculateHistoricalMrrByPrice,
  getSubscriptionCountsByPrice,
  DEFAULT_FEE_RATE,
};
