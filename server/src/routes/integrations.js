/**
 * Integrations Routes
 *
 * Handles connecting payment providers (Stripe) via OAuth.
 */

const express = require("express");
const router = express.Router();
const stripe = require("../lib/stripe");
const prisma = require("../lib/prisma");
const { handleAuthDatabaseError } = require("../lib/authDb");
const backfill = require("../services/backfill");
const dailySync = require("../services/dailySync");
const { buildSyncStatusPayload } = require("../services/syncJobState");

async function resolveSupabaseUserFromToken(token) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseApiKey =
    process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseApiKey) {
    throw new Error(
      "Supabase auth config missing. Set SUPABASE_URL and SUPABASE_ANON_KEY/SUPABASE_SERVICE_ROLE_KEY."
    );
  }

  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: supabaseApiKey,
    },
  });

  if (!response.ok) {
    return null;
  }

  return response.json();
}

async function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace("Bearer ", "");

  if (!token) {
    return res.status(401).json({ error: "No token provided" });
  }

  let supabaseUser = null;
  try {
    supabaseUser = await resolveSupabaseUserFromToken(token);
  } catch (error) {
    console.error("[Integrations] Failed to validate Supabase token:", error.message);
    return res.status(500).json({ error: "Auth configuration error" });
  }

  if (!supabaseUser?.id) {
    return res.status(401).json({ error: "Invalid token" });
  }

  let user = null;
  try {
    user = await prisma.user.findUnique({
      where: { supabaseId: supabaseUser.id },
    });
  } catch (error) {
    return handleAuthDatabaseError(res, "Integrations", error);
  }

  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }

  req.user = user;
  next();
}

async function loadOwnedProject(projectId, userId) {
  return prisma.project.findFirst({
    where: { id: projectId, userId },
    select: { id: true, userId: true, name: true },
  });
}

async function loadOwnedIntegration(integrationId, userId) {
  const integration = await prisma.integration.findUnique({
    where: { id: integrationId },
    include: {
      project: {
        select: { id: true, userId: true, name: true },
      },
    },
  });

  if (!integration || integration.project.userId !== userId) {
    return null;
  }

  return integration;
}

async function getLatestSyncJob(integrationId) {
  const activeJob = await prisma.syncJob.findFirst({
    where: {
      integrationId,
      type: { in: ["backfill", "restate", "daily"] },
      status: "running",
    },
    orderBy: { startedAt: "desc" },
  });

  if (activeJob) {
    return activeJob;
  }

  return prisma.syncJob.findFirst({
    where: {
      integrationId,
      type: { in: ["backfill", "restate", "daily"] },
    },
    orderBy: { startedAt: "desc" },
  });
}

router.post("/stripe/connect", authMiddleware, async (req, res) => {
  const { projectId } = req.body;

  if (!projectId) {
    return res.status(400).json({ error: "projectId is required" });
  }

  try {
    const project = await loadOwnedProject(projectId, req.user.id);

    if (!project) {
      return res.status(404).json({ error: "Project not found" });
    }

    const state = projectId;
    const url = stripe.oauth.authorizeUrl({
      response_type: "code",
      scope: "read_write",
      state,
      client_id: process.env.STRIPE_CLIENT_ID,
      redirect_uri: process.env.STRIPE_REDIRECT_URI,
    });

    res.json({ url });
  } catch (error) {
    console.error("[API] Error generating Stripe connect URL:", error);
    res.status(500).json({ error: "Failed to generate connect URL" });
  }
});

