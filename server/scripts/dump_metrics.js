const prisma = require('../src/lib/prisma');

async function main() {
  const projectId = 'test-project-id';
  console.log('Latest Metrics for:', projectId);
  
  const metrics = await prisma.dailyMetric.findMany({
    where: { projectId },
    orderBy: { date: 'desc' },
    take: 5
  });

  metrics.forEach(m => {
    console.log(`Date: ${m.date.toISOString()}, MRR: ${m.mrr}, Active: ${m.activeCustomers}`);
  });
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
