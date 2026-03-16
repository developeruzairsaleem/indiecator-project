/**
 * Canonical invoice-ledger movement engine.
 *
 * Rules:
 * - Invoices are the only committed source for NEW/EXPANSION/CONTRACTION/REACTIVATION
 * - Classification is deterministic with customer-level reactivation semantics
 * - Idempotency uses invoice+subscription dedupe key
 */

const prisma = require("../lib/prisma");
const {
  createMrrMovement,
  classifyZeroToPositiveAtCustomerLevel,
} = require("./mrrMovement");

function toDate(value) {
  if (!value) return null;
  return value instanceof Date ? value : new Date(value);
}

function buildInvoiceMovementDedupeKey(
  integrationId,
  invoicePlatformId,
  subscriptionPlatformId
) {
  return `invoice:${integrationId}:${invoicePlatformId}:${subscriptionPlatformId}`;
}

function getInvoiceRecurringLineItems(dbInvoice) {
  if (!Array.isArray(dbInvoice.lineItems)) return [];
  return dbInvoice.lineItems.filter(
    (line) => line.isSubscription && !line.isProration
  );
}

function getCurrentInvoiceMrr(dbInvoice) {
  if ((Number(dbInvoice?.total) || 0) <= 0) {
    return 0;
  }

  const recurringLines = getInvoiceRecurringLineItems(dbInvoice);
  if (recurringLines.length > 0) {
    return recurringLines.reduce(
      (sum, line) => sum + (Number(line.calculatedMrr) || 0),
      0
    );
  }
  return Number(dbInvoice.calculatedMrr) || 0;
}

function getCurrentInvoicePriceId(dbInvoice) {
  const recurringLines = getInvoiceRecurringLineItems(dbInvoice).sort(
    (a, b) => (Number(b.calculatedMrr) || 0) - (Number(a.calculatedMrr) || 0)
  );
  return recurringLines[0]?.priceId || dbInvoice.priceId || null;
}

function getInvoiceEffectiveDate(dbInvoice) {
  const recurringLines = getInvoiceRecurringLineItems(dbInvoice)
    .map((line) => toDate(line.periodStart))
    .filter(Boolean)
    .sort((a, b) => a.getTime() - b.getTime());

  if (recurringLines.length > 0) return recurringLines[0];
  if (dbInvoice.periodStart) return toDate(dbInvoice.periodStart);
  if (dbInvoice.paidAt) return toDate(dbInvoice.paidAt);
  if (dbInvoice.platformCreatedAt) return toDate(dbInvoice.platformCreatedAt);
  if (dbInvoice.invoiceDate) return toDate(dbInvoice.invoiceDate);
  return toDate(dbInvoice.createdAt) || new Date();
}

async function hydrateInvoice(dbInvoice, dbClient) {
  if (!dbInvoice?.id) return null;
  if (Array.isArray(dbInvoice.lineItems)) return dbInvoice;

  return dbClient.invoice.findUnique({
    where: { id: dbInvoice.id },
    include: {
      lineItems: {
        where: { isSubscription: true, isProration: false },
        orderBy: { calculatedMrr: "desc" },
      },
    },
  });
}

/**
 * Create the single committed movement for a paid invoice, if any.
 *
 * @param {Object} dbInvoice - DB invoice record (lineItems optional)
 * @param {string} integrationId
 * @param {Object} [options]
 * @param {import('@prisma/client').PrismaClient} [options.dbClient]
 * @returns {Promise<{movement: Object|null, effectiveDate: Date, dedupeKey: string, earliestImpactedDate: Date|null}>}
 */
async function createCommittedMovementFromInvoice(
  dbInvoice,
  integrationId,
  options = {}
) {
  const dbClient = options.dbClient || prisma;

  if (!dbInvoice?.subscriptionPlatformId || !dbInvoice?.platformId) {
    return {
      movement: null,
      effectiveDate: new Date(),
      dedupeKey: "",
      earliestImpactedDate: null,
    };
  }

  const invoice = await hydrateInvoice(dbInvoice, dbClient);
  if (!invoice) {
    return {
      movement: null,
      effectiveDate: new Date(),
      dedupeKey: "",
      earliestImpactedDate: null,
    };
  }

  const subscription = await dbClient.subscription.findUnique({
    where: {
      platformId_integrationId: {
        platformId: invoice.subscriptionPlatformId,
        integrationId,
      },
    },
    select: {
      id: true,
      customerId: true,
      priceId: true,
    },
  });

  if (!subscription) {
    return {
      movement: null,
      effectiveDate: getInvoiceEffectiveDate(invoice),
      dedupeKey: buildInvoiceMovementDedupeKey(
        integrationId,
        invoice.platformId,
        invoice.subscriptionPlatformId
      ),
      earliestImpactedDate: null,
    };
  }

  const effectiveDate = getInvoiceEffectiveDate(invoice);
  const dedupeKey = buildInvoiceMovementDedupeKey(
    integrationId,
    invoice.platformId,
    invoice.subscriptionPlatformId
  );

  const previousMovement = await dbClient.mrrMovement.findFirst({
    where: {
      integrationId,
      subscriptionId: subscription.id,
      date: { lte: effectiveDate },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });

  const previousMrr = previousMovement?.newMrr || 0;
  const currentMrr = getCurrentInvoiceMrr(invoice);
  const previousPriceId = previousMovement?.newPriceId || subscription.priceId;
  const currentPriceId = getCurrentInvoicePriceId(invoice);

  let movementType = null;

  if (previousMrr === 0 && currentMrr > 0) {
    movementType = await classifyZeroToPositiveAtCustomerLevel({
      integrationId,
      customerId: subscription.customerId,
      effectiveDate,
      dbClient,
    });
  } else if (previousMrr > 0 && currentMrr > 0 && currentMrr !== previousMrr) {
    movementType = currentMrr > previousMrr ? "EXPANSION" : "CONTRACTION";
  } else if (previousMrr > 0 && currentMrr === 0) {
    // Reserved for churn lifecycle fallback path.
    movementType = null;
  } else {
    movementType = null;
  }

  if (!movementType) {
    return {
      movement: null,
      effectiveDate,
      dedupeKey,
      earliestImpactedDate: null,
    };
  }

  const movement = await createMrrMovement({
    type: movementType,
    source: "invoice",
    sourcePlatformId: invoice.platformId,
    dedupeKey,
    detectedAt: new Date(),
    subscriptionId: subscription.id,
    integrationId,
    previousMrr,
    newMrr: currentMrr,
    customerId: subscription.customerId,
    previousPriceId:
      movementType === "NEW" || movementType === "REACTIVATION"
        ? null
        : previousPriceId,
    newPriceId: movementType === "CHURN" ? null : currentPriceId,
    currency: invoice.currency,
    date: effectiveDate,
    dbClient,
  });

  return {
    movement,
    effectiveDate,
    dedupeKey,
    earliestImpactedDate: movement?.date || null,
  };
}

module.exports = {
  createCommittedMovementFromInvoice,
  getInvoiceEffectiveDate,
  getCurrentInvoiceMrr,
  getCurrentInvoicePriceId,
  buildInvoiceMovementDedupeKey,
};
