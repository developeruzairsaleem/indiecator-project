# MRR Movement Tracking System

## Overview

This document explains the complete MRR (Monthly Recurring Revenue) movement tracking system implemented in Indiecator. The system tracks all changes to MRR over time, distinguishes between different types of movements, calculates take-home revenue after fees, and differentiates voluntary from involuntary churn.

## Key Concepts

### MRR Movement Types

| Type             | Description                                | Amount Sign | Example                                   |
| ---------------- | ------------------------------------------ | ----------- | ----------------------------------------- |
| **NEW**          | First subscription for a new customer      | Positive    | Customer signs up for $49/month           |
| **EXPANSION**    | MRR increase from upgrade or more seats    | Positive    | Customer upgrades from $49 to $99/month   |
| **CONTRACTION**  | MRR decrease from downgrade or fewer seats | Negative    | Customer downgrades from $99 to $49/month |
| **CHURN**        | MRR goes to 0 (subscription ended)         | Negative    | Customer cancels their subscription       |
| **REACTIVATION** | Previously churned customer returns        | Positive    | Churned customer subscribes again         |

### Gross vs Net MRR

- **Gross MRR**: The total subscription value before fees
- **Net MRR (Take-Home)**: What you actually receive after payment processor fees (~2.9% for Stripe)

Example:

- Gross MRR: $100/month
- Estimated Fee (2.9%): $2.90
- Net MRR: $97.10/month

### Churn Reasons

| Reason           | Description                                                      |
| ---------------- | ---------------------------------------------------------------- |
| `voluntary`      | Customer actively canceled their subscription                    |
| `payment_failed` | Final payment attempt failed (card declined, insufficient funds) |
| `card_expired`   | Card expired and no replacement provided                         |

---

## Architecture

### Data Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                        DATA SOURCES                             │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  1. BACKFILL (Historical)     2. WEBHOOKS (Real-time)          │
│     └─> syncSubscriptions()      └─> customer.subscription.*   │
│                                      invoice.payment_failed     │
│                                                                 │
│  3. DAILY SYNC (Catch-up)                                      │
│     └─> syncSubscriptionStatuses()                              │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    MRR MOVEMENT SERVICE                         │
│                  (mrrMovement.js)                               │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  createMrrMovement({                                            │
│    subscriptionId,                                              │
│    integrationId,                                               │
│    previousMrr,                                                 │
│    newMrr,                                                      │
│    customerId,      ──> Detects REACTIVATION                    │
│    priceId,         ──> Links to Plan                           │
│    churnReason,     ──> voluntary/payment_failed                │
│    chargeId         ──> Gets actual fees                        │
│  })                                                             │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │ 1. Determine movement type (NEW/EXPANSION/etc.)          │   │
│  │ 2. Check for reactivation (customer history)             │   │
│  │ 3. Calculate estimated fees (2.9%)                       │   │
│  │ 4. Link to actual charge for real fees                   │   │
│  │ 5. Create MrrMovement record                             │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                     DATABASE STORAGE                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  MrrMovement Table:                                             │
│  ┌────────────────────────────────────────────────────────┐     │
│  │ id, date, type, amount                                 │     │
│  │ estimatedFeeRate, estimatedFee, netAmount              │     │
│  │ previousMrr, newMrr                                    │     │
│  │ reason, churnReason                                    │     │
│  │ subscriptionId, integrationId, chargeId, priceId       │     │
│  └────────────────────────────────────────────────────────┘     │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    METRICS CALCULATION                          │
│                    (metrics.js)                                 │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  calculateDailySnapshot():                                      │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │ 1. aggregateMovements(integrationId, dayStart, dayEnd)   │   │
│  │    └─> Returns: newMrr, expansionMrr, contractionMrr,    │   │
│  │        churnedMrr, reactivationMrr (gross & net)         │   │
│  │                                                          │   │
│  │ 2. Save to DailySnapshot table                           │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                        API ENDPOINTS                            │
│                     (routes/metrics.js)                         │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  GET /api/metrics/:projectId/mrr-breakdown                      │
│  Response:                                                      │
│  {                                                              │
│    // Gross MRR movements                                       │
│    newMrr: 5000,                                                │
│    expansionMrr: 1500,                                          │
│    contractionMrr: 500,                                         │
│    churnedMrr: 2000,                                            │
│    reactivationMrr: 1000,                                       │
│    netNewMrr: 5000,  // gains - losses                          │
│                                                                 │
│    // Net MRR movements (after 2.9% fees)                       │
│    newMrrNet: 4855,                                             │
│    expansionMrrNet: 1457,                                       │
│    ...                                                          │
│                                                                 │
│    // Churn breakdown                                           │
│    churnBreakdown: {                                            │
│      voluntary: 1500,                                           │
│      paymentFailed: 500                                         │
│    }                                                            │
│  }                                                              │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## Database Schema

### MrrMovement Model

