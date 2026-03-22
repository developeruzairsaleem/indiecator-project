'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { MrrFormulaBar, MrrMovementSummary } from '@/components/dashboard/mrr-formula-bar'
import { MrrLineChart } from '@/components/charts/mrr-line-chart'
import { MrrMovementChart } from '@/components/charts/mrr-movement-chart'
import { Badge } from '@/components/ui/badge'
import { formatMinorCurrencyCompact } from '@/lib/format-money'
import { getNetGrowth, getStartingMrrForSnapshot } from '@/lib/mrr-math'

const EMPTY_HISTORY = [] as const

export default function MrrPage() {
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
  const startingMrr = getStartingMrrForSnapshot(sortedHistory[0])
  const endingMrr = metrics?.summary?.mrr ?? sortedHistory[sortedHistory.length - 1]?.mrr ?? 0
  const growth = getNetGrowth(startingMrr, endingMrr)

  const endingArr = endingMrr * 12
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
            <h1 className="text-2xl font-bold tracking-tight">Monthly Recurring Revenue</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            Track your subscription revenue growth and movements
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Hero Section - Large MRR Display */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Main MRR */}
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <MetricHero
                title="MRR"
                value={formatMinorCurrencyCompact(endingMrr, reportingCurrency)}
                subtitle={`Ending MRR ${getDateRangeLabel({ lowercase: true })}`}
                info="Monthly Recurring Revenue is the sum of all active subscription revenue, normalized to a monthly amount."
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
                  {`${growth.delta > 0 ? '+' : growth.delta < 0 ? '-' : ''}${formatMinorCurrencyCompact(Math.abs(growth.delta), reportingCurrency)} net change from ${formatMinorCurrencyCompact(startingMrr, reportingCurrency)} starting MRR`}
                </p>
              </div>
              
              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border">
                <p className="text-xs text-muted-foreground uppercase tracking-wider">ARR</p>
                <p className="text-xl font-bold">{formatMinorCurrencyCompact(endingArr, reportingCurrency)}</p>
              </div>
            </div>

            {/* MRR Movement Summary */}
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                MRR Movements
              </h3>
              <MrrMovementSummary
                newMrr={metrics.movement.newMrr}  
                expansionMrr={metrics.movement.expansionMrr}
                contractionMrr={metrics.movement.contractionMrr}
                churnedMrr={metrics.movement.churnedMrr}
                reactivationMrr={metrics.movement.reactivationMrr}
                billingSuspendedMrr={metrics.movement.billingSuspendedMrr}
                billingResumedMrr={metrics.movement.billingResumedMrr}
                fxAdjustmentMrr={metrics.movement.fxAdjustmentMrr}
                expansionToMrr={metrics.movement.expansionToMrr}
                expansionFromMrr={metrics.movement.expansionFromMrr}
                contractionToMrr={metrics.movement.contractionToMrr}
                contractionFromMrr={metrics.movement.contractionFromMrr}
                isPlanScope={isPlanScope}
              />
            </div>
          </div>

          {/* MRR Chart */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="font-bold mb-2">MRR Trend</h3>
            <MrrLineChart data={metrics.history} height={350} drilldownScope={drilldownScope} />
          </div>

          {/* MRR Formula Bar (ProfitWell style) - uses period data */}
          <div>
            <h3 className="font-bold mb-3">MRR Breakdown <span className="text-sm font-normal text-muted-foreground">({getDateRangeLabel({ lowercase: true })})</span></h3>
            <MrrFormulaBar
              mrr={endingMrr}
              newMrr={metrics.movement.newMrr}
              reactivationMrr={metrics.movement.reactivationMrr}
              expansionMrr={metrics.movement.expansionMrr}
              expansionToMrr={metrics.movement.expansionToMrr}
              expansionFromMrr={metrics.movement.expansionFromMrr}
              contractionToMrr={metrics.movement.contractionToMrr}
              contractionFromMrr={metrics.movement.contractionFromMrr}
              existingMrr={startingMrr}
              billingResumedMrr={metrics.movement.billingResumedMrr}
              contractionMrr={metrics.movement.contractionMrr}
              churnedMrr={metrics.movement.churnedMrr}
              billingSuspendedMrr={metrics.movement.billingSuspendedMrr}
              fxAdjustmentMrr={metrics.movement.fxAdjustmentMrr}
              isPlanScope={isPlanScope}
            />
          </div>

          {/* MRR Movement Overview (ProfitWell style) - fetches its own data */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <MrrMovementChart 
              history={metrics.history}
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
          <h3 className="text-lg font-semibold mb-2">No MRR Data Available</h3>
          <p className="text-muted-foreground max-w-md">
            {scope === 'portfolio' 
              ? "Connect a payment provider to one of your projects to start tracking MRR."
              : "This context doesn't have any MRR data yet. Make sure you have active subscriptions."}
          </p>
        </div>
      )}
    </div>
  )
}
