/**
 * NUKE ALL DATA
 * 
 * ⚠️  WARNING: This script DELETES ALL DATA in the database!
 * This includes Users, Projects, Integrations, and ALL business data.
 * 
 * Run with: node scripts/nuke_all_data.js
 * 
 * Add --confirm flag to skip confirmation prompt:
 *   node scripts/nuke_all_data.js --confirm
 */

const { PrismaClient } = require("@prisma/client");
const readline = require("readline");

const prisma = new PrismaClient();

async function confirmDeletion() {
  // Check if --confirm flag was passed
  if (process.argv.includes("--confirm")) {
    return true;
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(
      "\n⚠️  WARNING: This will DELETE ALL DATA including Users and Projects!\n" +
        "Type 'DELETE EVERYTHING' to confirm: ",
      (answer) => {
        rl.close();
        resolve(answer === "DELETE EVERYTHING");
      }
    );
  });
}

async function nukeAllData() {
  console.log("\n" + "=".repeat(60));
  console.log("🔴 NUKE ALL DATA - COMPLETE DATABASE WIPE");
  console.log("=".repeat(60));

  // Show current counts
  console.log("\n📊 Current database contents:");
  const counts = {
    users: await prisma.user.count(),
    projects: await prisma.project.count(),
    integrations: await prisma.integration.count(),
    products: await prisma.product.count(),
    prices: await prisma.price.count(),
    customers: await prisma.customer.count(),
    subscriptions: await prisma.subscription.count(),
    charges: await prisma.charge.count(),
    invoices: await prisma.invoice.count(),
    invoiceLineItems: await prisma.invoiceLineItem.count(),
    dailySnapshots: await prisma.dailySnapshot.count(),
    mrrMovements: await prisma.mrrMovement.count(),
    syncJobs: await prisma.syncJob.count(),
  };

  for (const [table, count] of Object.entries(counts)) {
    console.log(`   ${table}: ${count} records`);
  }

  const totalRecords = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(`\n   Total: ${totalRecords} records to delete`);

  // Confirm deletion
  const confirmed = await confirmDeletion();
  if (!confirmed) {
    console.log("\n❌ Aborted. No data was deleted.\n");
    return;
  }

  console.log("\n🗑️  Deleting all data...\n");

  try {
    // Delete in order of dependencies (children first, parents last)
    // This respects foreign key constraints

    // 1. InvoiceLineItems (depends on Invoice, Price)
    console.log("1.  Deleting InvoiceLineItems...");
    const lineItems = await prisma.invoiceLineItem.deleteMany({});
    console.log(`    ✓ Deleted ${lineItems.count} invoice line items`);

    // 2. MrrMovements (depends on Subscription, Integration, Charge, Price)
    console.log("2.  Deleting MrrMovements...");
    const mrrMovements = await prisma.mrrMovement.deleteMany({});
    console.log(`    ✓ Deleted ${mrrMovements.count} MRR movements`);

    // 3. DailySnapshots (depends on Integration)
    console.log("3.  Deleting DailySnapshots...");
    const snapshots = await prisma.dailySnapshot.deleteMany({});
    console.log(`    ✓ Deleted ${snapshots.count} daily snapshots`);

    // 4. SyncJobs
    console.log("4.  Deleting SyncJobs...");
    const syncJobs = await prisma.syncJob.deleteMany({});
    console.log(`    ✓ Deleted ${syncJobs.count} sync jobs`);

    // 5. Invoices (depends on Customer, Integration, Price)
    console.log("5.  Deleting Invoices...");
    const invoices = await prisma.invoice.deleteMany({});
    console.log(`    ✓ Deleted ${invoices.count} invoices`);

    // 6. Charges (depends on Customer, Integration, Price)
    console.log("6.  Deleting Charges...");
    const charges = await prisma.charge.deleteMany({});
    console.log(`    ✓ Deleted ${charges.count} charges`);

    // 7. Subscriptions (depends on Customer, Integration, Price)
    console.log("7.  Deleting Subscriptions...");
    const subscriptions = await prisma.subscription.deleteMany({});
    console.log(`    ✓ Deleted ${subscriptions.count} subscriptions`);

    // 8. Customers (depends on Integration)
    console.log("8.  Deleting Customers...");
    const customers = await prisma.customer.deleteMany({});
    console.log(`    ✓ Deleted ${customers.count} customers`);

    // 9. Prices (depends on Product, Integration)
    console.log("9.  Deleting Prices...");
    const prices = await prisma.price.deleteMany({});
    console.log(`    ✓ Deleted ${prices.count} prices`);

    // 10. Products (depends on Integration)
    console.log("10. Deleting Products...");
    const products = await prisma.product.deleteMany({});
    console.log(`    ✓ Deleted ${products.count} products`);

    // 11. Integrations (depends on Project)
    console.log("11. Deleting Integrations...");
    const integrations = await prisma.integration.deleteMany({});
    console.log(`    ✓ Deleted ${integrations.count} integrations`);

    // 12. Projects (depends on User)
    console.log("12. Deleting Projects...");
    const projects = await prisma.project.deleteMany({});
    console.log(`    ✓ Deleted ${projects.count} projects`);

    // 13. Users (top level - no dependencies)
    console.log("13. Deleting Users...");
    const users = await prisma.user.deleteMany({});
    console.log(`    ✓ Deleted ${users.count} users`);

    console.log("\n" + "=".repeat(60));
    console.log("✅ ALL DATA HAS BEEN DELETED");
    console.log("=".repeat(60));
    console.log("\nThe database is now empty. You can start fresh.\n");
  } catch (error) {
    console.error("\n❌ Error deleting data:", error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

nukeAllData();
