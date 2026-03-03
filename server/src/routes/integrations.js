/**
 * Integrations Routes
 *
 * Handles connecting payment providers (Stripe) via OAuth.
 *
 * STRIPE CONNECT FLOW:
 * 1. User clicks "Connect Stripe" -> We generate OAuth URL
 * 2. User authorizes on Stripe -> Stripe redirects back with auth code
 * 3. We exchange code for access token -> Save integration
 * 4. Trigger backfill to sync historical data
 *
 * WEBHOOK SETUP (Manual step required!):
 * After connecting, you need to configure webhooks in your Stripe dashboard
 * to point to your webhook endpoint. For Connect, configure to receive
 * events from connected accounts.
 */

const express = require("express");
const router = express.Router();
const stripe = require("../lib/stripe");
const prisma = require("../lib/prisma");
const backfill = require("../services/backfill");
const dailySync = require("../services/dailySync");

/**
 * POST /api/integrations/stripe/connect
 *
 * Generates the OAuth link for the user to connect their Stripe account.
 * Body: { projectId: string }
 */
router.post("/stripe/connect", async (req, res) => {
  const { projectId } = req.body;

  if (!projectId) {
    return res.status(400).json({ error: "projectId is required" });
  }

  try {
    // Verify project exists
    const project = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      return res.status(404).json({ error: "Project not found" });
    }

    // Use projectId as state (in production, sign/encrypt this!)
    const state = projectId;

    const url = stripe.oauth.authorizeUrl({
      response_type: "code",
      scope: "read_write", // We only need read access for metrics
      state: state,
      client_id: process.env.STRIPE_CLIENT_ID,
      redirect_uri: process.env.STRIPE_REDIRECT_URI,
    });

    res.json({ url });
  } catch (error) {
    console.error("[API] Error generating Stripe connect URL:", error);
    res.status(500).json({ error: "Failed to generate connect URL" });
  }
});

/**
 * GET /api/integrations/stripe/callback
 *
 * Handles the redirect from Stripe after user authorizes.
 * Creates the integration and triggers backfill.
 */
router.get("/stripe/callback", async (req, res) => {
  const { code, state, error: stripeError } = req.query;

  if (stripeError) {
    console.error("[API] Stripe OAuth error:", stripeError);
    return res.redirect(
      `${process.env.FRONTEND_URL}/dashboard?error=${stripeError}`
    );
  }

  if (!code || !state) {
    return res.redirect(
      `${process.env.FRONTEND_URL}/dashboard?error=missing_params`
    );
  }

  const projectId = state;

  try {
    // 1. Exchange code for access token
    const response = await stripe.oauth.token({
      grant_type: "authorization_code",
      code,
    });

    const { stripe_user_id, access_token, refresh_token } = response;

    // 2. Check if this Stripe account is already connected to this project
    const existingIntegration = await prisma.integration.findFirst({
      where: {
        platformId: stripe_user_id,
        projectId,
      },
    });

    if (existingIntegration) {
      // Update existing integration
      await prisma.integration.update({
        where: { id: existingIntegration.id },
        data: {
          accessToken: access_token,
          refreshToken: refresh_token,
          isActive: true,
        },
      });

      console.log(
        `[API] Updated existing integration for Stripe account ${stripe_user_id}`
      );
      return res.redirect(
        `${process.env.FRONTEND_URL}/dashboard?success=reconnected`
      );
    }

    // 3. Create new Integration
    const integration = await prisma.integration.create({
      data: {
        provider: "stripe",
        platformId: stripe_user_id,
        accessToken: access_token, // ENCRYPT IN PRODUCTION!
        refreshToken: refresh_token,
        projectId: projectId,
        isActive: true,
        lastSyncStatus: "pending",
      },
    });

    console.log(
      `[API] Created integration ${integration.id} for project ${projectId}`
    );

    // 4. Trigger Backfill (async - don't wait)
    backfill.startBackfill(integration.id).catch((err) => {
      console.error("[API] Backfill trigger failed:", err);
    });

    // Redirect to frontend success page
    res.redirect(
      `${process.env.FRONTEND_URL}/dashboard?success=true&integration=${integration.id}`
    );
  } catch (err) {
    console.error("[API] Error in Stripe callback:", err);
    res.redirect(
      `${process.env.FRONTEND_URL}/dashboard?error=connection_failed`
    );
  }
});

