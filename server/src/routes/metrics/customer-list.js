"use strict";

const {
  getSingleQueryValue,
  parseCustomerListOptions,
  getEnrichedCustomers,
} = require("./customer-shared");

function registerCustomerListRoutes(router, deps) {
  const { authMiddleware, prisma, getUserIntegrationIds } = deps;

  router.get("/portfolio/customers", authMiddleware, async (req, res) => {
    try {
      const options = parseCustomerListOptions(req.query);
      const integrationIds = await getUserIntegrationIds(req.user.id);

      if (integrationIds.length === 0) {
        return res.json({ customers: [], total: 0, page: options.page, limit: options.limit });
      }

      const result = await getEnrichedCustomers(
        integrationIds,
        {
          ...options,
          reportingCurrency: req.user.reportingCurrency || "USD",
        },
        prisma
      );

      return res.json(result);
    } catch (error) {
      console.error("[API] Error fetching portfolio customers:", error);
      return res.status(500).json({ error: "Failed to fetch customers" });
    }
  });

  router.get("/portfolio/subscriptions", authMiddleware, async (req, res) => {
    try {
      const page = parseInt(getSingleQueryValue(req.query.page) || "1", 10);
      const limit = parseInt(getSingleQueryValue(req.query.limit) || "20", 10);
      const statusFilter = getSingleQueryValue(req.query.status);
      const skip = (page - 1) * limit;
      const integrationIds = await getUserIntegrationIds(req.user.id);

      if (integrationIds.length === 0) {
        return res.json({ subscriptions: [], total: 0, page, limit });
      }

      const where = {
        integrationId: { in: integrationIds },
      };

      if (statusFilter) {
        where.status = statusFilter;
      }

      const [subscriptions, total] = await Promise.all([
        prisma.subscription.findMany({
          where,
          include: {
            customer: {
              select: { email: true, name: true },
            },
            price: {
              include: {
                product: {
                  select: { name: true },
                },
              },
            },
          },
          orderBy: { mrr: "desc" },
          skip,
          take: limit,
        }),
        prisma.subscription.count({ where }),
      ]);

      const transformed = subscriptions.map((sub) => ({
        id: sub.id,
        platformId: sub.platformId,
        status: sub.status,
        mrr: sub.mrr,
        amount: sub.amount,
        currency: sub.currency,
        interval: sub.interval,
        customerEmail: sub.customer?.email,
        customerName: sub.customer?.name,
        planName: sub.price?.product?.name || sub.price?.nickname,
        startedAt: sub.startedAt,
        canceledAt: sub.canceledAt,
      }));

      return res.json({ subscriptions: transformed, total, page, limit });
    } catch (error) {
      console.error("[API] Error fetching portfolio subscriptions:", error);
      return res.status(500).json({ error: "Failed to fetch subscriptions" });
    }
  });

  router.get("/project/:projectId/customers", authMiddleware, async (req, res) => {
    const { projectId } = req.params;
    const options = parseCustomerListOptions(req.query);

    try {
      const project = await prisma.project.findFirst({
        where: { id: projectId, userId: req.user.id },
        include: {
          integrations: { where: { isActive: true }, select: { id: true } },
        },
      });

      if (!project) {
        return res.status(404).json({ error: "Project not found" });
      }

      const integrationIds = project.integrations.map((integration) => integration.id);

      if (integrationIds.length === 0) {
        return res.json({ customers: [], total: 0, page: options.page, limit: options.limit });
      }

      const result = await getEnrichedCustomers(
        integrationIds,
        {
          ...options,
          reportingCurrency: req.user.reportingCurrency || "USD",
        },
        prisma
      );

      return res.json(result);
    } catch (error) {
      console.error("[API] Error fetching project customers:", error);
      return res.status(500).json({ error: "Failed to fetch customers" });
    }
  });

  router.get("/integration/:integrationId/customers", authMiddleware, async (req, res) => {
    const { integrationId } = req.params;
    const options = parseCustomerListOptions(req.query);

    try {
      const integration = await prisma.integration.findFirst({
        where: { id: integrationId },
        include: { project: { select: { userId: true } } },
      });

      if (!integration || integration.project.userId !== req.user.id) {
        return res.status(404).json({ error: "Integration not found" });
      }

      const result = await getEnrichedCustomers(
        [integrationId],
        {
          ...options,
          reportingCurrency: req.user.reportingCurrency || "USD",
        },
        prisma
      );

      return res.json(result);
    } catch (error) {
      console.error("[API] Error fetching integration customers:", error);
      return res.status(500).json({ error: "Failed to fetch customers" });
    }
  });

  router.get("/plan/:integrationId/:planId/customers", authMiddleware, async (req, res) => {
    const { integrationId, planId } = req.params;
    const options = parseCustomerListOptions(req.query);

    try {
      const integration = await prisma.integration.findFirst({
        where: { id: integrationId },
        include: { project: { select: { userId: true } } },
      });

      if (!integration || integration.project.userId !== req.user.id) {
        return res.status(404).json({ error: "Integration not found" });
      }

      const result = await getEnrichedCustomers(
        [integrationId],
        {
          ...options,
          planId,
          reportingCurrency: req.user.reportingCurrency || "USD",
        },
        prisma
      );

      return res.json(result);
    } catch (error) {
      console.error("[API] Error fetching plan customers:", error);
      return res.status(500).json({ error: "Failed to fetch customers" });
    }
  });
}

module.exports = {
  registerCustomerListRoutes,
};
