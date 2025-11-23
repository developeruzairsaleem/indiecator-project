const express = require('express');
const router = express.Router();
const stripe = require('../lib/stripe');
const prisma = require('../lib/prisma');
const backfill = require('../services/backfill');

// POST /api/integrations/stripe/connect
// Generates the OAuth link for the user to connect their Stripe account
router.post('/stripe/connect', async (req, res) => {
  const { projectId } = req.body;

  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required' });
  }

  try {
    const state = projectId; // Simple state for now, should be signed/encrypted in prod
    
    const url = stripe.oauth.authorizeUrl({
      response_type: 'code',
      scope: 'read_write', // We only need read access for metrics
      state: state,
      client_id: process.env.STRIPE_CLIENT_ID,
      redirect_uri: process.env.STRIPE_REDIRECT_URI,
    });

    res.json({ url });
  } catch (error) {
    console.error('Error generating Stripe connect URL:', error);
    res.status(500).json({ error: 'Failed to generate connect URL' });
  }
});

// GET /api/integrations/stripe/callback
// Handles the redirect from Stripe
router.get('/stripe/callback', async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    return res.status(400).json({ error: `Stripe error: ${error}` });
  }

  if (!code || !state) {
    return res.status(400).json({ error: 'Missing code or state' });
  }

  const projectId = state;

  try {
    // 1. Exchange code for access token
    const response = await stripe.oauth.token({
      grant_type: 'authorization_code',
      code,
    });

    const { stripe_user_id, access_token, refresh_token } = response;






    // 2. Save Integration to DB
    const integration = await prisma.integration.create({
      data: {
        provider: 'stripe',
        platformId: stripe_user_id,
        accessToken: access_token, // In prod, encrypt this!
        refreshToken: refresh_token, // In prod, encrypt this!
        projectId: String(projectId),
        isActive: true,
      },
    });

    // 3. Trigger Backfill (Async)
    backfill.startBackfill(integration.id).catch(err => {
        console.error('Backfill trigger failed:', err);
    });
    
    console.log(`Integration created for project ${projectId}. Triggering backfill...`);

    // Redirect to frontend success page
    res.redirect('http://localhost:3000/dashboard?success=true'); 
  } catch (err) {
    console.error('Error in Stripe callback:', err);
    res.status(500).json({ error: 'Failed to complete integration' });
  }
});

module.exports = router;