/**
 * GET /api/integrations/:projectId
 *
 * List all integrations for a project
 */
router.get("/:projectId", async (req, res) => {
  const { projectId } = req.params;

  try {
    const integrations = await prisma.integration.findMany({
      where: { projectId },
      select: {
        id: true,
        provider: true,
        platformId: true,
        isActive: true,
        lastSyncAt: true,
        lastSyncStatus: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    res.json(integrations);
  } catch (error) {
    console.error("[API] Error fetching integrations:", error);
    res.status(500).json({ error: "Failed to fetch integrations" });
  }
});

/**
 * POST /api/integrations/:integrationId/sync
 *
 * Manually trigger a sync for an integration
 * Useful for refreshing data or after webhook issues
 */
router.post("/:integrationId/sync", async (req, res) => {
  const { integrationId } = req.params;

  try {
    // Verify integration exists
    const integration = await prisma.integration.findUnique({
      where: { id: integrationId },
    });

    if (!integration) {
      return res.status(404).json({ error: "Integration not found" });
    }

    if (!integration.isActive) {
      return res.status(400).json({ error: "Integration is not active" });
    }

    // Trigger sync (async)
    dailySync.syncSingleIntegration(integrationId).catch((err) => {
      console.error("[API] Manual sync failed:", err);
    });

    res.json({ message: "Sync started", integrationId });
  } catch (error) {
    console.error("[API] Error triggering sync:", error);
    res.status(500).json({ error: "Failed to trigger sync" });
  }
});

/**
 * POST /api/integrations/:integrationId/backfill
 *
 * Trigger a full backfill (re-sync all historical data)
 * Use sparingly - this is expensive
 */
router.post("/:integrationId/backfill", async (req, res) => {
  const { integrationId } = req.params;

  try {
    const integration = await prisma.integration.findUnique({
      where: { id: integrationId },
    });

    if (!integration) {
      return res.status(404).json({ error: "Integration not found" });
    }

    // Trigger backfill (async)
    backfill.startBackfill(integrationId).catch((err) => {
      console.error("[API] Backfill failed:", err);
    });

    res.json({ message: "Backfill started", integrationId });
  } catch (error) {
    console.error("[API] Error triggering backfill:", error);
    res.status(500).json({ error: "Failed to trigger backfill" });
  }
});

/**
 * DELETE /api/integrations/:integrationId
 *
 * Disconnect an integration (soft delete - marks as inactive)
 */
router.delete("/:integrationId", async (req, res) => {
  const { integrationId } = req.params;

  try {
    await prisma.integration.update({
      where: { id: integrationId },
      data: { isActive: false },
    });

    res.json({ message: "Integration disconnected" });
  } catch (error) {
    console.error("[API] Error disconnecting integration:", error);
    res.status(500).json({ error: "Failed to disconnect integration" });
  }
});

/**
 * GET /api/integrations/:integrationId/status
 *
 * Get sync status and stats for an integration
 * Returns format expected by frontend BackfillStatus interface
 */
router.get("/:integrationId/status", async (req, res) => {
  const { integrationId } = req.params;

  try {
    const integration = await prisma.integration.findUnique({
      where: { id: integrationId },
      select: {
        id: true,
        provider: true,
        isActive: true,
        lastSyncAt: true,
        lastSyncStatus: true,
      },
    });

    if (!integration) {
      return res.status(404).json({ error: "Integration not found" });
    }

    // Check for active backfill jobs (running status)
    const activeJob = await prisma.syncJob.findFirst({
      where: {
        integrationId,
        type: "backfill",
        status: "running",
      },
      orderBy: { startedAt: "desc" },
    });

    // Get most recent completed/failed job for error info
    const lastJob = await prisma.syncJob.findFirst({
      where: { integrationId },
      orderBy: { startedAt: "desc" },
    });

    // Get data counts for stats and progress estimation
    const [
      productCount,
      priceCount,
      customerCount,
      subscriptionCount,
      invoiceCount,
      chargeCount,
      syncCursor,
    ] = await Promise.all([
      prisma.product.count({ where: { integrationId } }),
      prisma.price.count({ where: { integrationId } }),
      prisma.customer.count({ where: { integrationId } }),
      prisma.subscription.count({ where: { integrationId } }),
      prisma.invoice.count({ where: { integrationId } }),
      prisma.charge.count({ where: { integrationId } }),
      prisma.syncCursor.findUnique({
        where: { integrationId },
        select: {
          lastInvoiceCreatedAt: true,
          lastChargeCreatedAt: true,
          lastRunAt: true,
        },
      }),
    ]);

    // Map lastSyncStatus to frontend expected status
    // Backend uses: "pending", "in_progress", "success", "failed"
    // Frontend expects: "pending", "running", "completed", "failed"
    let status = "pending";
    if (activeJob) {
      status = "running";
    } else if (integration.lastSyncStatus === "success") {
      status = "completed";
    } else if (integration.lastSyncStatus === "failed") {
      status = "failed";
    } else if (integration.lastSyncStatus === "in_progress") {
      status = "running";
    } else if (integration.lastSyncStatus === "pending") {
      status = "pending";
    }

    // Build progress info when running
    let progress = undefined;
    if (status === "running") {
      // Estimate progress based on what data has been synced
      // Backfill steps: products, prices, customers, subscriptions, invoices, movements, churn, charges
      const totalSteps = 8;
      let currentStep = 0;
      let stepName = "Starting...";

      if (productCount > 0) {
        currentStep = 1;
        stepName = "Syncing prices...";
      }
      if (priceCount > 0) {
        currentStep = 2;
        stepName = "Syncing customers...";
      }
      if (customerCount > 0) {
        currentStep = 3;
        stepName = "Syncing subscriptions...";
      }
      if (subscriptionCount > 0) {
        currentStep = 4;
        stepName = "Syncing invoices...";
      }
      if (invoiceCount > 0) {
        currentStep = 5;
        stepName = "Creating MRR movements...";
      }
      // Steps 6-7 (movements, churn) don't have direct counts easily available
      if (chargeCount > 0) {
        currentStep = 7;
        stepName = "Calculating snapshots...";
      }

      progress = {
        step: stepName,
        current: currentStep,
        total: totalSteps,
        percentage: Math.round((currentStep / totalSteps) * 100),
      };
    }

    // Build response matching BackfillStatus interface
    const response = {
      status,
      progress,
      stats: {
        products: productCount,
        prices: priceCount,
        customers: customerCount,
        subscriptions: subscriptionCount,
        invoices: invoiceCount,
        charges: chargeCount,
      },
      lastInvoiceCursorAt: syncCursor?.lastInvoiceCreatedAt || null,
      lastChargeCursorAt: syncCursor?.lastChargeCreatedAt || null,
      cursorLagHours:
        syncCursor?.lastRunAt
          ? Number(
              (
                (Date.now() - new Date(syncCursor.lastRunAt).getTime()) /
                (1000 * 60 * 60)
              ).toFixed(2)
            )
          : null,
    };

    // Add error if failed
    if (status === "failed" && lastJob?.error) {
      response.error = lastJob.error;
    }

    res.json(response);
  } catch (error) {
    console.error("[API] Error fetching integration status:", error);
    res.status(500).json({ error: "Failed to fetch integration status" });
  }
});

module.exports = router;
