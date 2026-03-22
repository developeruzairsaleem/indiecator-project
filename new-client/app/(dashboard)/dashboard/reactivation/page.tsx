'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { ReactivationMrrLineChart } from '@/components/charts/reactivation-mrr-line-chart'
import { ReactivationSubscriptionsChart } from '@/components/charts/reactivation-subscriptions-chart'
import { ReactivationSummary } from '@/components/dashboard/reactivation-summary'
import { ReactivationBreakdownChart } from '@/components/charts/reactivation-breakdown-chart'
import { Badge } from '@/components/ui/badge'

function formatCurrency(amount: number, currency: string): string {
  return formatMinorCurrency(amount, currency)
}

function formatLargeCurrency(amount: number, currency: string): string {
  if (Math.abs(amount) >= 100000) {
    return formatMinorCurrencyCompact(amount, currency)
  }
  return formatCurrency(amount, currency)
}

export default function ReactivationPage() {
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

  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    dateRange,
  })

  const periodTotals = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) {
      return {
        reactivationMrr: metrics?.movement?.reactivationMrr ?? 0,
        reactivationSubscriptions: 0,
      }
    }

    return metrics.history.reduce(
      (acc, snapshot) => ({
        reactivationMrr: acc.reactivationMrr + (snapshot.reactivationMrr ?? 0),
        reactivationSubscriptions: acc.reactivationSubscriptions + (snapshot.reactivationSubscriptions ?? 0),
      }),
      { reactivationMrr: 0, reactivationSubscriptions: 0 }
    )
  }, [metrics])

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
            <h1 className="text-2xl font-bold tracking-tight">Reactivation MRR</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            Track revenue from customers who previously churned but came back
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Hero Section */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <MetricHero
                title="Reactivation MRR"
                value={formatLargeCurrency(periodTotals.reactivationMrr, reportingCurrency)}
                subtitle={`Total ${getDateRangeLabel({ lowercase: true })}`}
                info="Revenue from customers who previously churned but resubscribed."
              />

              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Reactivated Subscriptions</p>
                  <p className="text-xl font-bold">{periodTotals.reactivationSubscriptions}</p>
                </div>
              </div>
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                Reactivation Summary
              </h3>
              <ReactivationSummary
                reactivationSubscriptions={periodTotals.reactivationSubscriptions}
                reactivationMrr={periodTotals.reactivationMrr}
                totalMrr={metrics.summary.mrr}
              />
            </div>
          </div>

          {/* Trend Charts - Side by Side */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">Reactivation MRR Trend</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Track revenue recovered from returning customers over time
              </p>
              <ReactivationMrrLineChart data={metrics.history} height={350} drilldownScope={drilldownScope} />
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">Reactivated Subscriptions</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Count of subscriptions from returning customers
              </p>
              <ReactivationSubscriptionsChart data={metrics.history} height={350} drilldownScope={drilldownScope} />
            </div>
          </div>

          {/* Monthly Breakdown */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="font-bold mb-4">Monthly Reactivation Breakdown</h3>
            <ReactivationBreakdownChart
              history={metrics.history}
              drilldownScope={drilldownScope}
            />
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
            <Info className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="text-lg font-semibold mb-2">No Reactivation Data Available</h3>
          <p className="text-muted-foreground max-w-md">
            {scope === 'portfolio'
              ? "Connect a payment provider to start tracking customer reactivations."
              : "This context doesn't have any reactivation data yet."}
          </p>
        </div>
      )}
    </div>
  )
}