```prisma
model MrrMovement {
  id   String   @id @default(uuid())
  date DateTime

  // Movement classification
  type String  // NEW, EXPANSION, CONTRACTION, CHURN, REACTIVATION

  // Amounts
  amount      Int  // Gross MRR change (positive or negative)
  previousMrr Int  // MRR before change
  newMrr      Int  // MRR after change

  // Fee tracking (for take-home calculation)
  estimatedFeeRate Float @default(0.029)  // ~2.9%
  estimatedFee     Int   @default(0)
  netAmount        Int   @default(0)      // Take-home MRR

  // Reason tracking
  reason      String?  // Human-readable reason
  churnReason String?  // voluntary, payment_failed, card_expired

  // Relations
  subscriptionId String
  integrationId  String
  chargeId       String?  // For actual fee data
  priceId        String?  // For plan-based analytics
}
```

### DailySnapshot Model (Movement Fields)

```prisma
model DailySnapshot {
  // ... existing fields ...

  // Gross MRR movements
  newMrr          Int @default(0)
  expansionMrr    Int @default(0)
  contractionMrr  Int @default(0)
  churnedMrr      Int @default(0)
  reactivationMrr Int @default(0)

  // Net MRR movements (after fees)
  newMrrNet          Int @default(0)
  expansionMrrNet    Int @default(0)
  contractionMrrNet  Int @default(0)
  churnedMrrNet      Int @default(0)
  reactivationMrrNet Int @default(0)
}
```

---

## Files Modified

| File                      | Purpose                                               |
| ------------------------- | ----------------------------------------------------- |
| `prisma/schema.prisma`    | Added fee/net fields to MrrMovement and DailySnapshot |
| `services/mrrMovement.js` | **NEW** - Shared utility for creating movements       |
| `services/backfill.js`    | Creates movements for historical subscriptions        |
| `services/metrics.js`     | Uses aggregateMovements() instead of hardcoded zeros  |
| `services/dailySync.js`   | Creates movements when detecting subscription changes |
| `routes/webhooks.js`      | Uses shared utility, handles invoice.payment_failed   |
| `routes/metrics.js`       | Returns gross & net MRR in mrr-breakdown endpoint     |

---

## How to Apply Changes

### Step 1: Apply Database Migration

```bash
cd server

# Create and apply migration
npx prisma migrate dev --name add_mrr_movement_tracking

# Regenerate Prisma client (fixes TypeScript errors)
npx prisma generate
```

### Step 2: Verify Schema

Check that the migration was applied:

```bash
npx prisma studio
```

Look for:

- `MrrMovement` table with new fields: `estimatedFeeRate`, `estimatedFee`, `netAmount`, `churnReason`, `chargeId`, `priceId`
- `DailySnapshot` table with new fields: `newMrrNet`, `expansionMrrNet`, `contractionMrrNet`, `churnedMrrNet`, `reactivationMrrNet`

### Step 3: Restart Server

```bash
npm run dev
```

---

## Testing the Changes

### Test 1: Verify MRR Movement Creation (Backfill)

Re-run backfill for an integration to populate historical MRR movements:

```javascript
// In a test file or REPL
const { runBackfill } = require("./src/services/backfill");

// Replace with your actual integration ID
await runBackfill("your-integration-id");
```

Then check the database:

```sql
-- View MRR movements
SELECT type, amount, "netAmount", "churnReason", date
FROM "MrrMovement"
ORDER BY date DESC
LIMIT 20;

-- Count by type
SELECT type, COUNT(*), SUM(amount) as total_amount, SUM("netAmount") as total_net
FROM "MrrMovement"
GROUP BY type;
```

### Test 2: Verify Daily Snapshots Include Net Values

```sql
-- Check that net MRR fields are populated
SELECT
  date,
  "newMrr", "newMrrNet",
  "expansionMrr", "expansionMrrNet",
  "churnedMrr", "churnedMrrNet"
FROM "DailySnapshot"
ORDER BY date DESC
LIMIT 10;
```

### Test 3: Test API Endpoint

```bash
# Get MRR breakdown (replace with your project ID)
curl http://localhost:3000/api/metrics/YOUR_PROJECT_ID/mrr-breakdown | jq
```

Expected response:

```json
{
  "newMrr": 5000,
  "expansionMrr": 1500,
  "contractionMrr": 500,
  "churnedMrr": 2000,
  "reactivationMrr": 1000,
  "netNewMrr": 5000,
  "newMrrNet": 4855,
  "expansionMrrNet": 1457,
  "contractionMrrNet": 486,
  "churnedMrrNet": 1942,
  "reactivationMrrNet": 971,
  "netNewMrrNet": 4855,
  "churnBreakdown": {
    "voluntary": 1500,
    "paymentFailed": 500
  }
}
```

### Test 4: Test Webhook Handling

Use Stripe CLI to simulate events:

```bash
# Install Stripe CLI
# https://stripe.com/docs/stripe-cli

# Forward webhooks to your local server
stripe listen --forward-to localhost:3000/api/webhooks/stripe

# In another terminal, trigger test events
stripe trigger customer.subscription.created
stripe trigger customer.subscription.updated
stripe trigger invoice.payment_failed
stripe trigger customer.subscription.deleted
```

