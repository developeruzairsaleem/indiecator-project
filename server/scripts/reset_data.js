/**
 * Reset Data Script
 *
 * Clears all business data but keeps User and Project tables intact.
 * Useful for testing - keeps your account setup but clears synced data.
 */

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function resetData() {
  console.log("Starting data reset...");
  console.log("Keeping: User, Project");
  console.log("Clearing: Everything else\n");

  try {
    // Delete in order of dependencies (children first)

    console.log("Deleting MrrMovements...");
    const mrrMovements = await prisma.mrrMovement.deleteMany({});
    console.log(`  Deleted ${mrrMovements.count} records`);

    console.log("Deleting DailySnapshots...");
    const dailySnapshots = await prisma.dailySnapshot.deleteMany({});
    console.log(`  Deleted ${dailySnapshots.count} records`);

    console.log("Deleting SyncJobs...");
    const syncJobs = await prisma.syncJob.deleteMany({});
    console.log(`  Deleted ${syncJobs.count} records`);

    console.log("Deleting Charges...");
    const charges = await prisma.charge.deleteMany({});
    console.log(`  Deleted ${charges.count} records`);

    console.log("Deleting Subscriptions...");
    const subscriptions = await prisma.subscription.deleteMany({});
    console.log(`  Deleted ${subscriptions.count} records`);

    console.log("Deleting Customers...");
    const customers = await prisma.customer.deleteMany({});
    console.log(`  Deleted ${customers.count} records`);

    console.log("Deleting Prices...");
    const prices = await prisma.price.deleteMany({});
    console.log(`  Deleted ${prices.count} records`);

    console.log("Deleting Products...");
    const products = await prisma.product.deleteMany({});
    console.log(`  Deleted ${products.count} records`);

    console.log("Deleting Integrations...");
    const integrations = await prisma.integration.deleteMany({});
    console.log(`  Deleted ${integrations.count} records`);

    console.log("\n✓ Data reset completed successfully!");
    console.log("User and Project tables preserved.");

    // Show remaining data
    const userCount = await prisma.user.count();
    const projectCount = await prisma.project.count();
    console.log(
      `\nRemaining: ${userCount} user(s), ${projectCount} project(s)`
    );
  } catch (error) {
    console.error("Error resetting data:", error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

resetData();
