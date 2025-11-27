const prisma = require('../lib/prisma');
const { subDays, differenceInDays, addDays, isBefore } = require('date-fns');

function getUtcStartOfDay(date) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function getUtcEndOfDay(date) {
  const d = new Date(date);
  d.setUTCHours(23, 59, 59, 999);
  return d;
}

async function recalculateHistory(projectId) {
  console.log(`Recalculating history for project ${projectId}...`);

  // 1. Find start date (earliest transaction or 1 year ago)
  const firstTx = await prisma.transaction.findFirst({
    where: { projectId, type: 'invoice' },
    orderBy: { date: 'asc' },
  });

  let startDate = firstTx ? firstTx.date : subDays(new Date(), 365);
  
  if (!firstTx) {
    console.log('No transactions found, skipping metrics calculation.');
    return;
  }

  let currentDate = getUtcStartOfDay(startDate);
  const today = getUtcStartOfDay(new Date());

  // Loop until today (inclusive)
  while (currentDate <= today) {
    await calculateDailyMetrics(projectId, currentDate);
    // Add 1 day in UTC
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }

  console.log('History recalculation complete.');
}

async function calculateDailyMetrics(projectId, date) {
  const dayStart = getUtcStartOfDay(date);
  const dayEnd = getUtcEndOfDay(date);

  // Find all invoices that are "active" on this day
  // Active means: periodStart <= dayEnd AND periodEnd > dayEnd
  const activeInvoices = await prisma.transaction.findMany({
    where: {
      projectId,
      type: 'invoice',
      status: 'paid',
      periodStart: { lte: dayEnd },
      periodEnd: { gt: dayEnd }, // Must be active at the END of the day (UTC)
    },
  });

  let mrr = 0;
  const activeCustomerIds = new Set();

  for (const inv of activeInvoices) {
    if (!inv.periodStart || !inv.periodEnd) continue;

    const durationDays = differenceInDays(inv.periodEnd, inv.periodStart);
    if (durationDays <= 0) continue;

    // Normalize to monthly amount
    const monthlyAmount = (inv.amount / durationDays) * 30.44;
    
    mrr += monthlyAmount;
    if (inv.customerId) activeCustomerIds.add(inv.customerId);
  }

  const activeCustomers = activeCustomerIds.size;

  // Calculate Daily Revenue (Net Revenue - currently Gross as we don't track fees/refunds yet)
  const dayTransactions = await prisma.transaction.findMany({
    where: {
      projectId,
      type: 'invoice',
      status: 'paid',
      date: {
        gte: dayStart,
        lte: dayEnd,
      },
    },
  });

  const netRevenue = dayTransactions.reduce((sum, t) => sum + t.amount, 0);
  const arr = mrr * 12;

  // Calculate Churn (Simplified: compare with yesterday)
  const yesterday = new Date(dayStart);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  
  const yesterdayMetric = await prisma.dailyMetric.findUnique({
    where: {
      date_projectId: {
        date: yesterday,
        projectId,
      }
    }
  });

  let churnedCustomers = 0;
  let newCustomers = 0;
  let churnRate = 0;
  
  if (yesterdayMetric) {
    // Fetch yesterday's active invoices to get IDs
    const yesterdayInvoices = await prisma.transaction.findMany({
        where: {
          projectId,
          type: 'invoice',
          status: 'paid',
          periodStart: { lte: getUtcEndOfDay(yesterday) },
          periodEnd: { gt: getUtcEndOfDay(yesterday) },
        },
        select: { customerId: true }
    });
    
    const yesterdayIds = new Set(yesterdayInvoices.map(i => i.customerId).filter(Boolean));
    
    for (const id of activeCustomerIds) {
        if (!yesterdayIds.has(id)) newCustomers++;
    }
    
    for (const id of yesterdayIds) {
        if (!activeCustomerIds.has(id)) churnedCustomers++;
    }

    if (yesterdayMetric.activeCustomers > 0) {
        churnRate = (churnedCustomers / yesterdayMetric.activeCustomers) * 100;
    }
  } else {
      // First day, all are new
      newCustomers = activeCustomers;
  }

  // Upsert Metric
  await prisma.dailyMetric.upsert({
    where: {
      date_projectId: {
        date: dayStart,
        projectId,
      }
    },
    update: {
      mrr: Math.round(mrr),
      arr: Math.round(arr),
      netRevenue: Math.round(netRevenue),
      activeCustomers,
      newCustomers,
      churnedCustomers,
      churnRate,
    },
    create: {
      date: dayStart,
      projectId,
      mrr: Math.round(mrr),
      arr: Math.round(arr),
      netRevenue: Math.round(netRevenue),
      activeCustomers,
      newCustomers,
      churnedCustomers,
      churnRate,
    },
  });
}

module.exports = {
  recalculateHistory,
  calculateDailyMetrics,
};
