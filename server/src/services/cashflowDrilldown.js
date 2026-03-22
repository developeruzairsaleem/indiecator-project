"use strict";

const prisma = require("../lib/prisma");
const { buildEmptyMetricsMetadata } = require("./reportingMetrics");
const {
  loadFxRateIndex,
  convertMinorUnitsWithIndex,
} = require("./fxRates");
const { normalizeCurrency } = require("./currency");

function getPriceLabel(price) {
  if (!price) return null;
  return price.product?.name || price.nickname || null;
}

function mapPlan(price) {
  if (!price) return null;
  return {
    id: price.id,
    platformId: price.platformId,
    name: getPriceLabel(price),
    nickname: price.nickname || null,
    productName: price.product?.name || null,
  };
}

function resolveChargeAmounts(charge) {
  const grossAmount =
    charge.settlementGrossAmount != null
      ? Number(charge.settlementGrossAmount)
      : Number(charge.grossAmount || 0);
  const feeAmount =
    charge.settlementFee != null
      ? Number(charge.settlementFee)
      : Number(charge.fee || 0);
  const netAmount =
    charge.settlementNetAmount != null
      ? Number(charge.settlementNetAmount)
      : Number(charge.netAmount || grossAmount - feeAmount);

  return {
    sourceCurrency: normalizeCurrency(
      charge.settlementCurrency || charge.currency,
      "USD"
    ),
    grossAmount,
    feeAmount,
    netAmount,
  };
}

function classifyRevenueCategory(interval, isPlanScope) {
  if (isPlanScope) {
    return "GROSS_REVENUE";
  }

  if (interval === "year") return "YEARLY_GROSS";
  if (interval === "month") return "MONTHLY_GROSS";
  return "ONETIME_GROSS";
}

async function buildSubscriptionContextMap(charges, integrationIds, dbClient) {
  const subscriptionPlatformIds = [...new Set(
    charges
      .map((charge) => charge.subscriptionPlatformId)
      .filter(Boolean)
  )];

  if (!subscriptionPlatformIds.length) {
    return new Map();
  }

  const subscriptions = await dbClient.subscription.findMany({
    where: {
      integrationId: { in: integrationIds },
      platformId: { in: subscriptionPlatformIds },
    },
    include: {
      price: {
        select: {
          id: true,
          platformId: true,
          nickname: true,
          interval: true,
          product: { select: { name: true } },
        },
      },
    },
  });

  return new Map(
    subscriptions.map((subscription) => [
      subscription.platformId,
      {
        priceId: subscription.priceId || null,
        interval: subscription.price?.interval || null,
        price: subscription.price || null,
      },
    ])
  );
}

function buildChargeWhere({ integrationIds, start, end, priceId = null }) {
  const where = {
    integrationId: { in: integrationIds },
    status: "succeeded",
    chargeDate: {
      gte: start,
      lte: end,
    },
  };

  if (priceId) {
    where.priceId = priceId;
  }

  return where;
}

