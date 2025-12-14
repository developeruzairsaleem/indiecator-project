# Indiecator - Architecture & Documentation

A metrics platform for indie developers, similar to Baremetrics/ChartMogul but focused on simpler needs. Connect your Stripe account and see your business health at a glance.

## Table of Contents

1. [Core Concepts](#core-concepts)
2. [Data Flow](#data-flow)
3. [Schema Overview](#schema-overview)
4. [Key Metrics Explained](#key-metrics-explained)
5. [API Endpoints](#api-endpoints)
6. [Webhook Handling](#webhook-handling)
7. [Daily Sync Process](#daily-sync-process)
8. [Setup Instructions](#setup-instructions)
9. [TODO / Action Items](#todo--action-items)

---

## Core Concepts

### MRR vs Revenue - THE KEY DISTINCTION

**MRR (Monthly Recurring Revenue):**

- Comes from **SUBSCRIPTIONS** (the contracts)
- Represents **theoretical** recurring income
- Calculated: `(subscription_price × quantity) / months_in_interval`
- Example: A $120/year subscription = $10/month MRR

**Revenue:**

- Comes from **CHARGES** (actual money movement)
- Represents **actual** cash received
- Includes fees, refunds, one-time charges
- Take-home = Gross Revenue - Fees - Refunds

These are DIFFERENT numbers! A customer might have:

- $50/month MRR (their subscription)
- $47/month Revenue (after Stripe's 2.9% + $0.30 fee)

### Hierarchy

```
User (indie developer)
  └── Project (a product/business)
        └── Integration (Stripe account connection)
              ├── Customers (end users who pay)
              ├── Subscriptions (recurring billing contracts) → MRR
              ├── Charges (payment transactions) → Revenue
              └── DailySnapshots (pre-calculated metrics)
```

**Why metrics are per Integration, not per Project:**

- A project might have multiple payment providers (Stripe + Paddle)
- Each provider's data is independent
- Webhooks come from specific providers
- This allows showing breakdown by provider

---

## Data Flow

### 1. Initial Connection (Backfill)

```
User clicks "Connect Stripe"
    ↓
OAuth flow with Stripe → Get access_token
    ↓
Create Integration record
    ↓
Backfill Process:
    1. Sync all Customers
    2. Sync all Subscriptions (calculate MRR for each)
    3. Sync all Charges (actual revenue)
    4. Calculate DailySnapshots for last 365 days
```

### 2. Real-time Updates (Webhooks)

```
Event happens in Stripe (new charge, subscription change)
    ↓
Stripe sends webhook to /api/webhooks/stripe
    ↓
We identify the Integration via event.account (Connect account ID)
    ↓
Update relevant data (Customer, Subscription, or Charge)
    ↓
Recalculate today's DailySnapshot
```

### 3. Daily Sync (Scheduled Job)

```
Every day at 00:05 UTC:
    ↓
For each active Integration:
    1. Sync recent charges (last 48 hours) - catch missed webhooks
    2. Sync subscription status changes
    3. Calculate yesterday's final snapshot
    4. Calculate today's snapshot
```

---

## Schema Overview

### Core Tables

| Table           | Purpose                        | Key Fields                            |
| --------------- | ------------------------------ | ------------------------------------- |
| `User`          | Platform users (indie devs)    | email                                 |
| `Project`       | A business/product             | name, homeCurrency                    |
| `Integration`   | Connection to payment provider | provider, platformId, accessToken     |
| `Customer`      | End customer of the indie dev  | platformId, email, lifecycle dates    |
| `Subscription`  | Recurring billing contract     | status, amount, interval, **mrr**     |
| `Charge`        | Actual payment/money movement  | grossAmount, fee, netAmount, isRefund |
| `DailySnapshot` | Pre-calculated daily metrics   | mrr, arr, revenue, customer counts    |
| `MrrMovement`   | Audit trail of MRR changes     | type (NEW/CHURN/etc), amount          |
| `SyncJob`       | Track sync operations          | type, status, counts                  |

### Key Relationships

```
Integration (1) ←→ (many) Customer
Integration (1) ←→ (many) Subscription
Integration (1) ←→ (many) Charge
Integration (1) ←→ (many) DailySnapshot

Customer (1) ←→ (many) Subscription
Customer (1) ←→ (many) Charge

Subscription (1) ←→ (many) MrrMovement
```

---

## Key Metrics Explained

### MRR Metrics

| Metric          | Description                 | Source                                                   |
| --------------- | --------------------------- | -------------------------------------------------------- |
| MRR             | Monthly Recurring Revenue   | Sum of `subscription.mrr` where status = active/trialing |
| ARR             | Annual Run Rate             | MRR × 12                                                 |
| New MRR         | MRR from new subscriptions  | Subscriptions started today                              |
| Expansion MRR   | MRR from upgrades           | Subscription price increases                             |
| Contraction MRR | MRR from downgrades         | Subscription price decreases                             |
| Churned MRR     | MRR lost from cancellations | Subscriptions ended today                                |
| Net New MRR     | Total MRR change            | New + Expansion - Contraction - Churn                    |

### Revenue Metrics

| Metric        | Description           | Source                                              |
| ------------- | --------------------- | --------------------------------------------------- |
| Gross Revenue | Total charges         | Sum of `charge.grossAmount` (succeeded, not refund) |
| Fees          | Payment processor cut | Sum of `charge.fee`                                 |
| Refunds       | Money returned        | Sum of `charge.grossAmount` where isRefund=true     |
| Net Revenue   | Take-home money       | Gross - Fees - Refunds                              |

### Customer Metrics

| Metric            | Description                                       |
| ----------------- | ------------------------------------------------- |
| Active Customers  | Unique customers with active subscriptions        |
| New Customers     | Customers who got first active sub today          |
| Churned Customers | Customers who lost last active sub today          |
| Churn Rate        | churned / yesterday's active × 100                |
| ARPU              | Average Revenue Per User = MRR / Active Customers |

---

## API Endpoints

### Integrations

```
POST /api/integrations/stripe/connect
  Body: { projectId }
  Returns: { url } - OAuth URL to redirect user to

GET /api/integrations/stripe/callback
  Query: code, state
  Creates integration, triggers backfill, redirects to frontend

GET /api/integrations/:projectId
  Returns: List of integrations for project

POST /api/integrations/:integrationId/sync
  Triggers manual daily sync

POST /api/integrations/:integrationId/backfill
  Triggers full re-backfill (expensive!)

DELETE /api/integrations/:integrationId
  Soft-deletes integration (sets isActive=false)
```

### Metrics

```
GET /api/metrics/:projectId
  Query: startDate, endDate
  Returns: Daily metrics array (aggregated across integrations)

GET /api/metrics/:projectId/summary
  Returns: Current MRR, ARR, revenue, growth percentages

GET /api/metrics/:projectId/mrr-breakdown
  Returns: MRR movement breakdown for current month

GET /api/metrics/integration/:integrationId
  Returns: Metrics for specific integration only
```

### Transactions

```
GET /api/transactions/recent/:projectId
  Query: limit, type (all/charges/refunds)
  Returns: Recent charges list

GET /api/transactions/revenue/:projectId
  Query: startDate, endDate
  Returns: Revenue summary (gross, fees, refunds, net)

GET /api/transactions/customer/:customerId
  Returns: All charges for a customer
```

### Admin

```
POST /api/admin/daily-sync
  Header: apiKey (if ADMIN_API_KEY is set)
  Triggers daily sync for all integrations
```

---

## Webhook Handling

### Stripe Connect Webhooks

For Stripe Connect (OAuth), webhooks work differently:

1. **Configure in Stripe Dashboard:**

   - Go to Stripe Dashboard → Developers → Webhooks
   - Add endpoint: `https://yourdomain.com/api/webhooks/stripe`
   - Select "Events from connected accounts" (or "Both")
   - Enable events:
     - `customer.subscription.created`
     - `customer.subscription.updated`
     - `customer.subscription.deleted`
     - `charge.succeeded`
     - `charge.refunded`
     - `customer.created`
     - `customer.updated`
     - `customer.deleted`

2. **How we identify the integration:**
   - Connect events include `event.account` = the connected account's ID
   - This matches `integration.platformId` (e.g., `acct_xxx`)
   - We find the integration and update its data

### Webhook Secret

Set `STRIPE_WEBHOOK_SECRET` in your .env from Stripe's webhook settings.

---

## Daily Sync Process

### Why Daily Sync?

1. **Catch missed webhooks** - Network issues, server downtime, etc.
2. **Data consistency** - Verify our data matches Stripe
3. **Calculate snapshots** - Generate daily metrics at consistent time
4. **Handle non-webhook events** - Some data changes don't have webhooks

### How to Run

**Option 1: Internal Cron (Default)**
Set `ENABLE_CRON=true` in .env. Runs at 00:05 UTC.

**Option 2: External Scheduler**
Call `POST /api/admin/daily-sync` from:

- Vercel Cron
- Railway Cron
- AWS EventBridge
- GitHub Actions scheduled workflow

**Option 3: Manual**

```bash
curl -X POST http://localhost:4000/api/admin/daily-sync \
  -H "apiKey: your-admin-key"
```

---

## Setup Instructions

### 1. Environment Variables

Create `.env` file:

```env
# Database
DATABASE_URL="postgresql://user:password@localhost:5432/indiecator"

# Stripe OAuth (get from Stripe Connect settings)
STRIPE_CLIENT_ID="ca_xxx"  # Your platform's client ID
STRIPE_REDIRECT_URI="http://localhost:4000/api/integrations/stripe/callback"
STRIPE_WEBHOOK_SECRET="whsec_xxx"  # From webhook endpoint settings

# Server
PORT=4000
FRONTEND_URL="http://localhost:3000"
NODE_ENV="development"

# Optional
ENABLE_CRON="true"  # Enable built-in daily sync cron
ADMIN_API_KEY="your-secret-key"  # Protect admin endpoints
```

### 2. Database Setup

```bash
cd server
npm install
npx prisma migrate dev --name init
npx prisma generate
```

### 3. Stripe Setup

1. Go to [Stripe Connect Settings](https://dashboard.stripe.com/settings/applications)
2. Enable OAuth for your platform
3. Get your `client_id` (ca_xxx)
4. Set redirect URI to your callback endpoint
5. Create webhook endpoint and get the secret

### 4. Run Server

```bash
npm run dev  # Development with hot reload
npm start    # Production
```

---

## TODO / Action Items

### Must Do Before Production

- [ ] **Encrypt access tokens** - Currently stored in plain text
- [ ] **Sign OAuth state** - Currently just projectId, should be JWT/signed
- [ ] **Add authentication** - No user auth currently (frontend needs this)
- [ ] **Add rate limiting** - Protect API from abuse
- [ ] **Error monitoring** - Add Sentry or similar
- [ ] **Database backups** - Configure automated backups

### Nice to Have

- [ ] **Expansion/Contraction tracking** - Currently only tracks NEW and CHURN movements
- [ ] **Multi-currency support** - Convert to home currency
- [ ] **Cohort analysis** - Customer retention by signup month
- [ ] **Revenue recognition** - When to recognize subscription revenue
- [ ] **Email notifications** - Alert on churn, milestone achievements
- [ ] **Dashboard frontend** - The UI for displaying metrics

### Code Quality

- [ ] **Add tests** - Unit tests for metrics calculations
- [ ] **TypeScript** - Convert from JS to TS
- [ ] **Logging** - Structured logging with levels
- [ ] **API documentation** - OpenAPI/Swagger spec

---

## How MRR is Calculated

```javascript
function calculateMrr(amount, interval, intervalCount = 1, quantity = 1) {
  const totalAmount = amount * quantity;

  const intervalsPerMonth = {
    day: 30.44 / intervalCount, // Daily: ~30 per month
    week: 4.35 / intervalCount, // Weekly: ~4.35 per month
    month: 1 / intervalCount, // Monthly: 1 per month
    year: 1 / (12 * intervalCount), // Yearly: 1/12 per month
  };

  const multiplier = intervalsPerMonth[interval] || 1;
  return Math.round(totalAmount * multiplier);
}

// Examples:
// $10/month × 1 seat = $10 MRR
// $100/year × 1 seat = $8.33 MRR
// $5/week × 2 seats = $43.50 MRR
```

---

## Troubleshooting

### "Integration not found for webhook"

- Check `integration.platformId` matches `event.account`
- Verify integration is `isActive: true`
- Check webhook endpoint is configured for connected accounts

### "MRR shows 0 but I have subscriptions"

- Verify subscription status is `active` or `trialing`
- Check `subscription.mrr` is calculated (not null/0)
- Run manual sync: `POST /api/integrations/:id/sync`

### "Revenue doesn't match Stripe dashboard"

- Revenue = Gross - Fees - Refunds (take-home)
- Stripe shows Gross Revenue by default
- Check refunds are being tracked
- Verify currency conversion if not USD

---

## Architecture Decisions

**Q: Why track charges instead of invoices?**
A: Charges are the actual money movement. Invoices are billing documents. A charge can exist without an invoice (one-time payment) and an invoice can have multiple charges (failed retry → success).

**Q: Why DailySnapshot instead of real-time aggregation?**
A: Aggregating metrics on every request is expensive with lots of data. Pre-calculating daily snapshots is fast to query and still accurate enough for business metrics.

**Q: Why separate Integration from Project?**
A: A business might use multiple payment providers. Keeping data per-integration ensures accuracy and allows showing breakdowns.

---

## Contact / Support

This is a prototype project. For questions or issues, check the code comments or open a GitHub issue.
