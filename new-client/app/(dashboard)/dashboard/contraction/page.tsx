'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { ContractionMrrLineChart } from '@/components/charts/contraction-mrr-line-chart'
import { ContractionSubscriptionsChart } from '@/components/charts/contraction-subscriptions-chart'
import { ContractionSummary } from '@/components/dashboard/contraction-summary'
import { ContractionBreakdownChart } from '@/components/charts/contraction-breakdown-chart'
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

export default function ContractionPage() {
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
        contractionMrr: metrics?.movement?.contractionMrr ?? 0,
        contractionSubscriptions: 0,
        contractionToMrr: metrics?.movement?.contractionToMrr ?? 0,
        contractionFromMrr: metrics?.movement?.contractionFromMrr ?? 0,
        contractionToSubscriptions: metrics?.movement?.contractionToSubscriptions ?? 0,
        contractionFromSubscriptions: metrics?.movement?.contractionFromSubscriptions ?? 0,
      }
    }

    return metrics.history.reduce(
      (acc, snapshot) => ({
        contractionMrr: acc.contractionMrr + (snapshot.contractionMrr ?? 0),
        contractionSubscriptions: acc.contractionSubscriptions + (snapshot.contractionSubscriptions ?? 0),
        contractionToMrr: acc.contractionToMrr + (snapshot.contractionToMrr ?? 0),
        contractionFromMrr: acc.contractionFromMrr + (snapshot.contractionFromMrr ?? 0),
        contractionToSubscriptions: acc.contractionToSubscriptions + (snapshot.contractionToSubscriptions ?? 0),
        contractionFromSubscriptions: acc.contractionFromSubscriptions + (snapshot.contractionFromSubscriptions ?? 0),
      }),
      {
        contractionMrr: 0,
        contractionSubscriptions: 0,
        contractionToMrr: 0,
        contractionFromMrr: 0,
        contractionToSubscriptions: 0,
        contractionFromSubscriptions: 0,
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

    const field = isPlanScope ? 'contractionFromMrr' : 'contractionMrr'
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
            <h1 className="text-2xl font-bold tracking-tight">Contraction MRR</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            {isPlanScope
              ? 'Track downgrades to and from this plan'
              : 'Track revenue lost when existing customers downgrade their plans'}
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Hero Section */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <MetricHero
                title={isPlanScope ? "MRR Lost from Downgrades" : "Contraction MRR"}
                value={formatLargeCurrency(isPlanScope ? periodTotals.contractionFromMrr : periodTotals.contractionMrr)}
                change={percentageChange}
                changeLabel={changeLabel}
                subtitle={`Total ${getPeriodLabel(period)}`}
                info={isPlanScope
                  ? "Revenue lost when customers downgrade from this plan to a cheaper plan."
                  : "Revenue lost from existing customers downgrading their plans or reducing usage."}
              />

              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border">
                {isPlanScope ? (
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wider">Downgrades In</p>
                      <p className="text-xl font-bold text-blue-600">{periodTotals.contractionToSubscriptions}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wider">MRR Gained (In)</p>
                      <p className="text-xl font-bold text-blue-600">{formatLargeCurrency(periodTotals.contractionToMrr)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wider">Downgrades Out</p>
                      <p className="text-xl font-bold text-red-600">{periodTotals.contractionFromSubscriptions}</p>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wider">Contraction Subscriptions</p>
                    <p className="text-xl font-bold">{periodTotals.contractionSubscriptions}</p>
                  </div>
                )}
              </div>
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                {isPlanScope ? 'Contraction Direction Summary' : 'Contraction Summary'}
              </h3>
              <ContractionSummary
                contractionSubscriptions={periodTotals.contractionSubscriptions}
                contractionMrr={periodTotals.contractionMrr}
                totalMrr={metrics.summary.mrr}
                isPlanScope={isPlanScope}
                contractionToMrr={periodTotals.contractionToMrr}
                contractionFromMrr={periodTotals.contractionFromMrr}
                contractionToSubscriptions={periodTotals.contractionToSubscriptions}
                contractionFromSubscriptions={periodTotals.contractionFromSubscriptions}
              />
            </div>
          </div>

          {/* Trend Charts - Side by Side */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">
                {isPlanScope ? 'Downgrade MRR Trend' : 'Contraction MRR Trend'}
              </h3>
              <p className="text-sm text-muted-foreground mb-4">
                {isPlanScope
                  ? 'MRR gained vs lost from plan downgrades over time'
                  : 'Track contraction revenue from existing customers over time'}
              </p>
              <ContractionMrrLineChart data={metrics.history} height={350} isPlanScope={isPlanScope} />
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">
                {isPlanScope ? 'Downgrade Subscriptions' : 'Contraction Subscriptions'}
              </h3>
              <p className="text-sm text-muted-foreground mb-4">
                {isPlanScope
                  ? 'Subscriptions downgraded to and from this plan over time'
                  : 'Count of subscription downgrades'}
              </p>
              <ContractionSubscriptionsChart data={metrics.history} height={350} isPlanScope={isPlanScope} />
            </div>
          </div>

          {/* Monthly Breakdown */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="font-bold mb-4">Monthly Contraction Breakdown</h3>
            <ContractionBreakdownChart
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
          <h3 className="text-lg font-semibold mb-2">No Contraction Data Available</h3>
          <p className="text-muted-foreground max-w-md">
            {scope === 'portfolio'
              ? "Connect a payment provider to start tracking contraction revenue."
              : "This context doesn't have any contraction data yet."}
          </p>
        </div>
      )}
    </div>
  )
}
