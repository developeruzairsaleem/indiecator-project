const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  // Create a test user
  const user = await prisma.user.upsert({
    where: { email: 'test@indiecator.com' },
    update: {},
    create: {
      email: 'test@indiecator.com',
    },
  });

  console.log('Created user:', user);

  // Create a test project
  const project = await prisma.project.upsert({
    where: { id: 'test-project-id' },
    update: {},
    create: {
      id: 'test-project-id',
      name: 'My Test Project',
      homeCurrency: 'USD',
      timezone: 'UTC',
      userId: user.id,
    },
  });

  console.log('Created project:', project);
  console.log('\nYou can now use this project ID in your frontend:', project.id);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
