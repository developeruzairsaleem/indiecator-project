const prisma = require('./src/lib/prisma');

async function main() {
  const count = await prisma.transaction.count({
    where: {
      type: 'charge'
    }
  });
  console.log(`Charges found: ${count}`);
  
  if (count > 0) {
      const first = await prisma.transaction.findFirst({ where: { type: 'charge' }});
      console.log('Sample:', first);
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
