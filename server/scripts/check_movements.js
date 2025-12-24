const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function checkMovements() {
  const counts = await prisma.mrrMovement.groupBy({
    by: ["type"],
    _count: true,
  });

  console.log("Movement counts by type:");
  counts.forEach((c) => {
    console.log(`  ${c.type}: ${c._count}`);
  });

  const total = await prisma.mrrMovement.count();
  const subCount = await prisma.subscription.count();

  console.log(`\nTotal movements: ${total}`);
  console.log(`Total subscriptions: ${subCount}`);

  await prisma.$disconnect();
}

checkMovements();
