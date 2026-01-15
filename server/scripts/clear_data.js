/**
 * Clear all synced data for a fresh backfill test
 *
 * Run with: node scripts/clear_data.js
 *
 * This clears:
 * - MRR Movements
 * - Invoice Line Items
 * - Invoices
 * - Charges
 * - Subscriptions
 * - Customers
 * - Daily Snapshots
 *
 * Does NOT clear:
 * - Integrations (need these to re-run backfill)
 * - Products/Prices (reference data)
 * - Users/Projects
 */

const prisma = require("../src/lib/prisma");

async function clearData() {
  console.log("=".repeat(50));
  console.log("DATA CLEANUP");
  console.log("=".repeat(50));

  try {
    // Get integration for filtering
    const integration = await prisma.integration.findFirst();
    if (!integration) {
      console.log("No integration found");
      return;
    }
    console.log(`\nClearing data for integration: ${integration.id}\n`);

    // Clear in order (respect foreign keys)
    console.log("1. Deleting MrrMovements...");
    const mrrResult = await prisma.mrrMovement.deleteMany({
      where: { integrationId: integration.id },
    });
    console.log(`   Deleted ${mrrResult.count} MRR movements`);

    console.log("2. Deleting InvoiceLineItems...");
    const lineItemResult = await prisma.invoiceLineItem.deleteMany({
      where: { invoice: { integrationId: integration.id } },
    });
    console.log(`   Deleted ${lineItemResult.count} invoice line items`);

    console.log("3. Deleting Invoices...");
    const invoiceResult = await prisma.invoice.deleteMany({
      where: { integrationId: integration.id },
    });
    console.log(`   Deleted ${invoiceResult.count} invoices`);

    console.log("4. Deleting Charges...");
    const chargeResult = await prisma.charge.deleteMany({
      where: { integrationId: integration.id },
    });
    console.log(`   Deleted ${chargeResult.count} charges`);

    console.log("5. Deleting DailySnapshots...");
    const snapshotResult = await prisma.dailySnapshot.deleteMany({
      where: { integrationId: integration.id },
    });
    console.log(`   Deleted ${snapshotResult.count} daily snapshots`);

    console.log("6. Deleting Subscriptions...");
    const subResult = await prisma.subscription.deleteMany({
      where: { integrationId: integration.id },
    });
    console.log(`   Deleted ${subResult.count} subscriptions`);

    console.log("7. Deleting Customers...");
    const customerResult = await prisma.customer.deleteMany({
      where: { integrationId: integration.id },
    });
    console.log(`   Deleted ${customerResult.count} customers`);

    console.log("\n" + "=".repeat(50));
    console.log("✅ Data cleanup completed successfully!");
    console.log("=".repeat(50));
    console.log("\nYou can now run: node test_backfill.js");
  } catch (error) {
    console.error("Error clearing data:", error);
  } finally {
    await prisma.$disconnect();
  }
}

clearData();
