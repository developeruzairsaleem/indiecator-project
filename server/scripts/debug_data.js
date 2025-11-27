
const prisma = require('../src/lib/prisma');

async function main() {
  const projectId = 'test-project-id'; // The hardcoded ID from the frontend/recalc script

  console.log('--- Debugging Data ---');

  // 1. Check Integrations
  const integrations = await prisma.integration.findMany({ where: { projectId } });
  console.log(`Integrations found: ${integrations.length}`);
  integrations.forEach(i => console.log(`- Integration: ${i.id}, Provider: ${i.provider}`));

  // 2. Check Customers
  const customerCount = await prisma.customer.count({ where: { projectId } });
  console.log(`Customers found: ${customerCount}`);

  // 3. Check Transactions
  const transactionCount = await prisma.transaction.count({ where: { projectId, type: 'invoice' } });
  console.log(`Transactions (invoices) found: ${transactionCount}`);

  const firstTx = await prisma.transaction.findFirst({
    where: { projectId, type: 'invoice' },
    orderBy: { date: 'asc' },
  });
  if (firstTx) {
    console.log(`Oldest Transaction Date: ${firstTx.date.toISOString()}`);
  } else {
    console.log('No transactions found.');
  }

  const lastTx = await prisma.transaction.findFirst({
    where: { projectId, type: 'invoice' },
    orderBy: { date: 'desc' },
  });
  if (lastTx) {
    console.log(`Newest Transaction Date: ${lastTx.date.toISOString()}`);
  }

  // 4. Check Daily Metrics
  const metricCount = await prisma.dailyMetric.count({ where: { projectId } });
  console.log(`Daily Metrics found: ${metricCount}`);

  const firstMetric = await prisma.dailyMetric.findFirst({
    where: { projectId },
    orderBy: { date: 'asc' },
  });
  if (firstMetric) {
    console.log(`Oldest Metric Date: ${firstMetric.date.toISOString()}`);
  }

  const lastMetric = await prisma.dailyMetric.findFirst({
    where: { projectId },
    orderBy: { date: 'desc' },
  });
  if (lastMetric) {
    console.log(`Newest Metric Date: ${lastMetric.date.toISOString()}`);
  }

}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
