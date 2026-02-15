'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { ChurnMrrLineChart } from '@/components/charts/churn-mrr-line-chart'
import { ChurnedSubscriptionsChart } from '@/components/charts/churned-subscriptions-chart'
import { ChurnSummary } from '@/components/dashboard/churn-summary'
import { ChurnBreakdownChart } from '@/components/charts/churn-breakdown-chart'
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

export default function ChurnPage() {
  const { scope, selectedProjectId, selectedIntegrationId, selectedPlanId, period, getContextLabel } = useMetricsContext()

  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    period,
  })

  const periodTotals = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) {
      return {
        churnedMrr: metrics?.movement?.churnedMrr ?? 0,
        churnedSubscriptions: 0,
      }
    }

    return metrics.history.reduce(
      (acc, snapshot) => ({
        churnedMrr: acc.churnedMrr + (snapshot.churnedMrr ?? 0),
        churnedSubscriptions: acc.churnedSubscriptions + (snapshot.churnedSubscriptions ?? 0),
      }),
      { churnedMrr: 0, churnedSubscriptions: 0 }
    )
  }, [metrics])

  const { percentageChange, changeLabel } = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) {
      return { percentageChange: 0, changeLabel: '' }
    }

    const sorted = [...metrics.history].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )

    const startingChurnedMrr = sorted[0].churnedMrr || 0
    const endingChurnedMrr = sorted[sorted.length - 1].churnedMrr || 0

    const change = startingChurnedMrr === 0
      ? (endingChurnedMrr > 0 ? 100 : 0)
      : ((endingChurnedMrr - startingChurnedMrr) / startingChurnedMrr) * 100

    const label = change > 0 ? 'increase' : change < 0 ? 'decrease' : 'no change'

    return { percentageChange: change, changeLabel: label }
  }, [metrics?.history])

  const mrrChurnRate = metrics?.summary?.mrrChurnRate ?? 0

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
            <h1 className="text-2xl font-bold tracking-tight">Churned MRR</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            Track revenue lost from subscription cancellations
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Hero Section */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <MetricHero
                title="Churned MRR"
                value={formatLargeCurrency(periodTotals.churnedMrr)}
                change={percentageChange}
                changeLabel={changeLabel}
                subtitle={`Total ${getPeriodLabel(period)}`}
                info="Churned MRR is revenue lost when customers cancel their subscriptions entirely."
              />

              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Churned Subscriptions</p>
                  <p className="text-xl font-bold">{periodTotals.churnedSubscriptions}</p>
                </div>
              </div>
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                Churn Summary
              </h3>
              <ChurnSummary
                churnedSubscriptions={periodTotals.churnedSubscriptions}
                churnedMrr={periodTotals.churnedMrr}
                mrrChurnRate={mrrChurnRate}
              />
            </div>
          </div>

          {/* Trend Charts - Side by Side */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">Churned MRR Trend</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Track monthly recurring revenue lost to churn over time
              </p>
              <ChurnMrrLineChart data={metrics.history} height={350} />
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">Churned Subscriptions</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Count of subscriptions lost to churn
              </p>
              <ChurnedSubscriptionsChart data={metrics.history} height={350} />
            </div>
          </div>

          {/* Monthly Breakdown */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="font-bold mb-4">Monthly Churn Breakdown</h3>
            <ChurnBreakdownChart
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
          <h3 className="text-lg font-semibold mb-2">No Churn Data Available</h3>
          <p className="text-muted-foreground max-w-md">
            {scope === 'portfolio'
              ? "Connect a payment provider to start tracking subscription churn."
              : "This context doesn't have any churn data yet."}
          </p>
        </div>
      )}
    </div>
  )
}
