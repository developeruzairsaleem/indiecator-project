const prisma = require('../src/lib/prisma');
const metrics = require('../src/services/metrics');

async function main() {
  const projectId = 'test-project-id';
  console.log('Triggering recalculation for:', projectId);
  await metrics.recalculateHistory(projectId);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
