const express = require('express');
const router = express.Router();
const prisma = require('../lib/prisma');
const { startOfDay, subDays, format } = require('date-fns');

// GET /api/metrics/:projectId
// Returns daily metrics for a given date range
router.get('/:projectId', async (req, res) => {
  const { projectId } = req.params;
  const { startDate, endDate } = req.query;

  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required' });
  }

  try {
    // Default to last 30 days if not specified
    // @ts-ignore
    const end = endDate ? new Date(endDate) : new Date();
    // Ensure end is end of day UTC
    end.setUTCHours(23, 59, 59, 999);
    
    // @ts-ignore
    const start = startDate ? new Date(startDate) : subDays(end, 30);
    // Ensure start is start of day UTC
    start.setUTCHours(0, 0, 0, 0);

    const metrics = await prisma.dailyMetric.findMany({
      where: {
        projectId,
        date: {
          gte: start,
          lte: end,
        },
      },
      orderBy: {
        date: 'asc',
      },
    });

    res.json(metrics);
  } catch (error) {
    console.error('Error fetching metrics:', error);
    res.status(500).json({ error: 'Failed to fetch metrics' });
  }
});

// GET /api/metrics/:projectId/summary
// Returns headline stats (MRR, ARR, Active Customers) for today
router.get('/:projectId/summary', async (req, res) => {
  const { projectId } = req.params;

  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required' });
  }

  try {
    // Get most recent metric
    const todayMetric = await prisma.dailyMetric.findFirst({
      where: { projectId },
      orderBy: { date: 'desc' },
    });

    if (!todayMetric) {
      return res.json({
      mrr: 0,
      mrrGrowth: 0,
      revenue: 0,
      revenueGrowth: 0,
      activeCustomers: 0,
      customerGrowth: 0,
      churnRate: 0,
      churnGrowth: 0,

      });
    }

    // Calculate growth (vs 30 days ago)
    const thirtyDaysAgo = subDays(todayMetric.date, 30);
    const pastMetric = await prisma.dailyMetric.findFirst({
      where: { 
        projectId,
        date: { lte: thirtyDaysAgo }
      },
      orderBy: { date: 'desc' },
    });

    const currentMrr = todayMetric.mrr;
    const pastMrr = pastMetric ? pastMetric.mrr : 0;
    const currentRevenue = todayMetric?.netRevenue || 0;
    const pastRevenue = pastMetric ? pastMetric?.netRevenue || 0 : 0;
    const currentCustomers = todayMetric.activeCustomers;
    const pastCustomers = pastMetric ? pastMetric.activeCustomers : 0;
    const currentChurn = todayMetric.churnRate || 0;
    const pastChurn = pastMetric ? pastMetric.churnRate || 0 : 0;

    // Calculate growth
    const calculateGrowth = (current, past) => {
      if (past > 0) return ((current - past) / past) * 100;
      if (current > 0) return 100;
      return 0;
    };

    const mrrGrowth = calculateGrowth(currentMrr, pastMrr);
    const revenueGrowth = calculateGrowth(currentRevenue, pastRevenue);
    const customerGrowth = calculateGrowth(currentCustomers, pastCustomers);
    const churnGrowth = calculateGrowth(currentChurn, pastChurn);

    res.json({
      mrr: currentMrr,
      mrrGrowth: Math.round(mrrGrowth * 10) / 10,
      revenue: currentRevenue,
      revenueGrowth: Math.round(revenueGrowth * 10) / 10, // e.g. 15.5
      activeCustomers: currentCustomers,
      customerGrowth: Math.round(customerGrowth * 10) / 10,
      churnRate: currentChurn,
      churnGrowth: Math.round(churnGrowth * 10) / 10,
    });
    return; // End execution here as we've sent the response
    
  } catch (error) {
    console.error('Error fetching summary:', error);
    res.status(500).json({ error: 'Failed to fetch summary' });
  }
});

module.exports = router;
