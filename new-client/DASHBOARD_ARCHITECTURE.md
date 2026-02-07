# Dashboard Architecture

This document explains the redesigned dashboard UI, its structure, and data flow patterns.

## Overview

The dashboard has been redesigned to follow the UI patterns of industry-leading SaaS analytics tools like **Baremetrics** and **ProfitWell**. The key changes include:

1. **Metrics-focused sidebar navigation** - Navigate by metric type, not by project
2. **Context selector in top bar** - Choose what scope to view (Portfolio, Project, Integration, Plan)
3. **Time period selector** - Filter all metrics by time range
4. **Rich MRR page** - Detailed MRR analytics with charts and breakdowns

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                          Top Bar                                 │
│  ┌──────────────────┐  ┌─────────────────┐  ┌────────────────┐  │
│  │ Context Selector │  │ Time Period     │  │ Upgrade/Actions│  │
│  │ Portfolio ▼      │  │ 7D 30D 90D 1Y   │  │                │  │
│  └──────────────────┘  └─────────────────┘  └────────────────┘  │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌────────────┐  ┌──────────────────────────────────────────┐   │
│  │  Sidebar   │  │              Main Content                │   │
│  │            │  │                                          │   │
│  │ REVENUE    │  │  ┌────────────────────────────────────┐  │   │
│  │  • MRR     │  │  │         Metric Hero                │  │   │
│  │  • ARR     │  │  │   $174,924  +13.09%                │  │   │
│  │  • Net Rev │  │  └────────────────────────────────────┘  │   │
│  │  • Fees    │  │                                          │   │
│  │            │  │  ┌────────────────────────────────────┐  │   │
│  │ MOVEMENTS  │  │  │         MRR Chart                  │  │   │
│  │  • New     │  │  │   [Line chart over time]           │  │   │
│  │  • Expansion│  │  └────────────────────────────────────┘  │   │
│  │  • Churn   │  │                                          │   │
│  │  • etc.    │  │  ┌────────────────────────────────────┐  │   │
│  │            │  │  │      MRR Formula Breakdown         │  │   │
│  │ CUSTOMER   │  │  │  MRR = New + Exp - Churn...        │  │   │
│  │  • ARPU    │  │  └────────────────────────────────────┘  │   │
│  │  • LTV     │  │                                          │   │
│  │  • etc.    │  │  ┌────────────────────────────────────┐  │   │
│  │            │  │  │    Monthly Breakdown Table         │  │   │
│  │ CHURN      │  │  │  [New, Expansion, Churn by month]  │  │   │
│  │  • User    │  │  └────────────────────────────────────┘  │   │
│  │  • Revenue │  │                                          │   │
│  └────────────┘  └──────────────────────────────────────────┘   │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## Context Hierarchy

The dashboard supports viewing metrics at four levels of granularity:

```
Portfolio (All Projects)
    └── Project (All Integrations in Project)
            └── Integration (Single Stripe Account)
                    └── Plan (Specific Product/Price)
```

### Context Selection Flow

1. **Portfolio** - Default view showing aggregated metrics across all user's projects
2. **Project** - Select a specific project to see combined metrics from all its integrations
3. **Integration** - Drill down to a single integration (e.g., one Stripe account)
4. **Plan** - View metrics for a specific product/pricing plan

### Plan-Level Metrics

When viewing plan-level metrics, the following data is shown:

- **MRR**: Sum of MRR from all active subscriptions on this specific price
- **Subscribers**: Count of active subscriptions on this plan
- **New MRR**: Revenue from new subscriptions to this plan
- **Expansion**: Upgrades TO this plan (tracked via MrrMovement)
- **Contraction**: Downgrades FROM this plan
- **Churn**: Cancellations of subscriptions on this plan
- **Reactivation**: Previously churned customers returning to this plan

Plan metrics are calculated by:
1. Finding all subscriptions linked to the selected price ID
2. Aggregating MrrMovement records for those subscriptions
3. Computing running MRR totals over time

## Key Components

### 1. MetricsContext (`lib/context/metrics-context.tsx`)

The central state management for the dashboard context.

```typescript
interface MetricsContextState {
  scope: 'portfolio' | 'project' | 'integration' | 'plan'
  selectedProjectId: string | null
  selectedIntegrationId: string | null
  selectedPlanId: string | null
  period: '7d' | '30d' | '90d' | '1y' | 'all'
  // ... computed values and helpers
}
```

**Usage:**
```tsx
const { scope, selectedProjectId, period, getContextLabel } = useMetricsContext()
```

### 2. ContextSelector (`components/dashboard/context-selector.tsx`)

Dropdown component for selecting the viewing context. Features:
- Cascading dropdown menus (Project → Integration)
- Visual indicators for current selection
- Quick access to create new project

### 3. TimePeriodSelector (`components/dashboard/context-selector.tsx`)

Button group for selecting time range. All metrics across the app respect this selection.

### 4. Sidebar Navigation

Located in `app/(dashboard)/layout.tsx`, organized by metric category:

