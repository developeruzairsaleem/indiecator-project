"use strict";

const { getSingleQueryValue } = require("./shared");
const { loadFxRateIndex, convertMinorUnitsWithIndex } = require("../../services/fxRates");
const { normalizeCurrency } = require("../../services/currency");

async function buildPlanSelectorPayload(deps, userId, reportingCurrency = "USD", filters = {}) {
  const {
    prisma,
    getLatestPlanSnapshotRowsForPrices,
  } = deps;
  const { projectId = null, integrationId = null } = filters;

  const integrationWhere = {
    project: { userId },
    ...(projectId ? { projectId } : {}),
    ...(integrationId ? { id: integrationId } : {}),
  };

  const integrations = await prisma.integration.findMany({
    where: integrationWhere,
    select: {
      id: true,
      provider: true,
      projectId: true,
      project: { select: { name: true } },
    },
  });

  if (integrations.length === 0) {
    return [];
  }

  const integrationIds = integrations.map((integration) => integration.id);
  const integrationMeta = new Map(
    integrations.map((integration) => [
      integration.id,
      {
        integrationId: integration.id,
        integrationProvider: integration.provider,
        projectId: integration.projectId,
        projectName: integration.project.name,
      },
    ])
  );

  const [prices, subscriptionStats] = await Promise.all([
    prisma.price.findMany({
      where: {
        integrationId: { in: integrationIds },
      },
      include: {
        product: {
          select: { id: true, name: true },
        },
        _count: {
          select: {
            subscriptions: true,
            invoices: true,
            invoiceLineItems: true,
          },
        },
      },
      orderBy: [{ amount: "asc" }, { createdAt: "asc" }],
    }),
    prisma.subscription.groupBy({
      by: ["priceId"],
      where: {
        integrationId: { in: integrationIds },
        priceId: { not: null },
        status: { in: ["active", "trialing"] },
      },
      _sum: { mrr: true },
      _count: { _all: true },
    }),
  ]);

  const priceIds = prices.map((price) => price.id);
  const latestPlanRows = await getLatestPlanSnapshotRowsForPrices(priceIds, prisma);
  const latestRowsByPrice = new Map();
  for (const row of latestPlanRows) {
    if (!latestRowsByPrice.has(row.priceId)) {
      latestRowsByPrice.set(row.priceId, []);
    }
    latestRowsByPrice.get(row.priceId).push(row);
  }

  const fxReferenceDates = [...latestPlanRows.map((row) => new Date(row.date)), new Date()];
  const fxSourceCurrencies = [
    reportingCurrency,
    ...prices.map((price) => price.currency),
    ...latestPlanRows.map((row) => row.currency),
  ]
    .filter(Boolean)
    .map((value) => normalizeCurrency(value, "USD"));
  const { index: selectorFxIndex, unsupportedCurrencies } =
    fxSourceCurrencies.length > 0
      ? await loadFxRateIndex(
          fxSourceCurrencies,
          new Date(Math.min(...fxReferenceDates.map((date) => date.getTime()))),
          new Date(Math.max(...fxReferenceDates.map((date) => date.getTime()))),
          prisma
        )
      : { index: new Map(), unsupportedCurrencies: [] };
  const selectorMissingCurrencies = new Set(unsupportedCurrencies);

  const convertPlanSelectorAmount = (amount, sourceCurrency, date) => {
    const converted = convertMinorUnitsWithIndex(
      amount,
      sourceCurrency,
      reportingCurrency,
      date,
      selectorFxIndex
    );
    if (converted.missing) {
      selectorMissingCurrencies.add(normalizeCurrency(sourceCurrency, "USD"));
      return 0;
    }
    return Number(converted.amount || 0);
  };

  const statsByPriceId = new Map(
    subscriptionStats
      .filter((row) => row.priceId)
      .map((row) => [
        row.priceId,
        {
          mrr: row._sum.mrr || 0,
          subscriptionCount: row._count._all || 0,
        },
      ])
  );

  return prices
    .map((price) => {
      const meta = integrationMeta.get(price.integrationId);
      if (!meta) return null;

      const liveStats = statsByPriceId.get(price.id) || {
        mrr: 0,
        subscriptionCount: 0,
      };
      const latestPriceRows = latestRowsByPrice.get(price.id) || [];
      const hasHistory =
        price._count.subscriptions > 0 ||
        price._count.invoices > 0 ||
        price._count.invoiceLineItems > 0;

      if (!price.isActive && !hasHistory && liveStats.subscriptionCount === 0) {
        return null;
      }

      const currentMrr =
        latestPriceRows.length > 0
          ? latestPriceRows.reduce(
              (sum, row) =>
                sum +
                convertPlanSelectorAmount(
                  row.mrr || 0,
                  row.currency || price.currency,
                  row.date
                ),
              0
            )
          : convertPlanSelectorAmount(liveStats.mrr || 0, price.currency, new Date());
      const currentSubscriptionCount =
        latestPriceRows.length > 0
          ? Number(latestPriceRows[0].activeSubscriptions || 0)
          : liveStats.subscriptionCount;

      return {
        id: price.id,
        name:
          price.nickname ||
          price.product?.name ||
          `${price.amount / 100}/${price.interval}`,
        productName: price.product?.name || null,
        amount: price.amount,
        currency: price.currency,
        interval: price.interval,
        mrr: currentMrr,
        subscriptionCount: currentSubscriptionCount,
        isActive: price.isActive,
        integrationId: meta.integrationId,
        integrationProvider: meta.integrationProvider,
        projectId: meta.projectId,
        projectName: meta.projectName,
      };
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (b.mrr !== a.mrr) return b.mrr - a.mrr;
      if (b.subscriptionCount !== a.subscriptionCount) {
        return b.subscriptionCount - a.subscriptionCount;
      }
      return a.name.localeCompare(b.name);
    });
}

function registerPlanSelectorRoutes(router, deps) {
  const { authMiddleware, prisma } = deps;

  router.get("/plans", authMiddleware, async (req, res) => {
    const projectId = getSingleQueryValue(req.query.projectId) || null;
    const integrationId = getSingleQueryValue(req.query.integrationId) || null;

    try {
      const plans = await buildPlanSelectorPayload(
        deps,
        req.user.id,
        req.user.reportingCurrency || "USD",
        {
          projectId,
          integrationId,
        }
      );

      res.json({ plans });
    } catch (error) {
      console.error("[API] Error fetching plan selector options:", error);
      res.status(500).json({ error: "Failed to fetch plans" });
    }
  });

  router.get("/plans/:integrationId", authMiddleware, async (req, res) => {
    const { integrationId } = req.params;

    try {
      const integration = await prisma.integration.findFirst({
        where: {
          id: integrationId,
          project: { userId: req.user.id },
        },
        select: { id: true },
      });

      if (!integration) {
        return res.status(404).json({ error: "Integration not found" });
      }

      const plans = await buildPlanSelectorPayload(
        deps,
        req.user.id,
        req.user.reportingCurrency || "USD",
        { integrationId }
      );
      res.json({ plans });
    } catch (error) {
      console.error("[API] Error fetching plans:", error);
      res.status(500).json({ error: "Failed to fetch plans" });
    }
  });
}

module.exports = {
  buildPlanSelectorPayload,
  registerPlanSelectorRoutes,
};
