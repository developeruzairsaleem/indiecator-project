const express = require('express');
const router = express.Router();
const stripe = require('../lib/stripe');
const prisma = require('../lib/prisma');

// POST /api/webhooks/stripe
router.post('/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error(`Webhook signature verification failed: ${err.message}`);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Handle the event
  try {
    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await handleSubscriptionUpdate(event.data.object);
        break;
      case 'invoice.payment_succeeded':
        await handleInvoicePaymentSucceeded(event.data.object);
        break;
      default:
        console.log(`Unhandled event type ${event.type}`);
    }
  } catch (err) {
    console.error(`Error handling event ${event.type}:`, err);
    return res.status(500).send('Internal Server Error');
  }

  res.json({ received: true });
});

async function handleSubscriptionUpdate(sub) {
    // Find integration by platformId (sub.id) or customer
    // We need to find the integration to get projectId.
    // sub.customer gives us the customer platformId.
    // We can find the local customer first.
    
    // Since we don't have integrationId in the webhook event directly (it comes from the account connected),
    // we might need to rely on the fact that we can find the customer by platformId.
    // BUT, platformId might not be unique across different integrations if we support multiple accounts?
    // Actually, Stripe IDs are unique globally (cus_...).
    
    const customer = await prisma.customer.findFirst({
        where: { platformId: sub.customer }
    });
    
    if (!customer) {
        console.log(`Customer ${sub.customer} not found for subscription ${sub.id}`);
        return;
    }
    
    await prisma.subscription.upsert({
        where: {
            platformId_integrationId: {
                platformId: sub.id,
                integrationId: customer.integrationId
            }
        },
        update: {
            status: sub.status,
            currentPeriodStart: new Date(sub.current_period_start * 1000),
            currentPeriodEnd: new Date(sub.current_period_end * 1000),
            canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
        },
        create: {
            platformId: sub.id,
            integrationId: customer.integrationId,
            projectId: customer.projectId,
            customerId: customer.id,
            status: sub.status,
            amount: sub.items.data[0]?.price.unit_amount || 0,
            currency: sub.currency,
            interval: sub.items.data[0]?.price.recurring?.interval,
            quantity: sub.items.data[0]?.quantity || 1,
            currentPeriodStart: new Date(sub.current_period_start * 1000),
            currentPeriodEnd: new Date(sub.current_period_end * 1000),
            canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
            startedAt: new Date(sub.start_date * 1000),
        }
    });
}

async function handleInvoicePaymentSucceeded(invoice) {
    if (!invoice.customer) return;
    
    const customer = await prisma.customer.findFirst({
        where: { platformId: invoice.customer }
    });
    
    if (!customer) return;
    
    // Create Transaction
    await prisma.transaction.create({
        data: {
            platformId: invoice.id,
            type: 'invoice',
            status: invoice.status,
            amount: invoice.amount_paid,
            currency: invoice.currency,
            date: new Date(invoice.created * 1000),
            periodStart: new Date(invoice.period_start * 1000),
            periodEnd: new Date(invoice.period_end * 1000),
            projectId: customer.projectId,
            integrationId: customer.integrationId,
            customerId: customer.id,
        }
    });
    
    // Update Metrics for today
    const metrics = require('../services/metrics');
    await metrics.calculateDailyMetrics(customer.projectId, new Date());
}

module.exports = router;
