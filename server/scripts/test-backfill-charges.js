require('dotenv').config();
const { startBackfill } = require('../src/services/backfill');
const prisma = require('../src/lib/prisma');

async function main() {
  // Use the known integration ID
  const integrationId = 'd8444ca3-dc87-46fe-8f14-e7ff174b2326';
  
  console.log('Starting custom backfill for charges...');
  // We're re-running the whole backfill which includes the new syncCharges
  await startBackfill(integrationId);
  
  console.log('Backfill complete. Verifying charges...');
  
  const charges = await prisma.transaction.findMany({
    where: {
      integrationId,
      type: 'charge',
    },
    take: 5,
  });
  
  console.log(`Found ${charges.length} charges (showing first 5):`);
  console.log(charges);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
