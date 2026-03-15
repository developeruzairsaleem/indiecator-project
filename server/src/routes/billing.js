/**
 * Billing Routes
 * 
 * Handles Indiecator's own subscription billing via Stripe.
 * This is separate from the user's connected Stripe accounts.
 */

const express = require('express');
const router = express.Router();
const prisma = require('../lib/prisma');
const { handleAuthDatabaseError } = require('../lib/authDb');
const Stripe = require('stripe');

// This is Indiecator's own Stripe account (not the user's connected accounts)
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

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
    console.error("[Billing] Failed to validate Supabase token:", error.message);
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
    return handleAuthDatabaseError(res, 'Billing', error);
  }

  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  req.user = user;
  next();
}

/**
 * POST /api/billing/checkout
 * 
 * Create a Stripe Checkout session for subscription
 */
router.post('/checkout', authMiddleware, async (req, res) => {
  try {
    const { priceId } = req.body;

    if (!priceId) {
      return res.status(400).json({ error: 'priceId is required' });
    }

    // Get or create Stripe customer
    let customerId = req.user.stripeCustomerId;
    
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: req.user.email,
        name: req.user.name,
        metadata: {
          userId: req.user.id,
          supabaseId: req.user.supabaseId,
        },
      });
      
      customerId = customer.id;
      
      await prisma.user.update({
        where: { id: req.user.id },
        data: { stripeCustomerId: customerId },
      });
    }

    // Create checkout session
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      success_url: `${process.env.FRONTEND_URL}/dashboard?checkout=success`,
      cancel_url: `${process.env.FRONTEND_URL}/dashboard/settings/billing?checkout=cancelled`,
      subscription_data: {
        metadata: {
          userId: req.user.id,
        },
      },
    });

    res.json({ url: session.url });
  } catch (error) {
    console.error('[Billing] Checkout error:', error);
    res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

/**
 * POST /api/billing/portal
 * 
 * Create a Stripe Billing Portal session
 */
router.post('/portal', authMiddleware, async (req, res) => {
  try {
    if (!req.user.stripeCustomerId) {
      return res.status(400).json({ error: 'No billing account found' });
    }

    const session = await stripe.billingPortal.sessions.create({
      customer: req.user.stripeCustomerId,
      return_url: `${process.env.FRONTEND_URL}/dashboard/settings/billing`,
    });

    res.json({ url: session.url });
  } catch (error) {
    console.error('[Billing] Portal error:', error);
    res.status(500).json({ error: 'Failed to create portal session' });
  }
});

/**
 * POST /api/billing/webhook
 * 
 * Handle Stripe webhooks for subscription lifecycle
 */
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_BILLING_WEBHOOK_SECRET;

  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error('[Billing] Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        await handleCheckoutCompleted(session);
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const subscription = event.data.object;
        await handleSubscriptionUpdate(subscription);
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object;
        await handleSubscriptionCanceled(subscription);
        break;
      }

      case 'invoice.paid': {
        const invoice = event.data.object;
        await handleInvoicePaid(invoice);
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        await handlePaymentFailed(invoice);
        break;
      }

      default:
        console.log(`[Billing] Unhandled event type: ${event.type}`);
    }

    res.json({ received: true });
  } catch (error) {
    console.error('[Billing] Webhook processing error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

async function handleCheckoutCompleted(session) {
  const customerId = session.customer;
  const subscriptionId = session.subscription;

  const user = await prisma.user.findFirst({
    where: { stripeCustomerId: customerId },
  });

  if (!user) {
    console.error('[Billing] User not found for customer:', customerId);
    return;
  }

  // Get subscription details
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      stripeSubscriptionId: subscriptionId,
      stripePriceId: subscription.items.data[0]?.price.id,
      subscriptionStatus: 'active',
      currentPeriodEnd: new Date(subscription.current_period_end * 1000),
    },
  });

  console.log('[Billing] Checkout completed for user:', user.id);
}

async function handleSubscriptionUpdate(subscription) {
  const customerId = subscription.customer;

  const user = await prisma.user.findFirst({
    where: { stripeCustomerId: customerId },
  });

  if (!user) {
    console.error('[Billing] User not found for customer:', customerId);
    return;
  }

  const status = subscription.status === 'active' || subscription.status === 'trialing'
    ? 'active'
    : subscription.status === 'past_due'
    ? 'past_due'
    : subscription.status === 'canceled'
    ? 'canceled'
    : 'expired';

  await prisma.user.update({
    where: { id: user.id },
    data: {
      stripeSubscriptionId: subscription.id,
      stripePriceId: subscription.items.data[0]?.price.id,
      subscriptionStatus: status,
      currentPeriodEnd: new Date(subscription.current_period_end * 1000),
    },
  });

  console.log('[Billing] Subscription updated for user:', user.id, status);
}

async function handleSubscriptionCanceled(subscription) {
  const customerId = subscription.customer;

  const user = await prisma.user.findFirst({
    where: { stripeCustomerId: customerId },
  });

  if (!user) {
    console.error('[Billing] User not found for customer:', customerId);
    return;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      subscriptionStatus: 'canceled',
      stripeSubscriptionId: null,
    },
  });

  console.log('[Billing] Subscription canceled for user:', user.id);
}

async function handleInvoicePaid(invoice) {
  if (!invoice.subscription) return;

  const subscription = await stripe.subscriptions.retrieve(invoice.subscription);
  await handleSubscriptionUpdate(subscription);
}

async function handlePaymentFailed(invoice) {
  const customerId = invoice.customer;

  const user = await prisma.user.findFirst({
    where: { stripeCustomerId: customerId },
  });

  if (!user) return;

  await prisma.user.update({
    where: { id: user.id },
    data: {
      subscriptionStatus: 'past_due',
    },
  });

  console.log('[Billing] Payment failed for user:', user.id);
}

module.exports = router;