### Test 5: Test Reactivation Detection

1. Create a subscription (NEW movement created)
2. Cancel the subscription (CHURN movement created)
3. Create a new subscription for the same customer (REACTIVATION movement should be created, not NEW)

```sql
-- Verify reactivation detection
SELECT m.type, m.date, s."platformId"
FROM "MrrMovement" m
JOIN "Subscription" s ON m."subscriptionId" = s.id
WHERE m.type = 'REACTIVATION';
```

### Test 6: Test Involuntary Churn Tracking

Simulate a payment failure in Stripe test mode:

1. Create a subscription with a card that will decline (e.g., `4000000000000341`)
2. Wait for invoice.payment_failed webhook
3. Wait for subscription to be canceled
4. Verify churn is marked as `payment_failed`

```sql
SELECT type, amount, "churnReason", date
FROM "MrrMovement"
WHERE type = 'CHURN'
ORDER BY date DESC
LIMIT 5;
```

---

## Frontend Integration

### Displaying MRR Breakdown

```javascript
// Fetch MRR breakdown
const response = await fetch(`/api/metrics/${projectId}/mrr-breakdown`);
const data = await response.json();

// Display gross vs net
console.log(`Gross New MRR: $${data.newMrr / 100}`);
console.log(`Net New MRR (Take-Home): $${data.newMrrNet / 100}`);

// Display churn breakdown
console.log(`Voluntary Churn: $${data.churnBreakdown.voluntary / 100}`);
console.log(`Involuntary Churn: $${data.churnBreakdown.paymentFailed / 100}`);
```

### Calculating Net MRR Change

```javascript
// Net new MRR = gains - losses (gross)
const netNewMrr =
  data.newMrr +
  data.expansionMrr +
  data.reactivationMrr -
  data.contractionMrr -
  data.churnedMrr;

// Net new MRR after fees
const netNewMrrTakeHome =
  data.newMrrNet +
  data.expansionMrrNet +
  data.reactivationMrrNet -
  data.contractionMrrNet -
  data.churnedMrrNet;

console.log(`Net MRR Change: $${netNewMrr / 100}`);
console.log(`Take-Home MRR Change: $${netNewMrrTakeHome / 100}`);
```

### Suggested UI Components

1. **MRR Waterfall Chart**: Show how MRR flows from beginning to end of period
2. **Gross vs Net Toggle**: Let users switch between gross and take-home views
3. **Churn Breakdown Pie Chart**: Voluntary vs involuntary churn
4. **Movement History Table**: List recent MRR changes with details

---

## Cron Job Setup

The daily sync should run automatically to catch any missed webhooks and calculate metrics:

```javascript
// Already configured in index.js
const cron = require("node-cron");
const { runDailySync } = require("./services/dailySync");

// Run at 00:05 UTC every day
cron.schedule("5 0 * * *", async () => {
  console.log("[Cron] Running daily sync...");
  await runDailySync();
});
```

---

## Troubleshooting

### Issue: MRR movements not being created

1. Check that the mrrMovement service is imported correctly
2. Verify `previousMrr !== newMrr` (movements only created on change)
3. Check logs for errors in `createMrrMovement()`

### Issue: Reactivation not detected

1. Verify customer has a previous CHURN movement
2. Check that customerId is being passed to `createMrrMovement()`
3. Query: `SELECT * FROM "MrrMovement" WHERE type = 'CHURN' AND "subscriptionId" IN (SELECT id FROM "Subscription" WHERE "customerId" = 'xxx')`

### Issue: Net amounts are 0

1. Check that `estimatedFeeRate` is being set (default 0.029)
2. If linked to a charge, verify the charge has fee data
3. Check calculation: `netAmount = amount > 0 ? amount - fee : amount + fee`

### Issue: Churn not marked as payment_failed

1. Verify `invoice.payment_failed` webhook is being received
2. Check that `next_payment_attempt` is null (final attempt)
3. Verify the pending churn reason is being stored/retrieved

---

## Summary

This system provides comprehensive MRR movement tracking that:

✅ **Tracks all movement types**: NEW, EXPANSION, CONTRACTION, CHURN, REACTIVATION  
✅ **Calculates take-home MRR**: Gross and net (after ~2.9% Stripe fees)  
✅ **Distinguishes churn reasons**: Voluntary vs involuntary (payment_failed)  
✅ **Detects reactivation**: Recognizes returning customers  
✅ **Works for historical data**: Backfill creates movements for past subscriptions  
✅ **Works in real-time**: Webhooks create movements as events occur  
✅ **Catches missed events**: Daily sync ensures data consistency  
✅ **Links to plans**: Enables "MRR by Plan" analytics via priceId

The API exposes both gross and net MRR values, along with churn breakdown, enabling the frontend to show indie developers exactly how their business is performing and what their actual take-home revenue looks like.
