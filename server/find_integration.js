const prisma = require('./src/lib/prisma');

async function main() {
  const integration = await prisma.integration.findFirst();
  console.log('Integration:', integration);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
