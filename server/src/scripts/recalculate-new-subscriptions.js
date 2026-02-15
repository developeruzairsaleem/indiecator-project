const prisma = require('../lib/prisma');

async function recalculateNewSubscriptions() {
  console.log('Fetching all DailySnapshots...');

  const snapshots = await prisma.dailySnapshot.findMany({
    orderBy: [{ integrationId: 'asc' }, { date: 'asc' }],
  });

  console.log(`Found ${snapshots.length} snapshots to update`);

  for (let i = 0; i < snapshots.length; i++) {
    const snapshot = snapshots[i];

    if (i % 100 === 0) {
      console.log(`Progress: ${i}/${snapshots.length}`);
    }

    const dayStart = new Date(snapshot.date);
    dayStart.setUTCHours(0, 0, 0, 0);

    const dayEnd = new Date(snapshot.date);
    dayEnd.setUTCHours(23, 59, 59, 999);

    const newSubscriptionsCount = await prisma.mrrMovement.count({
      where: {
        integrationId: snapshot.integrationId,
        date: { gte: dayStart, lte: dayEnd },
        type: 'NEW',
      },
    });

    await prisma.dailySnapshot.update({
      where: { id: snapshot.id },
      data: { newSubscriptions: newSubscriptionsCount },
    });
  }

  console.log('Done!');
  await prisma.$disconnect();
}

recalculateNewSubscriptions().catch(console.error);
