/**
 * Auth Routes
 * 
 * Handles user authentication and sync with Supabase.
 * Users authenticate via Supabase (Google OAuth, email/password)
 * and we sync their info to our database.
 */

const express = require('express');
const router = express.Router();
const prisma = require('../lib/prisma');
const { verifySupabaseAccessToken } = require('../lib/requestAuth');
const { isEcbSupportedCurrency } = require('../lib/ecbSupportedCurrencies');

/**
 * Middleware to verify Supabase auth token
 */
async function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  
  if (!token) {
    return res.status(401).json({ error: 'No token provided' });
  }

  try {
    const payload = await verifySupabaseAccessToken(token);
    if (!payload?.sub) {
      return res.status(401).json({ error: 'Invalid token' });
    }
    req.authToken = token;
    req.auth = payload;
    next();
  } catch (error) {
    console.error('[Auth] Token verification error:', error.message);
    return res.status(500).json({ error: 'Auth configuration error' });
  }
}

/**
 * POST /api/auth/sync
 * 
 * Sync user from Supabase to our database.
 * Called after successful Supabase auth to ensure user exists in our DB.
 */
router.post('/sync', authMiddleware, async (req, res) => {
  try {
    const { email, name, avatarUrl } = req.body;
    const supabaseId = req.auth?.sub;

    if (!supabaseId || !email) {
      return res.status(400).json({ error: 'Verified user and email are required' });
    }

    // Find or create user
    let user = await prisma.user.findUnique({
      where: { supabaseId },
    });

    if (!user) {
      // Check if user exists by email (could have been created before Supabase integration)
      user = await prisma.user.findUnique({
        where: { email },
      });

      if (user) {
        // Link existing user to Supabase
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            supabaseId,
            name: name || user.name,
            avatarUrl: avatarUrl || user.avatarUrl,
          },
        });
      } else {
        // Create new user with trial
        const trialStartedAt = new Date();
        const trialEndsAt = new Date(trialStartedAt);
        trialEndsAt.setDate(trialEndsAt.getDate() + 14); // 14-day trial

        user = await prisma.user.create({
          data: {
            supabaseId,
            email,
            name,
            avatarUrl,
            trialStartedAt,
            trialEndsAt,
            subscriptionStatus: 'trialing',
          },
        });
      }
    } else {
      // Update existing user
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          name: name || user.name,
          avatarUrl: avatarUrl || user.avatarUrl,
        },
      });
    }

    res.json(user);
  } catch (error) {
    console.error('[Auth] Sync error:', error);
    res.status(500).json({ error: 'Failed to sync user' });
  }
});

/**
 * GET /api/auth/me
 * 
 * Get current user info
 */
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const supabaseId = req.auth?.sub;

    const user = await prisma.user.findUnique({
      where: { supabaseId },
      include: {
        projects: {
          include: {
            integrations: true,
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error('[Auth] Get user error:', error);
    res.status(500).json({ error: 'Failed to get user' });
  }
});

/**
 * PATCH /api/auth/me/preferences
 *
 * Update user-level preferences such as reporting currency and display name.
 */
router.patch('/me/preferences', authMiddleware, async (req, res) => {
  try {
    const { name, reportingCurrency } = req.body;
    const supabaseId = req.auth?.sub;

    const user = await prisma.user.findUnique({
      where: { supabaseId },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const data = {};
    if (typeof name === 'string') {
      data.name = name.trim() || null;
    }
    if (typeof reportingCurrency === 'string' && reportingCurrency.trim()) {
      const normalizedReportingCurrency = reportingCurrency.trim().toUpperCase();
      if (!isEcbSupportedCurrency(normalizedReportingCurrency)) {
        return res.status(400).json({
          error: 'Reporting currency must be ECB-supported',
          code: 'unsupported_reporting_currency',
        });
      }
      data.reportingCurrency = normalizedReportingCurrency;
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data,
      include: {
        projects: {
          include: {
            integrations: true,
          },
        },
      },
    });

    res.json(updated);
  } catch (error) {
    console.error('[Auth] Update preferences error:', error);
    res.status(500).json({ error: 'Failed to update preferences' });
  }
});

module.exports = router;
