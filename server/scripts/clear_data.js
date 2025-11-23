const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function clearData() {
  console.log('Starting data cleanup...');

  try {
    console.log('Deleting MrrMovements...');
    await prisma.mrrMovement.deleteMany({});

    console.log('Deleting Transactions...');
    await prisma.transaction.deleteMany({});

    console.log('Deleting Subscriptions...');
    await prisma.subscription.deleteMany({});

    console.log('Deleting DailyMetrics...');
    await prisma.dailyMetric.deleteMany({});

    console.log('Deleting Customers...');
    await prisma.customer.deleteMany({});

    console.log('Data cleanup completed successfully.');
  } catch (error) {
    console.error('Error clearing data:', error);
  } finally {
    await prisma.$disconnect();
  }
}

clearData();
