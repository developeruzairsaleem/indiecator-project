const prisma = require('../lib/prisma');

async function clearNewSubscriptions() {
  console.log('Clearing newSubscriptions from all DailySnapshots...');

  const result = await prisma.dailySnapshot.updateMany({
    data: {
      newSubscriptions: 0,
    },
  });

  console.log(`Cleared newSubscriptions from ${result.count} snapshots`);
  await prisma.$disconnect();
}

clearNewSubscriptions().catch(console.error);
