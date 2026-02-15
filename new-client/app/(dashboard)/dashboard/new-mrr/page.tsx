'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { NewMrrLineChart } from '@/components/charts/new-mrr-line-chart'
import { NewSubscriptionsBarChart } from '@/components/charts/new-subscriptions-bar-chart'
import { NewMrrSummary } from '@/components/dashboard/new-mrr-summary'
import { NewMrrBreakdownChart } from '@/components/charts/new-mrr-breakdown-chart'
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

export default function NewMrrPage() {
  const { scope, selectedProjectId, selectedIntegrationId, selectedPlanId, period, getContextLabel } = useMetricsContext()

  // Use the optimized hook that only fetches data for the current scope
  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    period,
  })

  // Calculate totals for period
  const periodTotals = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) {
      return {
        newMrr: metrics?.movement?.newMrr ?? 0,
        newSubscriptions: 0,
      }
    }

    return metrics.history.reduce(
      (acc, snapshot) => ({
        newMrr: acc.newMrr + (snapshot.newMrr ?? 0),
        newSubscriptions: acc.newSubscriptions + (snapshot.newSubscriptions ?? 0),
      }),
      { newMrr: 0, newSubscriptions: 0 }
    )
  }, [metrics])

  // Get starting and ending New MRR from history for percentage change
  const { startingNewMrr, endingNewMrr, percentageChange, changeLabel } = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) {
      return {
        startingNewMrr: 0,
        endingNewMrr: 0,
        percentageChange: 0,
        changeLabel: ''
      }
    }

    const sorted = [...metrics.history].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )

    const startingNewMrr = sorted[0].newMrr || 0
    const endingNewMrr = sorted[sorted.length - 1].newMrr || 0

    const change = startingNewMrr === 0
      ? (endingNewMrr > 0 ? 100 : 0)
      : ((endingNewMrr - startingNewMrr) / startingNewMrr) * 100

    const label = change > 0 ? 'increase' : change < 0 ? 'decrease' : 'no change'

    return {
      startingNewMrr,
      endingNewMrr,
      percentageChange: change,
      changeLabel: label
    }
  }, [metrics?.history])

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
            <h1 className="text-2xl font-bold tracking-tight">New MRR</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            Track new customer acquisition and subscription growth
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Hero Section */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <MetricHero
                title="New MRR"
                value={formatLargeCurrency(periodTotals.newMrr)}
                change={percentageChange}
                changeLabel={changeLabel}
                subtitle={`Total ${getPeriodLabel(period)}`}
                info="New MRR is revenue from customers who signed up for the first time."
              />

              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">New Subscriptions</p>
                  <p className="text-xl font-bold">{periodTotals.newSubscriptions}</p>
                </div>
              </div>
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                New Business Summary
              </h3>
              <NewMrrSummary
                newSubscriptions={periodTotals.newSubscriptions}
                newMrr={periodTotals.newMrr}
                totalMrr={metrics.summary.mrr}
              />
            </div>
          </div>

          {/* Trend Charts - Side by Side */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">New MRR Trend</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Track new monthly recurring revenue over time
              </p>
              <NewMrrLineChart data={metrics.history} height={350} />
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">New Subscriptions</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Count of new subscriptions created
              </p>
              <NewSubscriptionsBarChart data={metrics.history} height={350} />
            </div>
          </div>

          {/* Monthly Breakdown */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="font-bold mb-4">Monthly New MRR Breakdown</h3>
            <NewMrrBreakdownChart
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
          <h3 className="text-lg font-semibold mb-2">No New MRR Data Available</h3>
          <p className="text-muted-foreground max-w-md">
            {scope === 'portfolio'
              ? "Connect a payment provider to start tracking new customer growth."
              : "This context doesn't have any new subscriptions yet."}
          </p>
        </div>
      )}
    </div>
  )
}