| Category | Metrics |
|----------|---------|
| **Revenue** | MRR, ARR, Net Revenue, Fees |
| **MRR Movements** | New MRR, Expansion, Contraction, Churn, Reactivation |
| **Customer** | Active Customers, ARPU, LTV, Subscriptions |
| **Churn** | User Churn Rate, Revenue Churn Rate |

### 5. MRR Page Components

#### MetricHero (`components/dashboard/metric-hero.tsx`)
Large metric display with:
- Primary value (e.g., "$174,924")
- Percentage change indicator
- Comparison label ("vs last period")
- Optional tooltip for metric explanation

#### MrrFormulaBar (`components/dashboard/mrr-formula-bar.tsx`)
Visual formula breakdown showing how MRR is calculated:
```
MRR = New + Reactivations + Upgrades + Existing - Downgrades - Churn
```

#### MrrBreakdownTable (`components/dashboard/mrr-breakdown-table.tsx`)
Monthly breakdown table showing:
- New, Expansion, Reactivation (positive)
- Contraction, Churn (negative)
- Net Change per month

## Data Flow

### Fetching Metrics Based on Context

```tsx
function useContextMetrics() {
  const { scope, selectedProjectId, selectedIntegrationId, period } = useMetricsContext()
  
  const portfolioMetrics = usePortfolioMetrics(period)
  const projectMetrics = useProjectMetrics(selectedProjectId, period)
  const integrationMetrics = useIntegrationMetrics(selectedIntegrationId, period)
  
  // Return appropriate metrics based on scope
  if (scope === 'integration' && selectedIntegrationId) {
    return integrationMetrics
  }
  if (scope === 'project' && selectedProjectId) {
    return projectMetrics
  }
  return portfolioMetrics
}
```

### API Endpoints Used

| Endpoint | Purpose |
|----------|---------|
| `GET /api/metrics/portfolio` | Aggregated metrics across all projects |
| `GET /api/metrics/project/:id` | Project-level metrics |
| `GET /api/metrics/integration/:id` | Integration-level metrics |
| `GET /api/metrics/plan/:priceId` | Plan-level metrics (MRR, movements, history) |
| `GET /api/metrics/plans/:integrationId` | List of plans for an integration with MRR |
| `GET /api/plans/:projectId` | Plan/product data with subscription counts |

## File Structure

```
new-client/
├── app/(dashboard)/
│   ├── layout.tsx              # Main layout with sidebar + top bar
│   └── dashboard/
│       ├── page.tsx            # Overview page
│       ├── mrr/page.tsx        # Full MRR analytics
│       ├── arr/page.tsx        # Coming soon
│       ├── net-revenue/page.tsx
│       ├── fees/page.tsx
│       ├── new-mrr/page.tsx
│       ├── expansion/page.tsx
│       ├── contraction/page.tsx
│       ├── churn/page.tsx
│       ├── reactivation/page.tsx
│       ├── arpu/page.tsx
│       ├── ltv/page.tsx
│       ├── user-churn/page.tsx
│       ├── revenue-churn/page.tsx
│       ├── customers/page.tsx   # Existing
│       └── subscriptions/page.tsx
│
├── components/dashboard/
│   ├── context-selector.tsx    # Context + time period selectors
│   ├── metric-hero.tsx         # Large metric display
│   ├── mrr-formula-bar.tsx     # Formula breakdown
│   ├── mrr-breakdown-table.tsx # Monthly/daily tables
│   ├── coming-soon.tsx         # Placeholder for future pages
│   └── (existing components)
│
├── components/charts/
│   ├── mrr-line-chart.tsx      # MRR trend chart
│   └── mrr-movement-chart.tsx  # Movement bar chart
│
└── lib/context/
    └── metrics-context.tsx     # Global context provider
```

## Future Enhancements

### Custom Date Ranges (Planned)

Add date picker for custom time ranges beyond preset periods.

### Comparison Mode (Planned)

Allow comparing two time periods side-by-side (e.g., this month vs last month).

### Export Functionality (Planned)

Add CSV export for breakdown tables and charts.

## Design Decisions

### Why Context-Based Navigation?

Instead of project-based navigation, we use metric-based navigation because:

1. **Consistency** - Same metrics always accessible regardless of context
2. **Discoverability** - Users can explore all available metrics easily
3. **Flexibility** - Switch between portfolio/project/integration views without changing pages

### Why Separate Context Provider?

The `MetricsContext` is separate from routing for several reasons:

1. **URL Simplicity** - URLs stay clean (e.g., `/dashboard/mrr` not `/dashboard/project/123/mrr`)
2. **State Persistence** - Context persists across navigation
3. **Reusability** - Components can access context without prop drilling

### Why ProfitWell-Style Formula Bar?

The formula breakdown provides:

1. **Transparency** - Users understand exactly how MRR is calculated
2. **Education** - New users learn SaaS metrics terminology
3. **Quick Insights** - Identify which components drive growth/decline

## Styling Notes

- Uses Tailwind CSS with the existing design system
- Consistent with the monospace aesthetic (`font-mono` for numbers)
- Dark mode compatible using CSS variables
- Mobile responsive (sidebar collapses, tables scroll horizontally)
