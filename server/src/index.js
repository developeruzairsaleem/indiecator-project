/**
 * Indiecator Server
 *
 * A metrics platform for indie developers - like Baremetrics/ChartMogul
 * but focused on indie devs with simpler needs.
 *
 * ARCHITECTURE:
 * - Users connect their Stripe accounts via OAuth
 * - We backfill historical data (customers, subscriptions, charges)
 * - We calculate daily snapshots of metrics (MRR, revenue, churn, etc.)
 * - Webhooks keep data in sync in real-time
 * - Daily sync job catches any missed webhooks
 *
 * KEY CONCEPTS:
 * - MRR (Monthly Recurring Revenue) comes from SUBSCRIPTIONS
 * - Revenue comes from CHARGES (actual money movement)
 * - Metrics are per INTEGRATION (not project) for accuracy
 */

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const cron = require("node-cron");

// Routes
const integrationRoutes = require("./routes/integrations");
const webhookRoutes = require("./routes/webhooks");
const metricsRoutes = require("./routes/metrics");
const transactionRoutes = require("./routes/transactions");
const plansRoutes = require("./routes/plans");
const authRoutes = require("./routes/auth");
const projectsRoutes = require("./routes/projects");
const billingRoutes = require("./routes/billing");

// Services
const dailySync = require("./services/dailySync");
const backfill = require("./services/backfill");
const prisma = require("./lib/prisma");

const app = express();
const PORT = process.env.PORT || 4000;

// CORS configuration
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  })
);

// Webhook routes need raw body for signature verification
// MUST be mounted BEFORE express.json()
app.use("/api/webhooks", webhookRoutes);

// Request logging middleware
app.use((req, res, next) => {
  // Skip health checks and webhook noise
  if (req.path === "/" || req.path === "/health") return next();

  const start = Date.now();
  const method = req.method;
  const path = req.originalUrl;

  res.on("finish", () => {
    const duration = Date.now() - start;
    const status = res.statusCode;
    const color = status >= 500 ? "\x1b[31m" : status >= 400 ? "\x1b[33m" : "\x1b[32m";
    const reset = "\x1b[0m";
    console.log(
      `${color}${method} ${path} → ${status}${reset} (${duration}ms)`
    );
  });

  next();
});

// Parse JSON for all other routes
app.use(express.json());

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/projects", projectsRoutes);
app.use("/api/integrations", integrationRoutes);
app.use("/api/metrics", metricsRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/plans", plansRoutes);

// Billing routes need raw body for webhook signature
app.use("/api/billing/webhook", billingRoutes);
// Other billing routes with JSON parsing
app.use("/api/billing", billingRoutes);

// Health check
app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "Indiecator API",
    version: "1.0.0",
  });
});

// Health check with more details
app.get("/health", async (req, res) => {
  try {
    // Test database connection
    await prisma.$queryRaw`SELECT 1`;

    res.json({
      status: "healthy",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      status: "unhealthy",
      database: "disconnected",
      error: error.message,
    });
  }
});

/**
 * POST /api/admin/daily-sync
 *
 * Manually trigger daily sync for all integrations.
 * In production, this should be called by a cron job or scheduled task.
 *
 * For security, this endpoint should be protected (API key, etc.)
 */
app.post("/api/admin/daily-sync", async (req, res) => {
  const apiKey =
    req.headers["x-api-key"] ||
    req.headers["apikey"] ||
    req.headers["apiKey"];

  // Simple API key auth for admin endpoints
  if (process.env.ADMIN_API_KEY && apiKey !== process.env.ADMIN_API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    console.log("[API] Manual daily sync triggered");
    const results = await dailySync.runDailySync();
    res.json({
      message: "Daily sync completed",
      ...results,
    });
  } catch (error) {
    console.error("[API] Daily sync failed:", error);
    res
      .status(500)
      .json({ error: "Daily sync failed", message: error.message });
  }
});

