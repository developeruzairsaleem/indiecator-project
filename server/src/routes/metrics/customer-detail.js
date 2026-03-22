"use strict";

const { Prisma } = require("@prisma/client");
const {
  getLatestLedgerMrrMap,
  getLatestStatusMap,
  resolveCustomerStatusFlags,
} = require("../../services/customerAnalytics");
const { loadSubscriptionBillabilityMap } = require("../../services/subscription-billability");
const {
  loadFxRateIndex,
  convertMinorUnitsWithIndex,
} = require("../../services/fxRates");
const { normalizeCurrency } = require("../../services/currency");
const {
  getSingleQueryValue,
  toValidDateOrNull,
  loadOwnedCustomer,
  buildCursorWhere,
} = require("./customer-shared");

function registerCustomerDetailRoutes(router, deps) {
  const { authMiddleware, prisma } = deps;

  router.get("/customer/:customerId", authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    const limit = Math.min(Math.max(parseInt(getSingleQueryValue(req.query.limit) || "50", 10), 1), 100);
    const reportingCurrency = req.user.reportingCurrency || "USD";

    try {
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        include: {
          subscriptions: {
            include: {
              price: { include: { product: { select: { name: true } } } },
              statusHistory: {
                orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }],
                take: 10,
              },
            },
            orderBy: { startedAt: "desc" },
            take: limit + 1,
          },
          charges: {
            orderBy: { chargeDate: "desc" },
            take: limit + 1,
            include: {
              price: { include: { product: { select: { name: true } } } },
            },
          },
          integration: {
            select: { id: true, project: { select: { userId: true } } },
          },
        },
      });

      if (!customer || customer.integration.project.userId !== req.user.id) {
        return res.status(404).json({ error: "Customer not found" });
      }

      const [ledgerMrrMap, statusMap] = await Promise.all([
        getLatestLedgerMrrMap([customer.integration.id], prisma),
        getLatestStatusMap([customer.integration.id], prisma),
      ]);
      const subscriptionIds = customer.subscriptions.map((subscription) => subscription.id);
      const [latestMovementCurrencies, mrrMovements, invoices, ltvBuckets] = await Promise.all([
        subscriptionIds.length > 0
          ? prisma.$queryRaw`
              SELECT DISTINCT ON (m."subscriptionId")
                m."subscriptionId",
                m.currency
              FROM "MrrMovement" m
              WHERE m."subscriptionId" IN (${Prisma.join(subscriptionIds)})
              ORDER BY m."subscriptionId", m."date" DESC, m."createdAt" DESC
            `
          : [],
        subscriptionIds.length > 0
          ? prisma.mrrMovement.findMany({
              where: { subscriptionId: { in: subscriptionIds } },
              include: {
                newPrice: { include: { product: { select: { name: true } } } },
                previousPrice: { include: { product: { select: { name: true } } } },
              },
              orderBy: { date: "desc" },
              take: limit + 1,
            })
          : [],
        prisma.invoice.findMany({
          where: { customerId },
          include: {
            lineItems: {
              include: { price: { include: { product: { select: { name: true } } } } },
            },
            price: { include: { product: { select: { name: true } } } },
          },
          orderBy: [{ platformCreatedAt: "desc" }, { createdAt: "desc" }],
          take: limit + 1,
        }),
        prisma.$queryRaw`
          SELECT
            COALESCE(NULLIF(UPPER(ch."settlementCurrency"), ''), NULLIF(UPPER(ch.currency), ''), 'USD') AS currency,
            DATE(COALESCE(ch."chargeDate", ch."createdAt")) AS "fxDate",
            SUM(
              CASE
                WHEN ch.status = 'succeeded' AND ch."isRefund" = false
                  THEN COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0)
                WHEN ch."isRefund" = true
                  THEN -ABS(COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0))
                ELSE 0
              END
            )::bigint AS amount
          FROM "Charge" ch
          WHERE ch."customerId" = ${customerId}
          GROUP BY
            COALESCE(NULLIF(UPPER(ch."settlementCurrency"), ''), NULLIF(UPPER(ch.currency), ''), 'USD'),
            DATE(COALESCE(ch."chargeDate", ch."createdAt"))
          HAVING SUM(
            CASE
              WHEN ch.status = 'succeeded' AND ch."isRefund" = false
                THEN COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0)
              WHEN ch."isRefund" = true
                THEN -ABS(COALESCE(ch."settlementGrossAmount", ch."grossAmount", 0))
              ELSE 0
            END
          ) <> 0
        `,
      ]);

      const latestMovementCurrencyMap = new Map(
        latestMovementCurrencies.map((row) => [row.subscriptionId, normalizeCurrency(row.currency)])
      );
      const currentDate = new Date();
      const billabilityMap = await loadSubscriptionBillabilityMap(customer.subscriptions, {
        asOf: currentDate,
        dbClient: prisma,
        ledgerMrrMap,
        statusMap,
      });
      const analytics = resolveCustomerStatusFlags(
        customer.subscriptions,
        ledgerMrrMap,
        statusMap,
        billabilityMap
      );
      const planName = analytics.planName;
      const fxDates = [
        currentDate,
        ...customer.charges.map((charge) => charge.chargeDate || charge.createdAt),
        ...mrrMovements.map((movement) => movement.date),
        ...invoices.map((invoice) => invoice.platformCreatedAt || invoice.invoiceDate || invoice.periodStart || invoice.createdAt),
        ...ltvBuckets.map((bucket) => toValidDateOrNull(bucket.fxDate)),
      ]
        .map((value) => toValidDateOrNull(value))
        .filter(Boolean);
      const fxCurrencies = new Set([normalizeCurrency(reportingCurrency)]);

      for (const subscription of customer.subscriptions) {
        fxCurrencies.add(
          normalizeCurrency(latestMovementCurrencyMap.get(subscription.id) || subscription.currency)
        );
      }
      for (const movement of mrrMovements) {
        fxCurrencies.add(normalizeCurrency(movement.currency));
      }
      for (const invoice of invoices) {
        fxCurrencies.add(normalizeCurrency(invoice.currency));
        for (const lineItem of invoice.lineItems) {
          fxCurrencies.add(normalizeCurrency(lineItem.currency || invoice.currency));
        }
      }
      for (const charge of customer.charges) {
        fxCurrencies.add(normalizeCurrency(charge.settlementCurrency || charge.currency));
      }
      for (const bucket of ltvBuckets) {
        fxCurrencies.add(normalizeCurrency(bucket.currency));
      }

      const minFxDate = fxDates.length
        ? new Date(Math.min(...fxDates.map((date) => new Date(date).getTime())))
        : currentDate;
      const maxFxDate = fxDates.length
        ? new Date(Math.max(...fxDates.map((date) => new Date(date).getTime())))
        : currentDate;
      const { index: fxIndex } = await loadFxRateIndex([...fxCurrencies], minFxDate, maxFxDate, prisma);

      const convertAmount = (amount, sourceCurrency, date = currentDate) =>
        Number(
          convertMinorUnitsWithIndex(
            amount,
            normalizeCurrency(sourceCurrency),
            reportingCurrency,
            date,
            fxIndex
          ).amount || 0
        );

      const reportingMrr = customer.subscriptions.reduce(
        (sum, subscription) =>
          sum +
          convertAmount(
            billabilityMap.get(subscription.id)?.countsTowardMrr
              ? Math.max(0, Number(ledgerMrrMap.get(subscription.id) || 0))
              : 0,
            latestMovementCurrencyMap.get(subscription.id) || subscription.currency,
            currentDate
          ),
        0
      );

      const reportingLtv = ltvBuckets.reduce(
        (sum, bucket) =>
          sum +
          convertAmount(
            Number(bucket.amount || 0),
            bucket.currency,
            toValidDateOrNull(bucket.fxDate) || currentDate
          ),
        0
      );

      const pagedSubscriptions = customer.subscriptions.slice(0, limit);
      const pagedCharges = customer.charges.slice(0, limit);
      const pagedMovements = mrrMovements.slice(0, limit);
      const pagedInvoices = invoices.slice(0, limit);

      return res.json({
        customer: {
          id: customer.id,
          platformId: customer.platformId,
          email: customer.email,
          name: customer.name,
          country: customer.country,
          platformCreatedAt: customer.platformCreatedAt,
          firstChargeAt: customer.firstChargeAt,
          lastChargeAt: customer.lastChargeAt,
          churnedAt: customer.churnedAt,
          mrr: reportingMrr,
          totalMrr: reportingMrr,
          ltv: reportingLtv,
          subscriptionCount: analytics.subscriptionCount,
          payingSubscriptionCount: analytics.payingSubscriptionCount,
          trialingSubscriptionCount: analytics.trialingSubscriptionCount,
          atRiskSubscriptionCount: analytics.atRiskSubscriptionCount,
          isPaying: analytics.isPaying,
          isTrialing: analytics.isTrialing,
          isAtRisk: analytics.isAtRisk,
          hasLedgerGap: analytics.hasLedgerGap,
          hasBillingSuspended: analytics.hasBillingSuspended,
          billingSuspendedSubscriptionCount:
            analytics.billingSuspendedSubscriptionCount,
          hasStaleBilling: analytics.hasStaleBilling,
          staleBillingSubscriptionCount: analytics.staleBillingSubscriptionCount,
          planName,
          status: analytics.status,
        },
        subscriptions: pagedSubscriptions.map((subscription) => ({
          ...(billabilityMap.get(subscription.id) || {}),
          id: subscription.id,
          platformId: subscription.platformId,
          status:
            (typeof statusMap.get(subscription.id) === "string"
              ? statusMap.get(subscription.id)
              : statusMap.get(subscription.id)?.status) || subscription.status,
          mrr: convertAmount(
            billabilityMap.get(subscription.id)?.countsTowardMrr
              ? Math.max(0, Number(ledgerMrrMap.get(subscription.id) || 0))
              : 0,
            latestMovementCurrencyMap.get(subscription.id) || subscription.currency,
            currentDate
          ),
          amount: subscription.amount,
          reportingAmount: convertAmount(subscription.amount, subscription.currency, currentDate),
          currency: subscription.currency,
          interval: subscription.interval,
          intervalCount: subscription.intervalCount,
          quantity: subscription.quantity,
          planName: subscription.price?.product?.name || subscription.price?.nickname || null,
          startedAt: subscription.startedAt,
          canceledAt: subscription.canceledAt,
          endedAt: subscription.endedAt,
          trialStart: subscription.trialStart,
          trialEnd: subscription.trialEnd,
          currentPeriodStart: subscription.currentPeriodStart,
          currentPeriodEnd: subscription.currentPeriodEnd,
          updatedAt: subscription.updatedAt,
          statusHistory: subscription.statusHistory.map((entry) => ({
            status: entry.status,
            pauseCollectionBehavior: entry.pauseCollectionBehavior,
            pauseCollectionResumesAt: entry.pauseCollectionResumesAt,
            effectiveAt: entry.effectiveAt,
            createdAt: entry.createdAt,
            source: entry.source,
            sourceId: entry.sourceId,
          })),
        })),
        charges: pagedCharges.map((charge) => ({
          id: charge.id,
          type: charge.isRefund ? "refund" : "charge",
          grossAmount: charge.settlementGrossAmount ?? charge.grossAmount,
          fee: charge.settlementFee ?? charge.fee,
          netAmount: charge.settlementNetAmount ?? charge.netAmount,
          reportingGrossAmount: convertAmount(
            charge.settlementGrossAmount ?? charge.grossAmount,
            charge.settlementCurrency || charge.currency,
            charge.chargeDate || currentDate
          ),
          reportingFee: convertAmount(
            charge.settlementFee ?? charge.fee,
            charge.settlementCurrency || charge.currency,
            charge.chargeDate || currentDate
          ),
          reportingNetAmount: convertAmount(
            charge.settlementNetAmount ?? charge.netAmount,
            charge.settlementCurrency || charge.currency,
            charge.chargeDate || currentDate
          ),
          currency: charge.settlementCurrency || charge.currency,
          status: charge.status,
          date: charge.chargeDate,
          description: charge.description,
          periodStart: charge.periodStart,
          periodEnd: charge.periodEnd,
          planName: charge.price?.product?.name || charge.price?.nickname || null,
          subscriptionPlatformId: charge.subscriptionPlatformId || null,
        })),
        mrrMovements: pagedMovements.map((movement) => ({
          id: movement.id,
          date: movement.date,
          type: movement.type,
          amount: convertAmount(movement.amount, movement.currency, movement.date),
          previousMrr: convertAmount(movement.previousMrr, movement.currency, movement.date),
          newMrr: convertAmount(movement.newMrr, movement.currency, movement.date),
          currency: reportingCurrency,
          reason: movement.reason,
          source: movement.source,
          sourcePlatformId: movement.sourcePlatformId,
          detectedAt: movement.detectedAt,
          planName: movement.newPrice?.product?.name || movement.previousPrice?.product?.name || null,
          subscriptionId: movement.subscriptionId,
          previousPlanName: movement.previousPrice?.product?.name || null,
          newPlanName: movement.newPrice?.product?.name || null,
          chargeId: movement.chargeId || null,
        })),
        invoices: pagedInvoices.map((invoice) => ({
          id: invoice.id,
          platformId: invoice.platformId,
          billingReason: invoice.billingReason,
          subscriptionPlatformId: invoice.subscriptionPlatformId,
          total: convertAmount(invoice.total, invoice.currency, invoice.platformCreatedAt || invoice.invoiceDate || invoice.periodStart || currentDate),
          amountPaid: convertAmount(invoice.amountPaid, invoice.currency, invoice.platformCreatedAt || invoice.invoiceDate || invoice.periodStart || currentDate),
          nativeTotal: invoice.total,
          nativeAmountPaid: invoice.amountPaid,
          currency: invoice.currency,
          status: invoice.status,
          platformCreatedAt: invoice.platformCreatedAt,
          invoiceDate: invoice.invoiceDate,
          periodStart: invoice.periodStart,
          periodEnd: invoice.periodEnd,
          paidAt: invoice.paidAt,
          hostedInvoiceUrl: invoice.hostedInvoiceUrl,
          planName: invoice.price?.product?.name || null,
          lineItems: invoice.lineItems.map((lineItem) => ({
            id: lineItem.id,
            description: lineItem.description,
            amount: lineItem.amount,
            currency: lineItem.currency || invoice.currency,
            isProration: lineItem.isProration,
            isSubscription: lineItem.isSubscription,
            periodStart: lineItem.periodStart,
            periodEnd: lineItem.periodEnd,
            planName: lineItem.price?.product?.name || null,
          })),
        })),
        cursors: {
          subscriptions:
            customer.subscriptions.length > limit
              ? customer.subscriptions[limit - 1]?.startedAt || customer.subscriptions[limit - 1]?.createdAt || null
              : null,
          charges:
            customer.charges.length > limit
              ? customer.charges[limit - 1]?.chargeDate || null
              : null,
          mrrMovements:
            mrrMovements.length > limit
              ? mrrMovements[limit - 1]?.date || null
              : null,
          invoices:
            invoices.length > limit
              ? invoices[limit - 1]?.platformCreatedAt || invoices[limit - 1]?.invoiceDate || invoices[limit - 1]?.createdAt || null
              : null,
        },
        meta: {
          reportingCurrency,
        },
      });
    } catch (error) {
      console.error("[API] Error fetching customer detail:", error);
      return res.status(500).json({ error: "Failed to fetch customer detail" });
    }
  });

  router.get("/customer/:customerId/subscriptions", authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    const limit = Math.min(Math.max(parseInt(getSingleQueryValue(req.query.limit) || "50", 10), 1), 100);
    const cursor = getSingleQueryValue(req.query.cursor);

    try {
      const customer = await loadOwnedCustomer(customerId, req.user.id, prisma);
      if (!customer) return res.status(404).json({ error: "Customer not found" });

      const subscriptions = await prisma.subscription.findMany({
        where: {
          customerId,
          ...buildCursorWhere("startedAt", cursor),
        },
        include: {
          price: { include: { product: { select: { name: true } } } },
        },
        orderBy: { startedAt: "desc" },
        take: limit + 1,
      });

      const ledgerMrrMap = await getLatestLedgerMrrMap([customer.integration.id], prisma);
      const statusMap = await getLatestStatusMap([customer.integration.id], prisma);
      const billabilityMap = await loadSubscriptionBillabilityMap(subscriptions, {
        asOf: new Date(),
        dbClient: prisma,
        ledgerMrrMap,
        statusMap,
      });
      const items = subscriptions.slice(0, limit).map((subscription) => ({
        ...(billabilityMap.get(subscription.id) || {}),
        id: subscription.id,
        platformId: subscription.platformId,
        status:
          (typeof statusMap.get(subscription.id) === "string"
            ? statusMap.get(subscription.id)
            : statusMap.get(subscription.id)?.status) || subscription.status,
        mrr: billabilityMap.get(subscription.id)?.countsTowardMrr
          ? Math.max(0, Number(ledgerMrrMap.get(subscription.id) || 0))
          : 0,
        amount: subscription.amount,
        currency: subscription.currency,
        interval: subscription.interval,
        intervalCount: subscription.intervalCount,
        quantity: subscription.quantity,
        planName: subscription.price?.product?.name || subscription.price?.nickname || null,
        startedAt: subscription.startedAt,
        canceledAt: subscription.canceledAt,
        endedAt: subscription.endedAt,
        trialStart: subscription.trialStart,
        trialEnd: subscription.trialEnd,
        currentPeriodStart: subscription.currentPeriodStart,
        currentPeriodEnd: subscription.currentPeriodEnd,
      }));

      const nextCursor =
        subscriptions.length > limit
          ? subscriptions[limit - 1]?.startedAt || null
          : null;

      return res.json({ items, nextCursor });
    } catch (error) {
      console.error("[API] Error fetching customer subscriptions:", error);
      return res.status(500).json({ error: "Failed to fetch customer subscriptions" });
    }
  });

  router.get("/customer/:customerId/charges", authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    const limit = Math.min(Math.max(parseInt(getSingleQueryValue(req.query.limit) || "50", 10), 1), 100);
    const cursor = getSingleQueryValue(req.query.cursor);

    try {
      const customer = await loadOwnedCustomer(customerId, req.user.id, prisma);
      if (!customer) return res.status(404).json({ error: "Customer not found" });

      const charges = await prisma.charge.findMany({
        where: {
          customerId,
          ...buildCursorWhere("chargeDate", cursor),
        },
        include: {
          price: { include: { product: { select: { name: true } } } },
        },
        orderBy: { chargeDate: "desc" },
        take: limit + 1,
      });

      const items = charges.slice(0, limit).map((charge) => ({
        id: charge.id,
        type: charge.isRefund ? "refund" : "charge",
        grossAmount: charge.grossAmount,
        fee: charge.fee,
        netAmount: charge.netAmount,
        currency: charge.currency,
        status: charge.status,
        date: charge.chargeDate,
        description: charge.description,
        periodStart: charge.periodStart,
        periodEnd: charge.periodEnd,
        planName: charge.price?.product?.name || charge.price?.nickname || null,
        subscriptionPlatformId: charge.subscriptionPlatformId || null,
      }));

      const nextCursor = charges.length > limit ? charges[limit - 1]?.chargeDate || null : null;

      return res.json({ items, nextCursor });
    } catch (error) {
      console.error("[API] Error fetching customer charges:", error);
      return res.status(500).json({ error: "Failed to fetch customer charges" });
    }
  });

  router.get("/customer/:customerId/invoices", authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    const limit = Math.min(Math.max(parseInt(getSingleQueryValue(req.query.limit) || "50", 10), 1), 100);
    const cursor = getSingleQueryValue(req.query.cursor);

    try {
      const customer = await loadOwnedCustomer(customerId, req.user.id, prisma);
      if (!customer) return res.status(404).json({ error: "Customer not found" });

      const invoices = await prisma.invoice.findMany({
        where: {
          customerId,
          ...buildCursorWhere("platformCreatedAt", cursor),
        },
        include: {
          lineItems: {
            include: { price: { include: { product: { select: { name: true } } } } },
          },
          price: { include: { product: { select: { name: true } } } },
        },
        orderBy: [{ platformCreatedAt: "desc" }, { createdAt: "desc" }],
        take: limit + 1,
      });

      const items = invoices.slice(0, limit).map((invoice) => ({
        id: invoice.id,
        platformId: invoice.platformId,
        billingReason: invoice.billingReason,
        subscriptionPlatformId: invoice.subscriptionPlatformId,
        total: invoice.total,
        amountPaid: invoice.amountPaid,
        currency: invoice.currency,
        status: invoice.status,
        invoiceDate: invoice.invoiceDate,
        periodStart: invoice.periodStart,
        periodEnd: invoice.periodEnd,
        hostedInvoiceUrl: invoice.hostedInvoiceUrl,
        planName: invoice.price?.product?.name || null,
        lineItems: invoice.lineItems.map((lineItem) => ({
          id: lineItem.id,
          description: lineItem.description,
          amount: lineItem.amount,
          isProration: lineItem.isProration,
          isSubscription: lineItem.isSubscription,
          periodStart: lineItem.periodStart,
          periodEnd: lineItem.periodEnd,
          planName: lineItem.price?.product?.name || null,
        })),
      }));

      const nextCursor =
        invoices.length > limit
          ? invoices[limit - 1]?.platformCreatedAt || invoices[limit - 1]?.invoiceDate || null
          : null;

      return res.json({ items, nextCursor });
    } catch (error) {
      console.error("[API] Error fetching customer invoices:", error);
      return res.status(500).json({ error: "Failed to fetch customer invoices" });
    }
  });

  router.get("/customer/:customerId/activities", authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    const limit = Math.min(Math.max(parseInt(getSingleQueryValue(req.query.limit) || "50", 10), 1), 100);
    const cursor = getSingleQueryValue(req.query.cursor);

    try {
      const customer = await loadOwnedCustomer(customerId, req.user.id, prisma);
      if (!customer) return res.status(404).json({ error: "Customer not found" });

      const beforeDate = cursor ? new Date(cursor) : null;
      const dateFilter = beforeDate && !Number.isNaN(beforeDate.getTime())
        ? { lt: beforeDate }
        : undefined;

      const subscriptionIds = await prisma.subscription.findMany({
        where: { customerId },
        select: { id: true },
      });
      const subIdList = subscriptionIds.map((subscription) => subscription.id);

      const [movements, charges, invoices] = await Promise.all([
        subIdList.length
          ? prisma.mrrMovement.findMany({
              where: {
                subscriptionId: { in: subIdList },
                ...(dateFilter ? { date: dateFilter } : {}),
              },
              orderBy: { date: "desc" },
              take: limit,
              include: {
                newPrice: { include: { product: { select: { name: true } } } },
                previousPrice: { include: { product: { select: { name: true } } } },
              },
            })
          : [],
        prisma.charge.findMany({
          where: {
            customerId,
            ...(dateFilter ? { chargeDate: dateFilter } : {}),
          },
          orderBy: { chargeDate: "desc" },
          take: limit,
        }),
        prisma.invoice.findMany({
          where: {
            customerId,
            ...(dateFilter ? { invoiceDate: dateFilter } : {}),
          },
          orderBy: { invoiceDate: "desc" },
          take: limit,
        }),
      ]);

      const activityItems = [
        ...movements.map((movement) => ({
          type: "movement",
          date: movement.date,
          payload: {
            id: movement.id,
            movementType: movement.type,
            amount: movement.amount,
            previousMrr: movement.previousMrr,
            newMrr: movement.newMrr,
            reason: movement.reason,
            source: movement.source,
            sourcePlatformId: movement.sourcePlatformId,
            detectedAt: movement.detectedAt,
            previousPlanName: movement.previousPrice?.product?.name || null,
            newPlanName: movement.newPrice?.product?.name || null,
            subscriptionId: movement.subscriptionId,
          },
        })),
        ...charges.map((charge) => ({
          type: "charge",
          date: charge.chargeDate,
          payload: {
            id: charge.id,
            chargeType: charge.isRefund ? "refund" : "charge",
            grossAmount: charge.grossAmount,
            fee: charge.fee,
            netAmount: charge.netAmount,
            currency: charge.currency,
            status: charge.status,
            description: charge.description,
          },
        })),
        ...invoices.map((invoice) => ({
          type: "invoice",
          date: invoice.invoiceDate || invoice.createdAt,
          payload: {
            id: invoice.id,
            platformId: invoice.platformId,
            billingReason: invoice.billingReason,
            total: invoice.total,
            amountPaid: invoice.amountPaid,
            currency: invoice.currency,
            status: invoice.status,
          },
        })),
      ]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, limit);

      const nextCursor =
        activityItems.length === limit
          ? activityItems[activityItems.length - 1]?.date || null
          : null;

      return res.json({ items: activityItems, nextCursor });
    } catch (error) {
      console.error("[API] Error fetching customer activities:", error);
      return res.status(500).json({ error: "Failed to fetch customer activities" });
    }
  });
}

module.exports = {
  registerCustomerDetailRoutes,
};
