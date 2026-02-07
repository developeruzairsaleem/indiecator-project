'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { MrrFormulaBar, MrrMovementSummary } from '@/components/dashboard/mrr-formula-bar'
import { MrrLineChart } from '@/components/charts/mrr-line-chart'
import { MrrMovementChart } from '@/components/charts/mrr-movement-chart'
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

export default function ArrPage() {
  const { scope, selectedProjectId, selectedIntegrationId, selectedPlanId, period, getContextLabel } = useMetricsContext()
  
  // Use the optimized hook that only fetches data for the current scope
  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    period,
  })

  // Get starting ARR from the first snapshot in history (beginning of selected period)
  const startingArr = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) return 0
    // Sort by date and get the first snapshot's ARR
    const sorted = [...metrics.history].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )
    return sorted[0].arr
  }, [metrics?.history])

  // Get ending ARR from the last snapshot in history (end of selected period)
  const endingArr = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) return metrics?.summary?.arr || 0
    const sorted = [...metrics.history].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )
    return sorted[sorted.length - 1].arr
  }, [metrics?.history, metrics?.summary?.arr])

  // Calculate percentage change based on starting vs ending ARR
  const percentageChange = useMemo(() => {
    if (startingArr === 0) return endingArr > 0 ? 100 : 0
    return ((endingArr - startingArr) / startingArr) * 100
  }, [startingArr, endingArr])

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
            <h1 className="text-2xl font-bold tracking-tight">Annual Recurring Revenue</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            Track your annualized subscription revenue (MRR × 12)
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Hero Section - Large ARR Display */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Main ARR */}
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <MetricHero
                title="ARR"
                value={formatLargeCurrency(metrics.summary.arr)}
                change={percentageChange}
                changeLabel={`in ${getPeriodLabel(period)}`}
                info="Annual Recurring Revenue is your MRR multiplied by 12, projecting your subscription revenue over a year."
              />
              
              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border">
                <p className="text-xs text-muted-foreground uppercase tracking-wider">MRR</p>
                <p className="text-xl font-bold">{formatLargeCurrency(metrics.summary.mrr)}</p>
              </div>
            </div>

            {/* ARR Movement Summary (values × 12) */}
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                ARR Movements
              </h3>
              <MrrMovementSummary
                newMrr={metrics.movement.newMrr * 12}
                expansionMrr={metrics.movement.expansionMrr * 12}
                contractionMrr={metrics.movement.contractionMrr * 12}
                churnedMrr={metrics.movement.churnedMrr * 12}
                reactivationMrr={metrics.movement.reactivationMrr * 12}
              />
            </div>
          </div>

          {/* ARR Chart */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="font-bold mb-2">ARR Trend</h3>
            <MrrLineChart data={metrics.history} metric="arr" height={350} />
          </div>

          {/* ARR Formula Bar (ProfitWell style) - uses period data, values × 12 */}
          <div>
            <h3 className="font-bold mb-3">ARR Breakdown <span className="text-sm font-normal text-muted-foreground">({getPeriodLabel(period)})</span></h3>
            <MrrFormulaBar
              mrr={endingArr}
              newMrr={metrics.movement.newMrr * 12}
              reactivationMrr={metrics.movement.reactivationMrr * 12}
              expansionMrr={metrics.movement.expansionMrr * 12}
              existingMrr={startingArr}
              contractionMrr={metrics.movement.contractionMrr * 12}
              churnedMrr={metrics.movement.churnedMrr * 12}
              metric="arr"
            />
          </div>

          {/* ARR Movement Overview (ProfitWell style) - fetches its own data */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <MrrMovementChart 
              scope={scope}
              projectId={selectedProjectId}
              integrationId={selectedIntegrationId}
              planId={selectedPlanId}
              metric="arr"
              height={400} 
            />
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
            <Info className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="text-lg font-semibold mb-2">No ARR Data Available</h3>
          <p className="text-muted-foreground max-w-md">
            {scope === 'portfolio' 
              ? "Connect a payment provider to one of your projects to start tracking ARR."
              : "This context doesn't have any ARR data yet. Make sure you have active subscriptions."}
          </p>
        </div>
      )}
    </div>
  )
}
