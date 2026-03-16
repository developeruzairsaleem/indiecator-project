'use client'

import { use } from 'react'
import { useProject } from '@/lib/hooks/use-projects'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { Loader2, DollarSign } from 'lucide-react'
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'

export default function ProjectRevenuePage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params)
  const reportingCurrency = useReportingCurrency()
  const { project, isLoading: projectLoading } = useProject(projectId)
  const { dateRange, getDateRangeLabel } = useMetricsContext()
  const { data: metrics, isLoading: metricsLoading } = useContextMetrics({
    scope: 'project',
    projectId,
    integrationId: null,
    planId: null,
    dateRange,
  })

  if (projectLoading || metricsLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const hasMetrics = metrics && metrics.summary && (metrics.summary.grossRevenue > 0 || metrics.summary.netRevenue > 0)

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Revenue</h1>
          <p className="text-muted-foreground">
            {project?.name} - Revenue breakdown and analytics for {getDateRangeLabel({ lowercase: true })}
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Key Metrics */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <MetricsCard
              title="Gross Revenue"
              value={formatMinorCurrency(metrics.summary.grossRevenue, reportingCurrency)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Net Revenue"
              value={formatMinorCurrency(metrics.summary.netRevenue, reportingCurrency)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Fees"
              value={formatMinorCurrency(metrics.summary.fees, reportingCurrency)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Refunds"
              value={formatMinorCurrency(metrics.summary.refunds, reportingCurrency)}
              loading={metricsLoading}
            />
          </div>

          {/* Revenue Breakdown */}
          <div className="border border-border bg-card p-6">
            <h3 className="font-bold mb-6">Revenue Summary</h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Gross Revenue</span>
                <span className="font-mono text-sm">
                  {formatMinorCurrency(metrics.summary.grossRevenue, reportingCurrency)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Processing Fees</span>
                <span className="font-mono text-sm text-amber-500">
                  -{formatMinorCurrency(metrics.summary.fees, reportingCurrency)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Refunds</span>
                <span className="font-mono text-sm text-destructive">
                  -{formatMinorCurrency(metrics.summary.refunds, reportingCurrency)}
                </span>
              </div>
              
              <div className="border-t border-border pt-4 mt-4">
                <div className="flex items-center justify-between">
                  <span className="font-bold">Net Revenue (Take Home)</span>
                  <span className="font-mono font-bold text-emerald-500">
                    {formatMinorCurrency(metrics.summary.netRevenue, reportingCurrency)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <DollarSign className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-lg font-bold mb-2">No Revenue Data Yet</h3>
          <p className="text-muted-foreground max-w-md">
            Connect an integration to start tracking your revenue.
          </p>
        </div>
      )}
    </div>
  )
}