/**
 * POST /api/admin/integrations/:integrationId/restate
 *
 * Trigger full integration restatement.
 * Body/query: { dryRun?: boolean }
 */
app.post("/api/admin/integrations/:integrationId/restate", async (req, res) => {
  const apiKey =
    req.headers["x-api-key"] ||
    req.headers["apikey"] ||
    req.headers["apiKey"];
  if (process.env.ADMIN_API_KEY && apiKey !== process.env.ADMIN_API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const { integrationId } = req.params;
  const dryRun =
    req.query.dryRun === "true" ||
    req.body?.dryRun === true ||
    req.body?.mode === "dry-run";

  try {
    if (dryRun) {
      const result = await backfill.startRestate(integrationId, { dryRun: true });
      return res.json({
        message: "Restate dry-run completed",
        integrationId,
        result,
      });
    }

    backfill.startRestate(integrationId, { dryRun: false }).catch((err) => {
      console.error("[API] Restate failed:", err);
    });

    return res.status(202).json({
      message: "Restate started",
      integrationId,
    });
  } catch (error) {
    console.error("[API] Error triggering restate:", error);
    return res.status(500).json({
      error: "Failed to trigger restate",
      message: error.message,
    });
  }
});

/**
 * GET /api/admin/integrations/:integrationId/restate-status
 */
app.get(
  "/api/admin/integrations/:integrationId/restate-status",
  async (req, res) => {
    const apiKey =
      req.headers["x-api-key"] ||
      req.headers["apikey"] ||
      req.headers["apiKey"];
    if (process.env.ADMIN_API_KEY && apiKey !== process.env.ADMIN_API_KEY) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const { integrationId } = req.params;

    try {
      const restateJob = await backfill.getRestateStatus(integrationId);
      const syncCursor = await prisma.syncCursor.findUnique({
        where: { integrationId },
        select: {
          lastInvoiceCreatedAt: true,
          lastChargeCreatedAt: true,
          lastRunAt: true,
        },
      });

      return res.json({
        integrationId,
        restateJob,
        cursor: syncCursor,
      });
    } catch (error) {
      console.error("[API] Error fetching restate status:", error);
      return res.status(500).json({
        error: "Failed to fetch restate status",
        message: error.message,
      });
    }
  }
);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error("[Server] Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});

// Start server
app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║   🚀 Indiecator API Server                                ║
║                                                           ║
║   Port: ${PORT}                                           ║
║   Environment: ${
    process.env.NODE_ENV || "development"
  }   ║                                                      ║
║                                                           ║
║   Endpoints:                                              ║
║   - GET  /                    Health check                ║
║   - POST /api/integrations/*  Stripe OAuth flow           ║
║   - POST /api/webhooks/*      Stripe webhooks             ║
║   - GET  /api/metrics/*       Business metrics            ║
║   - GET  /api/transactions/*  Revenue transactions        ║
║   - GET  /api/plans/*         Products/Plans              ║
║   - POST /api/admin/*         Admin operations            ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
  `);
});

/**
 * SCHEDULED DAILY SYNC
 *
 * Runs every day at 00:05 UTC to:
 * 1. Sync recent data from Stripe (catches missed webhooks)
 * 2. Calculate yesterday's final metrics
 * 3. Calculate today's starting metrics
 *
 * Note: If using serverless/edge functions, disable this and
 * use an external scheduler (Vercel Cron, Railway Cron, etc.)
 */
if (process.env.ENABLE_CRON === "true") {
  cron.schedule(
    "5 0 * * *",
    async () => {
      console.log("[Cron] Running scheduled daily sync...");
      try {
        await dailySync.runDailySync();
        console.log("[Cron] Daily sync completed");
      } catch (error) {
        console.error("[Cron] Daily sync failed:", error);
      }
    },
    {
      timezone: "UTC",
    }
  );
  console.log("[Cron] Daily sync scheduled for 00:05 UTC");
}
