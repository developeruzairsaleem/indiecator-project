const prisma = require('../src/lib/prisma');

async function inspect() {
  const projectId = 'test-project-id';
  
  console.log('Inspecting data for:', projectId);

  // 1. Check latest transactions with status
  const transactions = await prisma.transaction.findMany({
    where: { projectId, type: 'invoice' },
    orderBy: { periodEnd: 'desc' },
    take: 5
  });

  console.log('\nLatest 5 Invoices:');
  transactions.forEach(t => {
    console.log(`ID: ${t.platformId}, Status: ${t.status}, Amount: ${t.amount}, Period: ${t.periodStart?.toISOString()} to ${t.periodEnd?.toISOString()}`);
  });

  // 2. Test Query for Nov 22 (UTC)
  function getUtcEndOfDay(date) {
    const d = new Date(date);
    d.setUTCHours(23, 59, 59, 999);
    return d;
  }

  const date = new Date('2025-11-22T12:00:00Z'); // Nov 22
  const dayEnd = getUtcEndOfDay(date);
  
  console.log(`\nTesting Query for Date: ${date.toISOString()}`);
  console.log(`Day End (UTC): ${dayEnd.toISOString()}`);

  const activeInvoices = await prisma.transaction.findMany({
    where: {
      projectId,
      type: 'invoice',
      status: 'paid',
      periodStart: { lte: dayEnd },
      periodEnd: { gt: dayEnd },
    },
  });

  console.log(`Found ${activeInvoices.length} active invoices for Nov 22.`);
  activeInvoices.forEach(t => console.log(`- ${t.platformId}: Ends ${t.periodEnd.toISOString()}`));
}

inspect()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
