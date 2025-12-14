const prisma = require('../src/lib/prisma');

async function verifyFinancials() {
    const projectId = process.argv[2];
    const dateStr = process.argv[3]; // YYYY-MM-DD

    if (!projectId || !dateStr) {
        console.error('Usage: node scripts/verify-financials.js <projectId> <YYYY-MM-DD>');
        process.exit(1);
    }

    const date = new Date(dateStr);
    const dayStart = new Date(date);
    dayStart.setUTCHours(0,0,0,0);
    const dayEnd = new Date(date);
    dayEnd.setUTCHours(23,59,59,999);

    console.log(`Verifying financials for Project ${projectId} on ${dateStr}...`);

    // 1. Fetch Transactions
    const transactions = await prisma.transaction.findMany({
        where: {
            projectId,
            type: { in: ['charge', 'refund'] },
            status: { in: ['succeeded', 'paid'] },
            date: {
                gte: dayStart,
                lte: dayEnd,
            }
        }
    });

    console.log(`Found ${transactions.length} transactions.`);

    // 2. Manual Calculation
    let totalGross = 0;
    let totalFees = 0;
    let totalRefunds = 0;
    let totalNet = 0;

    for (const t of transactions) {
        if (t.type === 'charge') {
            totalGross += t.amount;
        } else if (t.type === 'refund') {
            totalRefunds += t.amount; // amount is negative
        }
        
        totalFees += (t.fee || 0);
        totalNet += (t.netAmount || (t.amount - (t.fee || 0)));
        
        console.log(`[${t.type}] ${t.amount} (Fee: ${t.fee}) -> Net: ${t.netAmount}`);
    }

    const expectedNet = totalGross + totalRefunds - totalFees;

    console.log('--- Manual Calc ---');
    console.log(`Gross Charges: ${totalGross}`);
    console.log(`Refunds:       ${totalRefunds}`);
    console.log(`Fees:          -${totalFees}`);
    console.log(`Expected Net:  ${expectedNet}`);
    console.log(`Sum NetAmount: ${totalNet}`);

    if (Math.abs(expectedNet - totalNet) > 1) {
        console.error('MISMATCH: Sum of NetAmount vs (Gross - Deductions)');
    }

    // 3. Check Daily Metric
    const metric = await prisma.dailyMetric.findUnique({
        where: {
            date_projectId: {
                date: dayStart,
                projectId
            }
        }
    });

    if (!metric) {
        console.error('No DailyMetric found for this date.');
    } else {
        console.log('--- DB Metric ---');
        console.log(`DB NetRevenue: ${metric.netRevenue}`);
        
        if (metric.netRevenue === totalNet) {
            console.log('✅ SUCCESS: DB Metric matches recalculated Net Revenue.');
        } else {
            console.error(`❌ FAILURE: DB Metric (${metric.netRevenue}) != Calculated (${totalNet})`);
        }
    }
}

// Handle execution
verifyFinancials()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
