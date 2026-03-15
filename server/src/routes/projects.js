/**
 * Projects Routes
 * 
 * CRUD operations for projects.
 * Projects are business/products that users want to track.
 */

const express = require('express');
const router = express.Router();
const prisma = require('../lib/prisma');
const { handleAuthDatabaseError } = require('../lib/authDb');
const { buildSyncStatusPayload } = require('../services/syncJobState');
const {
  buildProjectIntegrationOverview,
  summarizeProjectIntegrationOverview,
} = require('../services/integrationOverview');

/**
 * Middleware to verify auth and get user
 */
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
  const token = req.headers.authorization?.replace('Bearer ', '');
  
  if (!token) {
    return res.status(401).json({ error: 'No token provided' });
  }

  let supabaseUser = null;
  try {
    supabaseUser = await resolveSupabaseUserFromToken(token);
  } catch (error) {
    console.error("[Projects] Failed to validate Supabase token:", error.message);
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
    return handleAuthDatabaseError(res, 'Projects', error);
  }

  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  req.user = user;
  next();
}

async function loadOwnedProject(projectId, userId) {
  return prisma.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
    select: {
      id: true,
      name: true,
      userId: true,
    },
  });
}

/**
 * GET /api/projects
 * 
 * Get all projects for the current user
 */
router.get('/', authMiddleware, async (req, res) => {
  try {
    const projects = await prisma.project.findMany({
      where: { userId: req.user.id },
      include: {
        integrations: {
          select: {
            id: true,
            provider: true,
            platformId: true,
            isActive: true,
            lastSyncAt: true,
            lastSyncStatus: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(projects);
  } catch (error) {
    console.error('[Projects] Get all error:', error);
    res.status(500).json({ error: 'Failed to get projects' });
  }
});

router.get('/:id/integrations', authMiddleware, async (req, res) => {
  try {
    const project = await loadOwnedProject(req.params.id, req.user.id);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const integrations = await prisma.integration.findMany({
      where: { projectId: project.id },
      select: {
        id: true,
        provider: true,
        platformId: true,
        isActive: true,
        lastSyncAt: true,
        lastSyncStatus: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(integrations);
  } catch (error) {
    console.error('[Projects] Get integrations error:', error);
    res.status(500).json({ error: 'Failed to get project integrations' });
  }
});

router.get('/:id/integrations/statuses', authMiddleware, async (req, res) => {
  try {
    const project = await loadOwnedProject(req.params.id, req.user.id);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const integrations = await prisma.integration.findMany({
      where: { projectId: project.id },
      select: {
        id: true,
        provider: true,
        platformId: true,
        isActive: true,
        lastSyncAt: true,
        lastSyncStatus: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const integrationIds = integrations.map((integration) => integration.id);
    const syncJobs = integrationIds.length
      ? await prisma.syncJob.findMany({
          where: {
            integrationId: { in: integrationIds },
            type: { in: ['backfill', 'restate', 'daily'] },
          },
          orderBy: [{ integrationId: 'asc' }, { startedAt: 'desc' }],
        })
      : [];

    const latestJobByIntegration = new Map();
    for (const job of syncJobs) {
      if (!latestJobByIntegration.has(job.integrationId)) {
        latestJobByIntegration.set(job.integrationId, job);
      } else {
        const existing = latestJobByIntegration.get(job.integrationId);
        if (existing.status !== 'running' && job.status === 'running') {
          latestJobByIntegration.set(job.integrationId, job);
        }
      }
    }

    const statuses = integrations.map((integration) => ({
      integration: {
        id: integration.id,
        provider: integration.provider,
        platformId: integration.platformId,
        isActive: integration.isActive,
        createdAt: integration.createdAt,
      },
      ...buildSyncStatusPayload(
        integration,
        latestJobByIntegration.get(integration.id) || null
      ),
    }));

    res.json(statuses);
  } catch (error) {
    console.error('[Projects] Get integration statuses error:', error);
    res.status(500).json({ error: 'Failed to get project integration statuses' });
  }
});

router.get('/:id/integrations/overview', authMiddleware, async (req, res) => {
  try {
    const project = await loadOwnedProject(req.params.id, req.user.id);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const integrations = await buildProjectIntegrationOverview(project.id);

    res.json({
      project: {
        id: project.id,
        name: project.name,
      },
      summary: summarizeProjectIntegrationOverview(integrations),
      integrations,
    });
  } catch (error) {
    console.error('[Projects] Get integration overview error:', error);
    res.status(500).json({ error: 'Failed to get project integration overview' });
  }
});

/**
 * GET /api/projects/:id
 * 
 * Get a specific project
 */
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const project = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        userId: req.user.id,
      },
      include: {
        integrations: {
          select: {
            id: true,
            provider: true,
            platformId: true,
            isActive: true,
            lastSyncAt: true,
            lastSyncStatus: true,
            createdAt: true,
          },
        },
      },
    });

    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    res.json(project);
  } catch (error) {
    console.error('[Projects] Get one error:', error);
    res.status(500).json({ error: 'Failed to get project' });
  }
});

/**
 * POST /api/projects
 * 
 * Create a new project
 */
router.post('/', authMiddleware, async (req, res) => {
  try {
    const { name, homeCurrency = 'USD', timezone = 'UTC' } = req.body;

    if (!name || name.trim().length === 0) {
      return res.status(400).json({ error: 'Project name is required' });
    }

    const project = await prisma.project.create({
      data: {
        name: name.trim(),
        homeCurrency,
        timezone,
        userId: req.user.id,
      },
      include: {
        integrations: true,
      },
    });

    res.status(201).json(project);
  } catch (error) {
    console.error('[Projects] Create error:', error);
    res.status(500).json({ error: 'Failed to create project' });
  }
});

/**
 * PUT /api/projects/:id
 * 
 * Update a project
 */
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { name, homeCurrency, timezone } = req.body;

    // Verify ownership
    const existing = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        userId: req.user.id,
      },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const project = await prisma.project.update({
      where: { id: req.params.id },
      data: {
        ...(name && { name: name.trim() }),
        ...(homeCurrency && { homeCurrency }),
        ...(timezone && { timezone }),
      },
      include: {
        integrations: true,
      },
    });

    res.json(project);
  } catch (error) {
    console.error('[Projects] Update error:', error);
    res.status(500).json({ error: 'Failed to update project' });
  }
});

/**
 * DELETE /api/projects/:id
 * 
 * Delete a project and all its data
 */
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    // Verify ownership
    const existing = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        userId: req.user.id,
      },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Project not found' });
    }

    // Delete project (cascades to integrations and all data)
    await prisma.project.delete({
      where: { id: req.params.id },
    });

    res.json({ success: true });
  } catch (error) {
    console.error('[Projects] Delete error:', error);
    res.status(500).json({ error: 'Failed to delete project' });
  }
});

module.exports = router;
