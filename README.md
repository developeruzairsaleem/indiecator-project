# Indiecator

SaaS metrics platform for indie developers. Connect your Stripe account and get Baremetrics/ProfitWell-style analytics — MRR, churn, LTV, revenue breakdowns, and more.

**Live:** [indiecator.com](https://indiecator.com)

## Highlights

- **Point-in-time-accurate MRR.** Every subscription change is recorded as an `MrrMovement` (new, expansion, contraction, churn, reactivation), so historical MRR is reconstructed exactly instead of being inferred from today's state.
- **Three-way Stripe sync.** Numbers stay correct through a historical OAuth backfill, real-time Connect webhooks, and a daily reconciliation cron that catches anything a webhook missed.
- **Multi-level aggregation.** Metrics are stored per integration and aggregated at query time into plan, project, and portfolio views, with churn rates weighted across integrations rather than averaged.

## Tech Stack

- **Backend:** Node.js, Express, PostgreSQL (Prisma ORM)
- **Frontend:** Next.js 16, React 19, TypeScript, Tailwind CSS, Recharts
- **Auth:** Supabase (email/password + Google OAuth)
- **Payments:** Stripe Connect (OAuth integration for user accounts), Stripe Checkout (Indiecator billing)
- **Deploy:** VPS (API) + Cloudflare Pages (frontend)

## Project Structure

```
server/                     # Backend API
  src/
    routes/                 # Express route handlers
      auth.js               # User sync, session management
      billing.js            # Indiecator subscription checkout
      integrations.js       # Stripe Connect OAuth, backfill, sync
      metrics.js            # All metrics endpoints (portfolio/project/integration/plan)
      plans.js              # Plan listing for projects
      projects.js           # Project CRUD
      transactions.js       # Charge/refund history
      webhooks.js           # Stripe Connect webhook handler
    services/
      backfill.js           # Full historical Stripe data import (9-step process)
      dailySync.js          # Scheduled daily reconciliation (catches missed webhooks)
      metrics.js            # DailySnapshot calculation engine
      mrrMovement.js        # MRR change classification and aggregation
  prisma/
    schema.prisma           # Database schema (15+ models)

new-client/                 # Frontend (Next.js)
  app/
    (auth)/                 # Login, signup pages
    (dashboard)/dashboard/  # All dashboard pages
    page.tsx                # Marketing landing page
  components/
    charts/                 # Recharts-based visualizations
    dashboard/              # Metric cards, formula bars, context selector
    onboarding/             # Project creation, integration connect flows
  lib/
    api.ts                  # API client functions
    hooks/                  # React hooks (useMetrics, useUser, useProjects, etc.)
    context/                # Metrics context (scope/period state)
```

## Core Architecture

**Data Model:** User → Project → Integration → (Products, Prices, Customers, Subscriptions, Charges)

**Metrics Pipeline:**
1. Stripe data synced via OAuth backfill + real-time webhooks + daily cron
2. `MrrMovement` records track every subscription MRR change (NEW, EXPANSION, CONTRACTION, CHURN, REACTIVATION)
3. `DailySnapshot` pre-calculates daily metrics per integration (MRR, ARR, revenue, movements, customer counts, churn rates, ARPU)
4. API routes aggregate snapshots across integrations for portfolio/project views

**Key Design Decisions:**
- MRR calculated from MrrMovement records (point-in-time accurate historical reconstruction)
- Revenue calculated from Charge records (actual cash flow, not theoretical)
- Metrics stored per integration, aggregated at query time for project/portfolio views
- Weighted churn rates across integrations (not averaged)

---

## Feature Status

### Backend

| Feature | Status | Details |
|---------|--------|---------|
| Stripe Connect OAuth | Done | Full OAuth flow, access token storage |
| Historical Backfill | Done | Products, prices, customers, subscriptions, charges, invoices, MRR movements, daily snapshots |
| Webhook Sync | Done | Real-time: subscription changes, charges, refunds, product/price updates |
| Daily Sync Cron | Done | Scheduled reconciliation at 00:05 UTC, catches missed webhooks |
| Metrics Calculation | Done | MRR, ARR, revenue, movements, churn rates, ARPU per integration per day |
| Multi-level Aggregation | Done | Portfolio (all integrations), project, integration, and plan-level metrics |
| Plan-level Analytics | Done | Per-price MRR, movements, revenue with correct cross-plan movement handling |
| Cashflow Breakdown | Done | Monthly bucketing by subscription type (yearly/monthly/one-time) |
| Customer & Subscription APIs | Done | Paginated lists with search/filter |
| Project CRUD | Done | Create, update, delete with cascade |
| Auth (Supabase sync) | Done | User creation with 14-day trial |
| Indiecator Billing | Partial | Stripe Checkout session creation exists, billing portal link exists |
| Paddle / LemonSqueezy | Not started | Schema supports multiple providers, only Stripe implemented |
| Email Notifications | Not started | No email service integrated |
| Tests | Not started | No unit or integration tests |

### Frontend — Dashboard Pages

| Page | Route | Status | Details |
|------|-------|--------|---------|
| Overview | `/dashboard` | Done | Portfolio metrics cards, MRR chart, period selector |
| MRR | `/dashboard/mrr` | Done | Hero metric, movement summary, trend chart, formula bar, movement breakdown chart |
| ARR | `/dashboard/arr` | Done | Same layout as MRR with values annualized (x12) |
| Cashflow | `/dashboard/cashflow` | Done | Net/gross revenue, fees, refunds, trend chart, formula bar, monthly breakdown by type |
| Revenue | `/dashboard/revenue` | Done | Revenue metrics and charts |
| Customers | `/dashboard/customers` | Done | Customer list with search, status filter, pagination |
| Subscriptions | `/dashboard/subscriptions` | Done | Subscription list with plan info, status |
| New MRR | `/dashboard/new-mrr` | Not started | Placeholder page |
| Expansion | `/dashboard/expansion` | Not started | Placeholder page |
| Contraction | `/dashboard/contraction` | Not started | Placeholder page |
| Churn (MRR) | `/dashboard/churn` | Not started | Placeholder page |
| User Churn | `/dashboard/user-churn` | Not started | Placeholder page |
| Revenue Churn | `/dashboard/revenue-churn` | Not started | Placeholder page |
| Reactivation | `/dashboard/reactivation` | Not started | Placeholder page |
| ARPU | `/dashboard/arpu` | Not started | Placeholder page |
| LTV | `/dashboard/ltv` | Not started | Placeholder page |
| Fees | `/dashboard/fees` | Not started | Placeholder page |

### Frontend — Other Pages

| Page | Route | Status | Details |
|------|-------|--------|---------|
| Landing / Marketing | `/` | Done | Hero, features, pricing toggle, FAQ, testimonials |
| Login | `/login` | Done | Email/password + Google OAuth |
| Signup | `/signup` | Done | Registration with email confirmation |
| Project Overview | `/dashboard/projects/[id]` | Done | Integration status, backfill progress, metrics cards |
| Project MRR | `/dashboard/projects/[id]/mrr` | Done | Project-scoped MRR page |
| Project Revenue | `/dashboard/projects/[id]/revenue` | Done | Project-scoped revenue page |
| Project Customers | `/dashboard/projects/[id]/customers` | Done | Project-scoped customer list |
| Project Subscriptions | `/dashboard/projects/[id]/subscriptions` | Done | Project-scoped subscription list |
| Integration Details | `/dashboard/projects/[id]/integrations/[id]` | Done | Sync status, metrics, charts, manual sync |
| Create Project | `/dashboard/projects/new` | Done | Project creation form |
| Account Settings | `/dashboard/settings` | Partial | Profile display, save not wired up |
| Billing Settings | `/dashboard/settings/billing` | Partial | Plan display, checkout button works, portal link works |
| Project Settings | `/dashboard/projects/[id]/settings` | Partial | Basic UI, delete not fully wired |

---

## Remaining Work

### High Priority — Dashboard Metric Pages

These 10 pages are placeholder "Coming Soon" screens. The **backend data already exists** in `DailySnapshot` and `MrrMovement` tables — these pages just need frontend UI built using the existing `useContextMetrics` hook and chart components.

**Movement drill-down pages** (data available via `metrics.movement` from existing API):
- `/new-mrr` — New MRR trend over time, list of new subscriptions
- `/expansion` — Expansion MRR trend, list of upgrades
- `/contraction` — Contraction MRR trend, list of downgrades
- `/churn` — MRR churn rate trend, churned MRR amounts
- `/reactivation` — Reactivation MRR trend, reactivated subscriptions

**Derived metric pages** (data partially available, may need new API fields):
- `/user-churn` — Customer churn rate trend (daily `churnRate` exists in snapshots)
- `/revenue-churn` — Revenue churn rate trend (`mrrChurnRate` exists in snapshots)
- `/arpu` — ARPU trend over time (`arpu` exists in snapshots)
- `/fees` — Payment processor fee trend (`fees` exists in snapshots)
- `/ltv` — Customer lifetime value (needs calculation: `ARPU / churn rate`)

### Medium Priority — Features

- **Customer detail page** — Individual customer view with subscription history, MRR timeline, charges
- **Subscription detail page** — Individual subscription with full movement history
- **Custom date range picker** — Currently only predefined periods (7d, 30d, 90d, 1y, all)
- **Project settings** — Rename, configure, danger zone (delete)
- **Account settings save** — Wire up profile update API
- **Export / CSV download** — Export metrics data

### Lower Priority — Platform Features

- **Email reports** — Weekly/monthly digest emails with key metrics
- **Slack notifications** — Alert on new customers, churn events, MRR milestones
- **Forecasting** — MRR projection based on current growth/churn trends
- **Cohort analysis** — Customer retention by signup month
- **Trial insights** — Trial-to-paid conversion rate tracking
- **Quick Ratio** — (New + Expansion + Reactivation) / (Contraction + Churn)
- **Benchmarking** — Compare metrics against industry averages
- **Paddle integration** — Second payment provider
- **LemonSqueezy integration** — Third payment provider
- **Dunning / failed payment recovery** — Track and alert on failed charges

### Technical Debt

- **No tests** — Unit tests for metrics calculation, integration tests for API routes
- **No error monitoring** — Add Sentry or similar
- **Rate limiting** — Add API rate limiting for production
- **Caching** — Cache expensive aggregation queries (portfolio metrics across many integrations)

---

## Setup

### Prerequisites

- Node.js 18+
- PostgreSQL 14+
- Supabase project (for auth)
- Stripe account (for Connect OAuth + Indiecator billing)

### Backend

```bash
cd server
cp .env.example .env     # Configure database, Supabase, Stripe keys
npm install
npx prisma migrate dev   # Run migrations
npm run dev              # Starts on port 3001
```

### Frontend

```bash
cd new-client
cp .env.example .env.local  # Configure API URL, Supabase keys
npm install
npm run dev                 # Starts on port 3000
```

### Stripe Setup

1. Create a Stripe Connect platform in your Stripe dashboard
2. Set the OAuth redirect URI to `{API_URL}/api/integrations/stripe/callback`
3. Configure webhook endpoint at `{API_URL}/api/webhooks/stripe` for Connect events
4. Add Stripe keys to server `.env`
