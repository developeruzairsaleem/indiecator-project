const express = require('express');
const router = express.Router();
const prisma = require('../lib/prisma');

// GET /api/transactions/recent/:projectId
// Returns the last 20 transactions (charges/invoices)
router.get('/recent/:projectId', async (req, res) => {
  const { projectId } = req.params;

  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required' });
  }

  try {
    const transactions = await prisma.transaction.findMany({
      where: {
        projectId,
        type: 'invoice', // Focusing on invoices/charges
      },
      orderBy: {
        date: 'desc',
      },
      take: 20,
      include: {
        customer: {
          select: {
            name: true,
            email: true,
          },
        },
      },
    });

    const formatted = transactions.map(tx => ({
      id: tx.id,
      amount: tx.amount,
      currency: tx.currency,
      status: tx.status,
      date: tx.date,
      customerName: tx.customer?.name || tx.customer?.email || 'Unknown Customer',
      customerEmail: tx.customer?.email,
    }));

    res.json(formatted);
  } catch (error) {
    console.error('Error fetching recent transactions:', error);
    res.status(500).json({ error: 'Failed to fetch transactions' });
  }
});

module.exports = router;
