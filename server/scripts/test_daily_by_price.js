const prisma = require("../src/lib/prisma");

async function test() {
  try {
    // Get the first project
    const project = await prisma.project.findFirst();
    if (!project) {
      console.log("No project found. Run seed first.");
      return;
    }
    console.log("Project ID:", project.id);
    console.log("Project Name:", project.name);

    // Get integration
    const integration = await prisma.integration.findFirst({
      where: { projectId: project.id },
    });
    if (!integration) {
      console.log("No integration found.");
      return;
    }
    console.log("Integration ID:", integration.id);

    // Count movements and subscriptions
    const movementCount = await prisma.mrrMovement.count({
      where: { integrationId: integration.id },
    });
    const subCount = await prisma.subscription.count({
      where: { integrationId: integration.id },
    });
    const priceCount = await prisma.price.count({
      where: { integrationId: integration.id },
    });

    console.log("\nData counts:");
    console.log("  MRR Movements:", movementCount);
    console.log("  Subscriptions:", subCount);
    console.log("  Prices:", priceCount);

    // Find date range of movements
    const firstMovement = await prisma.mrrMovement.findFirst({
      where: { integrationId: integration.id },
      orderBy: { date: "asc" },
      select: { date: true },
    });
    const lastMovement = await prisma.mrrMovement.findFirst({
      where: { integrationId: integration.id },
      orderBy: { date: "desc" },
      select: { date: true },
    });

    console.log("\nMovement date range:");
    console.log("  First:", firstMovement?.date?.toISOString().split("T")[0]);
    console.log("  Last:", lastMovement?.date?.toISOString().split("T")[0]);

    // Sample some movements with price info
    const sampleMovements = await prisma.mrrMovement.findMany({
      take: 5,
      orderBy: { date: "desc" },
      select: {
        date: true,
        type: true,
        amount: true,
        newPriceId: true,
        previousPriceId: true,
      },
    });
    console.log("\nSample movements:");
    sampleMovements.forEach((m) => {
      console.log(
        `  ${m.date.toISOString().split("T")[0]} ${m.type}: $${
          m.amount / 100
        } (prev: ${m.previousPriceId?.substring(
          0,
          8
        )}..., new: ${m.newPriceId?.substring(0, 8)}...)`
      );
    });

    // Test the endpoint via curl output
    const startDate =
      firstMovement?.date?.toISOString().split("T")[0] || "2024-01-01";
    const endDate =
      lastMovement?.date?.toISOString().split("T")[0] || "2024-12-31";
    console.log("\n--- Test the endpoint with: ---");
    console.log(
      `curl ${process.env.NEXT_PUBLIC_API_URL}/api/metrics/${project.id}/daily-by-price?startDate=${startDate}&endDate=${endDate}`
    );
  } catch (error) {
    console.error("Error:", error);
  } finally {
    await prisma.$disconnect();
  }
}

test();
