const stripe = require('../lib/stripe');
const prisma = require('../lib/prisma');
const metrics = require('./metrics');

async function startBackfill(integrationId) {
  console.log(`Starting backfill for integration ${integrationId}`);
  
  try {
    const integration = await prisma.integration.findUnique({
      where: { id: integrationId },
    });

    if (!integration) {
      throw new Error('Integration not found');
    }

    const {  accessToken, projectId } = integration;

    // 1. Sync Customers
    console.log('Syncing customers...');
    await syncCustomers(projectId, integrationId, accessToken);

    // 2. Sync Subscriptions (Active & Canceled)
    console.log('Syncing subscriptions...');
    await syncSubscriptions(projectId, integrationId, accessToken);

    // 3. Sync Invoices (Historical Data Source)
    console.log('Syncing invoices...');
    await syncInvoices(projectId, integrationId, accessToken);

    // 4. Calculate Historical Metrics
    console.log('Calculating historical metrics...');
    await metrics.recalculateHistory(projectId);

    console.log(`Backfill completed for ${integration.platformId}`);
  } catch (error) {
    console.error(`Backfill failed for integration ${integrationId}:`, error);
  }
}

async function syncCustomers(projectId, integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let page = 0;

  while (hasMore) {
    page++;
    console.log(`Fetching customers page ${page}...`);
    const customers = await stripe.customers.list({
      limit: 100,
      starting_after: startingAfter,
    }, { apiKey: accessToken });

    console.log(`Page ${page}: Fetched ${customers.data.length} customers.`);
    if (customers.data.length > 0) {
        console.log(`  First: ${customers.data[0].id} (${new Date(customers.data[0].created * 1000).toISOString()})`);
        console.log(`  Last:  ${customers.data[customers.data.length - 1].id} (${new Date(customers.data[customers.data.length - 1].created * 1000).toISOString()})`);
    }

    for (const customer of customers.data) {
      await prisma.customer.upsert({
        where: {
          platformId_integrationId: {
            platformId: customer.id,
            integrationId: integrationId,
          }
        },
        update: {
          email: customer.email,
          name: customer.name,
          country: customer.address?.country,
        },
        create: {
          platformId: customer.id,
          integrationId: integrationId,
          projectId: projectId,
          email: customer.email,
          name: customer.name,
          country: customer.address?.country,
          stripeCreatedAt: new Date(customer.created * 1000),
        },
      });
    }

    hasMore = customers.has_more;
    if (hasMore) {
      startingAfter = customers.data[customers.data.length - 1].id;
    }
  }
}

async function syncSubscriptions(projectId, integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let page = 0;

  while (hasMore) {
    page++;
    console.log(`Fetching subscriptions page ${page}...`);
    const subscriptions = await stripe.subscriptions.list({
      limit: 100,
      status: 'all', // Fetch active, canceled, past_due, etc.
      starting_after: startingAfter,
    }, { apiKey: accessToken });

    console.log(`Page ${page}: Fetched ${subscriptions.data.length} subscriptions.`);
    if (subscriptions.data.length > 0) {
        console.log(`  First: ${subscriptions.data[0].id} (Start: ${new Date(subscriptions.data[0].start_date * 1000).toISOString()})`);
        console.log(`  Last:  ${subscriptions.data[subscriptions.data.length - 1].id} (Start: ${new Date(subscriptions.data[subscriptions.data.length - 1].start_date * 1000).toISOString()})`);
    }

    for (const sub of subscriptions.data) {
      // Find local customer
      const customer = await prisma.customer.findUnique({
        where: {
          platformId_integrationId: {
            platformId: sub.customer,
            integrationId: integrationId,
          }
        }
      });

      if (!customer) {
        console.warn(`Customer ${sub.customer} not found for subscription ${sub.id}, skipping.`);
        continue;
      }

      await prisma.subscription.upsert({
        where: {
          platformId_integrationId: {
            platformId: sub.id,
            integrationId: integrationId,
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
          integrationId: integrationId,
          projectId: projectId,
          customerId: customer.id,
          status: sub.status,
          amount: sub.items.data[0]?.price.unit_amount || 0, // Simplified: taking first item
          currency: sub.currency,
          interval: sub.items.data[0]?.price.recurring?.interval,
          quantity: sub.items.data[0]?.quantity || 1,
          currentPeriodStart: new Date(sub.current_period_start * 1000),
          currentPeriodEnd: new Date(sub.current_period_end * 1000),
          canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
          startedAt: new Date(sub.start_date * 1000),
        },
      });
    }

    hasMore = subscriptions.has_more;
    if (hasMore) {
      startingAfter = subscriptions.data[subscriptions.data.length - 1].id;
    }
  }
}

async function syncInvoices(projectId, integrationId, accessToken) {
  let hasMore = true;
  let startingAfter = undefined;
  let page = 0;

  while (hasMore) {
    page++;
    console.log(`Fetching invoices page ${page}...`);
    const invoices = await stripe.invoices.list({
      limit: 100,
      status: 'paid', // Only care about paid invoices for revenue
      starting_after: startingAfter,
    }, { apiKey: accessToken });

    console.log(`Page ${page}: Fetched ${invoices.data.length} invoices.`);
    if (invoices.data.length > 0) {
        console.log(`  First: ${invoices.data[0].id} (${new Date(invoices.data[0].created * 1000).toISOString()})`);
        console.log(`  Last:  ${invoices.data[invoices.data.length - 1].id} (${new Date(invoices.data[invoices.data.length - 1].created * 1000).toISOString()})`);
    }

    for (const invoice of invoices.data) {
       // Find local customer
       const customer = await prisma.customer.findUnique({
        where: {
          platformId_integrationId: {
            platformId: invoice.customer,
            integrationId: integrationId,
          }
        }
      });

      if (!customer) {
          console.warn(`Customer ${invoice.customer} not found for invoice ${invoice.id}, skipping.`);
          continue;
      }

      // Check if exists
      const existing = await prisma.transaction.findFirst({
        where: { 
            platformId: invoice.id, 
            integrationId: integrationId 
        }
      });

      if (!existing) {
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
                projectId: projectId,
                integrationId: integrationId,
                customerId: customer.id,
            }
        });
      }
    }

    hasMore = invoices.has_more;
    if (hasMore) {
      startingAfter = invoices.data[invoices.data.length - 1].id;
    }
  }
}

module.exports = {
  startBackfill,
};
