'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { ExpansionMrrLineChart } from '@/components/charts/expansion-mrr-line-chart'
import { ExpansionSubscriptionsChart } from '@/components/charts/expansion-subscriptions-chart'
import { ExpansionSummary } from '@/components/dashboard/expansion-summary'
import { ExpansionBreakdownChart } from '@/components/charts/expansion-breakdown-chart'
import { Badge } from '@/components/ui/badge'

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount / 100)
}

function formatLargeCurrency(amount: number): string {
  const absAmount = Math.abs(amount)
  if (absAmount >= 100000000) {
    return `$${(amount / 100000000).toFixed(2)}M`
  }
  if (absAmount >= 100000) {
    return `$${(amount / 100000).toFixed(0)}K`
  }
  return formatCurrency(amount)
}

function getPeriodLabel(period: string): string {
  switch (period) {
    case '7d': return 'last 7 days'
    case '30d': return 'last 30 days'
    case '90d': return 'last 90 days'
    case '1y': return 'last year'
    default: return 'selected period'
  }
}

export default function ExpansionPage() {
  const { scope, selectedProjectId, selectedIntegrationId, selectedPlanId, period, getContextLabel } = useMetricsContext()

  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    period,
  })

  const isPlanScope = scope === 'plan'

  const periodTotals = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) {
      return {
        expansionMrr: metrics?.movement?.expansionMrr ?? 0,
        expansionSubscriptions: 0,
        expansionToMrr: metrics?.movement?.expansionToMrr ?? 0,
        expansionFromMrr: metrics?.movement?.expansionFromMrr ?? 0,
        expansionToSubscriptions: metrics?.movement?.expansionToSubscriptions ?? 0,
        expansionFromSubscriptions: metrics?.movement?.expansionFromSubscriptions ?? 0,
      }
    }

    return metrics.history.reduce(
      (acc, snapshot) => ({
        expansionMrr: acc.expansionMrr + (snapshot.expansionMrr ?? 0),
        expansionSubscriptions: acc.expansionSubscriptions + (snapshot.expansionSubscriptions ?? 0),
        expansionToMrr: acc.expansionToMrr + (snapshot.expansionToMrr ?? 0),
        expansionFromMrr: acc.expansionFromMrr + (snapshot.expansionFromMrr ?? 0),
        expansionToSubscriptions: acc.expansionToSubscriptions + (snapshot.expansionToSubscriptions ?? 0),
        expansionFromSubscriptions: acc.expansionFromSubscriptions + (snapshot.expansionFromSubscriptions ?? 0),
      }),
      {
        expansionMrr: 0,
        expansionSubscriptions: 0,
        expansionToMrr: 0,
        expansionFromMrr: 0,
        expansionToSubscriptions: 0,
        expansionFromSubscriptions: 0,
      }
    )
  }, [metrics])

  const { percentageChange, changeLabel } = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) {
      return { percentageChange: 0, changeLabel: '' }
    }

    const sorted = [...metrics.history].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )

    const field = isPlanScope ? 'expansionToMrr' : 'expansionMrr'
    const startVal = sorted[0][field] || 0
    const endVal = sorted[sorted.length - 1][field] || 0

    const change = startVal === 0
      ? (endVal > 0 ? 100 : 0)
      : ((endVal - startVal) / startVal) * 100

    const label = change > 0 ? 'increase' : change < 0 ? 'decrease' : 'no change'

    return { percentageChange: change, changeLabel: label }
  }, [metrics?.history, isPlanScope])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const hasMetrics = metrics && metrics.summary

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">Expansion MRR</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            {isPlanScope
              ? 'Track upgrades to and from this plan'
              : 'Track additional revenue from existing customers upgrading their plans'}
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Hero Section */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <MetricHero
                title={isPlanScope ? "MRR Gained from Upgrades" : "Expansion MRR"}
                value={formatLargeCurrency(isPlanScope ? periodTotals.expansionToMrr : periodTotals.expansionMrr)}
                change={percentageChange}
                changeLabel={changeLabel}
                subtitle={`Total ${getPeriodLabel(period)}`}
                info={isPlanScope
                  ? "Revenue gained when customers upgrade to this plan from a cheaper plan."
                  : "Additional revenue from existing customers upgrading their plans or adding usage."}
              />

              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border">
                {isPlanScope ? (
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wider">Upgrades In</p>
                      <p className="text-xl font-bold text-emerald-600">{periodTotals.expansionToSubscriptions}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wider">MRR Lost (Out)</p>
                      <p className="text-xl font-bold text-orange-600">{formatLargeCurrency(periodTotals.expansionFromMrr)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wider">Upgrades Out</p>
                      <p className="text-xl font-bold text-orange-600">{periodTotals.expansionFromSubscriptions}</p>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wider">Expansion Subscriptions</p>
                    <p className="text-xl font-bold">{periodTotals.expansionSubscriptions}</p>
                  </div>
                )}
              </div>
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                {isPlanScope ? 'Expansion Direction Summary' : 'Expansion Summary'}
              </h3>
              <ExpansionSummary
                expansionSubscriptions={periodTotals.expansionSubscriptions}
                expansionMrr={periodTotals.expansionMrr}
                totalMrr={metrics.summary.mrr}
                isPlanScope={isPlanScope}
                expansionToMrr={periodTotals.expansionToMrr}
                expansionFromMrr={periodTotals.expansionFromMrr}
                expansionToSubscriptions={periodTotals.expansionToSubscriptions}
                expansionFromSubscriptions={periodTotals.expansionFromSubscriptions}
              />
            </div>
          </div>

          {/* Trend Charts - Side by Side */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">
                {isPlanScope ? 'Upgrade MRR Trend' : 'Expansion MRR Trend'}
              </h3>
              <p className="text-sm text-muted-foreground mb-4">
                {isPlanScope
                  ? 'MRR gained vs lost from plan upgrades over time'
                  : 'Track expansion revenue from existing customers over time'}
              </p>
              <ExpansionMrrLineChart data={metrics.history} height={350} isPlanScope={isPlanScope} />
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">
                {isPlanScope ? 'Upgrade Subscriptions' : 'Expansion Subscriptions'}
              </h3>
              <p className="text-sm text-muted-foreground mb-4">
                {isPlanScope
                  ? 'Subscriptions upgraded to and from this plan over time'
                  : 'Count of subscription upgrades'}
              </p>
              <ExpansionSubscriptionsChart data={metrics.history} height={350} isPlanScope={isPlanScope} />
            </div>
          </div>

          {/* Monthly Breakdown */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="font-bold mb-4">Monthly Expansion Breakdown</h3>
            <ExpansionBreakdownChart
              scope={scope}
              projectId={selectedProjectId}
              integrationId={selectedIntegrationId}
              planId={selectedPlanId}
            />
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
            <Info className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="text-lg font-semibold mb-2">No Expansion Data Available</h3>
          <p className="text-muted-foreground max-w-md">
            {scope === 'portfolio'
              ? "Connect a payment provider to start tracking expansion revenue."
              : "This context doesn't have any expansion data yet."}
          </p>
        </div>
      )}
    </div>
  )
}
