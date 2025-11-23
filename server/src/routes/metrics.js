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
    const end = endDate ? new Date(endDate) : new Date();
    // Ensure end is end of day UTC
    end.setUTCHours(23, 59, 59, 999);
    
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
        arr: 0,
        activeCustomers: 0,
        churnRate: 0,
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
    
    let growthPercent = 0;
    if (pastMrr > 0) {
      growthPercent = ((currentMrr - pastMrr) / pastMrr) * 100;
    } else if (currentMrr > 0) {
      growthPercent = 100;
    }

    res.json({
      mrr: currentMrr,
      arr: currentMrr * 12,
      activeCustomers: todayMetric.activeCustomers,
      churnRate: todayMetric.churnRate || 0,
      mrrGrowth: Math.round(growthPercent * 10) / 10, // 1 decimal place
    });
  } catch (error) {
    console.error('Error fetching summary:', error);
    res.status(500).json({ error: 'Failed to fetch summary' });
  }
});

module.exports = router;
