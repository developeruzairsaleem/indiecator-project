'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { MrrFormulaBar, MrrMovementSummary } from '@/components/dashboard/mrr-formula-bar'
import { MrrLineChart } from '@/components/charts/mrr-line-chart'
import { MrrMovementChart } from '@/components/charts/mrr-movement-chart'
import { Badge } from '@/components/ui/badge'
import { getNetGrowth, getStartingMrrForSnapshot } from '@/lib/mrr-math'

const EMPTY_HISTORY = [] as const

function formatCurrency(amount: number, currency: string): string {
  return formatMinorCurrency(amount, currency)
}

function formatLargeCurrency(amount: number, currency: string): string {
  if (Math.abs(amount) >= 100000) {
    return formatMinorCurrencyCompact(amount, currency)
  }
  return formatCurrency(amount, currency)
}

export default function ArrPage() {
  const reportingCurrency = useReportingCurrency()
  const {
    scope,
    selectedProjectId,
    selectedIntegrationId,
    selectedPlanId,
    dateRange,
    getContextLabel,
    getDateRangeLabel,
  } = useMetricsContext()
  
  // Use the optimized hook that only fetches data for the current scope
  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    dateRange,
  })

  const history = metrics?.history ?? EMPTY_HISTORY
  const sortedHistory = useMemo(
    () => [...history].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [history]
  )
  const startingArr = getStartingMrrForSnapshot(sortedHistory[0]) * 12
  const endingArr = sortedHistory[sortedHistory.length - 1]?.arr ?? metrics?.summary?.arr ?? 0
  const growth = getNetGrowth(startingArr, endingArr)
  const isPlanScope = scope === 'plan'
  const drilldownScope =
    scope === 'portfolio'
      ? { scope: 'portfolio' as const }
      : scope === 'project' && selectedProjectId
        ? { scope: 'project' as const, projectId: selectedProjectId }
        : scope === 'integration' && selectedIntegrationId
          ? { scope: 'integration' as const, integrationId: selectedIntegrationId }
          : scope === 'plan' && selectedPlanId
            ? { scope: 'plan' as const, planId: selectedPlanId }
            : undefined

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
                value={formatLargeCurrency(endingArr, reportingCurrency)}
                subtitle={`Ending ARR ${getDateRangeLabel({ lowercase: true })}`}
                info="Annual Recurring Revenue is your MRR multiplied by 12, projecting your subscription revenue over a year."
              />

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <span
                  className={[
                    'inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold',
                    growth.isNewFromZero
                      ? 'bg-sky-500/10 text-sky-700'
                      : growth.delta > 0
                        ? 'bg-emerald-500/10 text-emerald-700'
                        : growth.delta < 0
                          ? 'bg-red-500/10 text-red-700'
                          : 'bg-muted text-muted-foreground',
                  ].join(' ')}
                >
                  {growth.isNewFromZero
                    ? 'New in range'
                    : growth.percent === null
                      ? '0.0%'
                      : `${growth.delta > 0 ? '+' : growth.delta < 0 ? '' : ''}${growth.percent.toFixed(1)}%`}
                </span>
                <p className="text-sm text-muted-foreground">
                  {`${growth.delta > 0 ? '+' : growth.delta < 0 ? '-' : ''}${formatLargeCurrency(Math.abs(growth.delta), reportingCurrency)} net change from ${formatLargeCurrency(startingArr, reportingCurrency)} starting ARR`}
                </p>
              </div>
              
              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border">
                <p className="text-xs text-muted-foreground uppercase tracking-wider">MRR</p>
                <p className="text-xl font-bold">{formatLargeCurrency(Math.round(endingArr / 12), reportingCurrency)}</p>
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
                billingSuspendedMrr={(metrics.movement.billingSuspendedMrr || 0) * 12}
                billingResumedMrr={(metrics.movement.billingResumedMrr || 0) * 12}
                fxAdjustmentMrr={(metrics.movement.fxAdjustmentMrr || 0) * 12}
                expansionToMrr={(metrics.movement.expansionToMrr || 0) * 12}
                expansionFromMrr={(metrics.movement.expansionFromMrr || 0) * 12}
                contractionToMrr={(metrics.movement.contractionToMrr || 0) * 12}
                contractionFromMrr={(metrics.movement.contractionFromMrr || 0) * 12}
                isPlanScope={isPlanScope}
              />
            </div>
          </div>

          {/* ARR Chart */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="font-bold mb-2">ARR Trend</h3>
            <MrrLineChart data={metrics.history} metric="arr" height={350} drilldownScope={drilldownScope} />
          </div>

          {/* ARR Formula Bar (ProfitWell style) - uses period data, values × 12 */}
          <div>
            <h3 className="font-bold mb-3">ARR Breakdown <span className="text-sm font-normal text-muted-foreground">({getDateRangeLabel({ lowercase: true })})</span></h3>
            <MrrFormulaBar
              mrr={endingArr}
              newMrr={metrics.movement.newMrr * 12}
              reactivationMrr={metrics.movement.reactivationMrr * 12}
              expansionMrr={metrics.movement.expansionMrr * 12}
              expansionToMrr={(metrics.movement.expansionToMrr || 0) * 12}
              expansionFromMrr={(metrics.movement.expansionFromMrr || 0) * 12}
              contractionToMrr={(metrics.movement.contractionToMrr || 0) * 12}
              contractionFromMrr={(metrics.movement.contractionFromMrr || 0) * 12}
              existingMrr={startingArr}
              billingResumedMrr={(metrics.movement.billingResumedMrr || 0) * 12}
              contractionMrr={metrics.movement.contractionMrr * 12}
              churnedMrr={metrics.movement.churnedMrr * 12}
              billingSuspendedMrr={(metrics.movement.billingSuspendedMrr || 0) * 12}
              fxAdjustmentMrr={(metrics.movement.fxAdjustmentMrr || 0) * 12}
              metric="arr"
              isPlanScope={isPlanScope}
            />
          </div>

          {/* ARR Movement Overview (ProfitWell style) - fetches its own data */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <MrrMovementChart 
              history={metrics.history}
              metric="arr"
              height={400}
              drilldownScope={drilldownScope}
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
