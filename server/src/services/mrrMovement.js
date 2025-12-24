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
 *
 * FEE CALCULATION:
 * - Stripe charges ~2.9% + 30¢ per transaction
 * - We estimate fees on MRR as 2.9% (simplified)
 * - When a charge is linked, we use the actual fee from that charge
 */

const prisma = require("../lib/prisma");

// Default Stripe fee rate (2.9%)
const DEFAULT_FEE_RATE = 0.029;

/**
 * Determine the type of MRR movement based on before/after values
 * and customer history (for reactivation detection)
 *
 * @param {number} previousMrr - MRR before the change
 * @param {number} newMrr - MRR after the change
 * @param {string} customerId - Customer ID (for reactivation check)
 * @returns {Promise<string|null>} Movement type or null if no change
 */
async function determineMovementType(previousMrr, newMrr, customerId) {
  // No change in MRR
  if (previousMrr === newMrr) {
    return null;
  }

  // Going from 0 to positive MRR
  if (previousMrr === 0 && newMrr > 0) {
    // Check if this customer previously had a subscription that churned
    const previousChurn = await prisma.mrrMovement.findFirst({
      where: {
        subscription: { customerId },
        type: "CHURN",
      },
      orderBy: { date: "desc" },
    });

    // #region agent log
    fetch("http://127.0.0.1:7242/ingest/9331ddd5-6c63-4c0e-bec6-b87652468fa5", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        location: "mrrMovement.js:52",
        message: "Checking reactivation",
        data: {
          previousMrr,
          newMrr,
          hasPreviousChurn: !!previousChurn,
          resultType: previousChurn ? "REACTIVATION" : "NEW",
        },
        timestamp: Date.now(),
        sessionId: "debug-session",
        hypothesisId: "E",
      }),
    }).catch(() => {});
    // #endregion

    // If customer previously churned, this is a reactivation
    return previousChurn ? "REACTIVATION" : "NEW";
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
async function getActualFeeFromCharge(chargeId) {
  if (!chargeId) return null;

  const charge = await prisma.charge.findUnique({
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
      if (churnReason === "card_expired") {
        return "Card expired - involuntary churn";
      }
      return "Subscription canceled";
    case "REACTIVATION":
      return "Customer reactivated";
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
 * @param {Date} [params.date] - When movement occurred (defaults to now)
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
    date = new Date(),
  } = params;

  // Determine movement type
  const type = await determineMovementType(previousMrr, newMrr, customerId);

  // If no change, don't create a record
  if (!type) {
    return null;
  }

  // Calculate amount (positive for gains, negative for losses)
  const amount = newMrr - previousMrr;

  // Calculate fees
  let estimatedFeeRate = DEFAULT_FEE_RATE;
  let estimatedFee = calculateEstimatedFee(amount, estimatedFeeRate);

  // Try to get actual fee from linked charge
  const actualFeeData = await getActualFeeFromCharge(chargeId);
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
  const reason = getReasonText(type, churnReason);

  // Determine price IDs based on movement type:
  // - NEW: previousPriceId=null (no prior plan), newPriceId=the new plan
  // - EXPANSION/CONTRACTION: both prices set (from old plan to new plan)
  // - CHURN: previousPriceId=the plan they left, newPriceId=null (no new plan)
  // - REACTIVATION: previousPriceId=null (was churned), newPriceId=the new plan
  const finalPreviousPriceId =
    type === "NEW" || type === "REACTIVATION" ? null : previousPriceId;
  const finalNewPriceId = type === "CHURN" ? null : newPriceId;

  // Create the movement record
  const movement = await prisma.mrrMovement.create({
    data: {
      date,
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
    },
  });

  console.log(
    `[MrrMovement] Created ${type} movement: $${(
      Math.abs(amount) / 100
    ).toFixed(2)} (net: $${(Math.abs(netAmount) / 100).toFixed(2)})`
  );

  return movement;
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

    // Net amounts (after fees)
    newMrrNet: getMovement("NEW")?._sum.netAmount || 0,
    expansionMrrNet: getMovement("EXPANSION")?._sum.netAmount || 0,
    contractionMrrNet: Math.abs(
      getMovement("CONTRACTION")?._sum.netAmount || 0
    ),
    churnedMrrNet: Math.abs(getMovement("CHURN")?._sum.netAmount || 0),
    reactivationMrrNet: getMovement("REACTIVATION")?._sum.netAmount || 0,

    // Counts
    newCount: getMovement("NEW")?._count.id || 0,
    expansionCount: getMovement("EXPANSION")?._count.id || 0,
    contractionCount: getMovement("CONTRACTION")?._count.id || 0,
    churnCount: getMovement("CHURN")?._count.id || 0,
    reactivationCount: getMovement("REACTIVATION")?._count.id || 0,
  };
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
    cardExpired: {
      amount: Math.abs(getChurn("card_expired")?._sum.amount || 0),
      netAmount: Math.abs(getChurn("card_expired")?._sum.netAmount || 0),
      count: getChurn("card_expired")?._count.id || 0,
    },
  };
}

module.exports = {
  createMrrMovement,
  determineMovementType,
  calculateEstimatedFee,
  linkMovementToCharge,
  aggregateMovements,
  getChurnBreakdown,
  DEFAULT_FEE_RATE,
};
