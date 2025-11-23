const prisma = require('../src/lib/prisma');
const metrics = require('../src/services/metrics');
const { subMonths, addMonths, startOfDay } = require('date-fns');

async function test() {
  console.log('Starting Metrics Verification...');

  // 1. Setup Data
  const user = await prisma.user.create({
    data: { email: `test_${Date.now()}@example.com` }
  });

  const project = await prisma.project.create({
    data: {
      name: 'Test Project',
      userId: user.id
    }
  });

  const integration = await prisma.integration.create({
    data: {
      provider: 'stripe',
      projectId: project.id,
      isActive: true
    }
  });

  const customer = await prisma.customer.create({
    data: {
      platformId: 'cus_test',
      integrationId: integration.id,
      projectId: project.id,
      name: 'Test Customer'
    }
  });

  // Invoice 1: Starts 6 months ago, lasts 1 month. Amount $100 (10000 cents)
  const date1 = subMonths(new Date(), 6);
  await prisma.transaction.create({
    data: {
      platformId: 'inv_1',
      type: 'invoice',
      status: 'paid',
      amount: 10000,
      currency: 'usd',
      date: date1,
      periodStart: date1,
      periodEnd: addMonths(date1, 1),
      projectId: project.id,
      integrationId: integration.id,
      customerId: customer.id
    }
  });

  // Invoice 2: Starts 5 months ago, lasts 1 month. Amount $120 (12000 cents)
  // Represents an upgrade or renewal
  const date2 = addMonths(date1, 1);
  await prisma.transaction.create({
    data: {
      platformId: 'inv_2',
      type: 'invoice',
      status: 'paid',
      amount: 12000,
      currency: 'usd',
      date: date2,
      periodStart: date2,
      periodEnd: addMonths(date2, 1),
      projectId: project.id,
      integrationId: integration.id,
      customerId: customer.id
    }
  });

  // 2. Run Calculation
  await metrics.recalculateHistory(project.id);

  // 3. Verify Results
  // Check date1 (6 months ago)
  const metric1 = await prisma.dailyMetric.findUnique({
    where: {
      date_projectId: {
        date: startOfDay(date1),
        projectId: project.id
      }
    }
  });

  console.log(`\nMetric for ${date1.toISOString().split('T')[0]}:`);
  console.log(`Expected MRR: ~10000`);
  console.log(`Actual MRR: ${metric1?.mrr}`);

  // Check date2 (5 months ago)
  const metric2 = await prisma.dailyMetric.findUnique({
    where: {
      date_projectId: {
        date: startOfDay(date2),
        projectId: project.id
      }
    }
  });

  console.log(`\nMetric for ${date2.toISOString().split('T')[0]}:`);
  console.log(`Expected MRR: ~12000`);
  console.log(`Actual MRR: ${metric2?.mrr}`);

  // Check date3 (4 months ago - expired)
  const date3 = addMonths(date2, 1);
  const metric3 = await prisma.dailyMetric.findUnique({
    where: {
      date_projectId: {
        date: startOfDay(date3),
        projectId: project.id
      }
    }
  });
        
  console.log(`\nMetric for ${date3.toISOString().split('T')[0]}:`);
  console.log(`Expected MRR: 0`);
  console.log(`Actual MRR: ${metric3?.mrr || 0}`);

  console.log('\nVerification Complete.');
}

test()
  .catch(e => console.error(e))
  .finally(async () => {
    await prisma.$disconnect();
  });