async function getCashflowDrilldown(
  { integrationIds, reportingCurrency, start, end, priceId = null },
  dbClient = prisma
) {
  const normalizedReportingCurrency = normalizeCurrency(reportingCurrency || "USD");
  const meta = buildEmptyMetricsMetadata(normalizedReportingCurrency);

  if (!integrationIds?.length) {
    return {
      range: {
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
      meta,
      summary: {
        grossRevenue: 0,
        yearlyGross: 0,
        monthlyGross: 0,
        onetimeGross: 0,
        fees: 0,
        refunds: 0,
        netCash: 0,
      },
      items: [],
    };
  }

  const charges = await dbClient.charge.findMany({
    where: buildChargeWhere({ integrationIds, start, end, priceId }),
    include: {
      customer: {
        select: {
          id: true,
          platformId: true,
          name: true,
          email: true,
        },
      },
      price: {
        select: {
          id: true,
          platformId: true,
          nickname: true,
          interval: true,
          product: { select: { name: true } },
        },
      },
    },
    orderBy: [{ chargeDate: "asc" }, { createdAt: "asc" }],
  });

  const sourceCurrencies = [
    ...new Set(
      charges.map((charge) =>
        normalizeCurrency(charge.settlementCurrency || charge.currency, "USD")
      )
    ),
  ];
  meta.sourceCurrencies = sourceCurrencies;

  if (!charges.length) {
    return {
      range: {
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
      meta,
      summary: {
        grossRevenue: 0,
        yearlyGross: 0,
        monthlyGross: 0,
        onetimeGross: 0,
        fees: 0,
        refunds: 0,
        netCash: 0,
      },
      items: [],
    };
  }

  const subscriptionContextMap = await buildSubscriptionContextMap(charges, integrationIds, dbClient);

  const chargeDates = charges.map((charge) => new Date(charge.chargeDate).getTime());
  const { index, unsupportedCurrencies } = await loadFxRateIndex(
    [...sourceCurrencies, normalizedReportingCurrency],
    new Date(Math.min(...chargeDates)),
    new Date(Math.max(...chargeDates)),
    dbClient
  );
  const missingSet = new Set(unsupportedCurrencies);

  const summary = {
    grossRevenue: 0,
    yearlyGross: 0,
    monthlyGross: 0,
    onetimeGross: 0,
    fees: 0,
    refunds: 0,
    netCash: 0,
  };

  const items = [];
  const isPlanScope = Boolean(priceId);

  for (const charge of charges) {
    const subscriptionContext = charge.subscriptionPlatformId
      ? subscriptionContextMap.get(charge.subscriptionPlatformId) || null
      : null;
    const resolvedPrice = charge.price || subscriptionContext?.price || null;
    const interval = charge.price?.interval || subscriptionContext?.interval || null;
    const { sourceCurrency, grossAmount, feeAmount, netAmount } = resolveChargeAmounts(charge);

    const convertedGross = convertMinorUnitsWithIndex(
      grossAmount,
      sourceCurrency,
      normalizedReportingCurrency,
      charge.chargeDate,
      index
    );
    const convertedFee = convertMinorUnitsWithIndex(
      feeAmount,
      sourceCurrency,
      normalizedReportingCurrency,
      charge.chargeDate,
      index
    );
    const convertedNet = convertMinorUnitsWithIndex(
      netAmount,
      sourceCurrency,
      normalizedReportingCurrency,
      charge.chargeDate,
      index
    );

    if (convertedGross.missing || convertedFee.missing || convertedNet.missing) {
      missingSet.add(sourceCurrency);
      continue;
    }

    const customer = charge.customer
      ? {
          id: charge.customer.id,
          platformId: charge.customer.platformId,
          name: charge.customer.name || null,
          email: charge.customer.email || null,
        }
      : null;
    const plan = mapPlan(resolvedPrice);
    const chargeInfo = {
      id: charge.id,
      platformId: charge.platformId,
      description: charge.description || null,
      subscriptionPlatformId: charge.subscriptionPlatformId || null,
      isRefund: Boolean(charge.isRefund),
    };

    const baseItem = {
      date: charge.chargeDate.toISOString(),
      currency: sourceCurrency,
      customer,
      plan,
      charge: chargeInfo,
      interval,
      grossNativeAmount: grossAmount,
      feeNativeAmount: feeAmount,
      netNativeAmount: netAmount,
      grossReportingAmount: Number(convertedGross.amount || 0),
      feeReportingAmount: Number(convertedFee.amount || 0),
      netReportingAmount: Number(convertedNet.amount || 0),
    };

    if (charge.isRefund) {
      const refundAmount = Math.abs(Number(convertedGross.amount || 0));
      summary.refunds += refundAmount;
      summary.netCash -= refundAmount;

      items.push({
        id: `${charge.id}:REFUNDS`,
        category: "REFUNDS",
        nativeAmount: -Math.abs(grossAmount),
        reportingAmount: -refundAmount,
        ...baseItem,
      });
      continue;
    }

    const revenueCategory = classifyRevenueCategory(interval, isPlanScope);
    const grossReportingAmount = Number(convertedGross.amount || 0);
    const feeReportingAmount = Number(convertedFee.amount || 0);

    summary.grossRevenue += grossReportingAmount;
    if (revenueCategory === "YEARLY_GROSS") summary.yearlyGross += grossReportingAmount;
    if (revenueCategory === "MONTHLY_GROSS") summary.monthlyGross += grossReportingAmount;
    if (revenueCategory === "ONETIME_GROSS") summary.onetimeGross += grossReportingAmount;
    summary.fees += feeReportingAmount;
    summary.netCash += Number(convertedNet.amount || 0);

    items.push({
      id: `${charge.id}:${revenueCategory}`,
      category: revenueCategory,
      nativeAmount: grossAmount,
      reportingAmount: grossReportingAmount,
      ...baseItem,
    });

    if (feeAmount > 0) {
      items.push({
        id: `${charge.id}:FEES`,
        category: "FEES",
        nativeAmount: -feeAmount,
        reportingAmount: -feeReportingAmount,
        ...baseItem,
      });
    }
  }

  meta.missingConversionCurrencies = [...missingSet];

  return {
    range: {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
    },
    meta,
    summary,
    items,
  };
}

module.exports = {
  getCashflowDrilldown,
};