router.get("/stripe/callback", async (req, res) => {
  const { code, state, error: stripeError } = req.query;
  const projectId = String(state || "");
  const projectRoute = `${process.env.FRONTEND_URL}/dashboard/projects/${projectId}/integrations`;

  if (stripeError) {
    console.error("[API] Stripe OAuth error:", stripeError);
    return res.redirect(`${projectRoute}/connect?error=${stripeError}`);
  }

  if (!code || !state) {
    return res.redirect(
      `${process.env.FRONTEND_URL}/dashboard?error=missing_params`
    );
  }

  try {
    const response = await stripe.oauth.token({
      grant_type: "authorization_code",
      code,
    });

    const { stripe_user_id, access_token, refresh_token } = response;

    const existingIntegration = await prisma.integration.findFirst({
      where: {
        platformId: stripe_user_id,
        projectId,
      },
    });

    if (existingIntegration) {
      await prisma.integration.update({
        where: { id: existingIntegration.id },
        data: {
          accessToken: access_token,
          refreshToken: refresh_token,
          isActive: true,
          lastSyncStatus: "pending",
        },
      });

      console.log(
        `[API] Updated existing integration for Stripe account ${stripe_user_id}`
      );
      return res.redirect(`${projectRoute}?success=reconnected`);
    }

    const integration = await prisma.integration.create({
      data: {
        provider: "stripe",
        platformId: stripe_user_id,
        accessToken: access_token,
        refreshToken: refresh_token,
        projectId,
        isActive: true,
        lastSyncStatus: "pending",
      },
    });

    console.log(
      `[API] Created integration ${integration.id} for project ${projectId}`
    );

    backfill.startBackfill(integration.id).catch((err) => {
      console.error("[API] Backfill trigger failed:", err);
    });

    return res.redirect(
      `${process.env.FRONTEND_URL}/dashboard/projects/${projectId}/integrations/${integration.id}?success=connected`
    );
  } catch (err) {
    console.error("[API] Error in Stripe callback:", err);
    return res.redirect(`${projectRoute}/connect?error=connection_failed`);
  }
});

router.get("/:projectId", authMiddleware, async (req, res) => {
  const { projectId } = req.params;

  try {
    const project = await loadOwnedProject(projectId, req.user.id);
    if (!project) {
      return res.status(404).json({ error: "Project not found" });
    }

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

router.post("/:integrationId/sync", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;

  try {
    const integration = await loadOwnedIntegration(integrationId, req.user.id);

    if (!integration) {
      return res.status(404).json({ error: "Integration not found" });
    }

    if (!integration.isActive) {
      return res.status(400).json({ error: "Integration is not active" });
    }

    dailySync.syncSingleIntegration(integrationId).catch((err) => {
      console.error("[API] Manual sync failed:", err);
    });

    res.status(202).json({ message: "Sync started", integrationId });
  } catch (error) {
    console.error("[API] Error triggering sync:", error);
    res.status(500).json({ error: "Failed to trigger sync" });
  }
});

router.post("/:integrationId/backfill", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;

  try {
    const integration = await loadOwnedIntegration(integrationId, req.user.id);

    if (!integration) {
      return res.status(404).json({ error: "Integration not found" });
    }

    backfill.startBackfill(integrationId).catch((err) => {
      console.error("[API] Backfill failed:", err);
    });

    res.status(202).json({ message: "Backfill started", integrationId });
  } catch (error) {
    console.error("[API] Error triggering backfill:", error);
    res.status(500).json({ error: "Failed to trigger backfill" });
  }
});

router.delete("/:integrationId", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;

  try {
    const integration = await loadOwnedIntegration(integrationId, req.user.id);
    if (!integration) {
      return res.status(404).json({ error: "Integration not found" });
    }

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

router.get("/:integrationId/status", authMiddleware, async (req, res) => {
  const { integrationId } = req.params;

  try {
    const integration = await loadOwnedIntegration(integrationId, req.user.id);

    if (!integration) {
      return res.status(404).json({ error: "Integration not found" });
    }

    const [syncJob, syncCursor] = await Promise.all([
      getLatestSyncJob(integrationId),
      prisma.syncCursor.findUnique({
        where: { integrationId },
        select: {
          lastInvoiceCreatedAt: true,
          lastChargeCreatedAt: true,
          lastRunAt: true,
        },
      }),
    ]);

    const response = {
      ...buildSyncStatusPayload(integration, syncJob),
      integration: {
        id: integration.id,
        provider: integration.provider,
        platformId: integration.platformId,
        isActive: integration.isActive,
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

    res.json(response);
  } catch (error) {
    console.error("[API] Error fetching integration status:", error);
    res.status(500).json({ error: "Failed to fetch integration status" });
  }
});

module.exports = router;
