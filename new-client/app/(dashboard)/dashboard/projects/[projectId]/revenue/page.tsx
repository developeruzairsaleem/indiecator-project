'use client'

export const runtime = 'edge'

import { use } from 'react'
import { useProject } from '@/lib/hooks/use-projects'
import { useProjectMetrics } from '@/lib/hooks/use-metrics'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { Button } from '@/components/ui/button'
import { Loader2, DollarSign } from 'lucide-react'

export default function ProjectRevenuePage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params)
  const { project, isLoading: projectLoading } = useProject(projectId)
  const { data: metrics, isLoading: metricsLoading, period, setPeriod } = useProjectMetrics(projectId)

  if (projectLoading || metricsLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount / 100)
  }

  const hasMetrics = metrics && metrics.summary && (metrics.summary.grossRevenue > 0 || metrics.summary.netRevenue > 0)

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Revenue</h1>
          <p className="text-muted-foreground">
            {project?.name} - Revenue breakdown and analytics
          </p>
        </div>
        
        <div className="flex items-center gap-2 bg-muted/50 p-1 rounded-lg">
          {['7d', '30d', '90d'].map((p) => (
            <Button
              key={p}
              variant={period === p ? 'default' : 'ghost'}
              size="sm"
              className="h-7 text-xs"
              onClick={() => setPeriod(p)}
            >
              {p === '7d' ? '7 Days' : p === '30d' ? '30 Days' : '90 Days'}
            </Button>
          ))}
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Key Metrics */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <MetricsCard
              title="Gross Revenue"
              value={formatCurrency(metrics.summary.grossRevenue)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Net Revenue"
              value={formatCurrency(metrics.summary.netRevenue)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Fees"
              value={formatCurrency(metrics.summary.fees)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Refunds"
              value={formatCurrency(metrics.summary.refunds)}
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
                  {formatCurrency(metrics.summary.grossRevenue)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Processing Fees</span>
                <span className="font-mono text-sm text-amber-500">
                  -{formatCurrency(metrics.summary.fees)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Refunds</span>
                <span className="font-mono text-sm text-destructive">
                  -{formatCurrency(metrics.summary.refunds)}
                </span>
              </div>
              
              <div className="border-t border-border pt-4 mt-4">
                <div className="flex items-center justify-between">
                  <span className="font-bold">Net Revenue (Take Home)</span>
                  <span className="font-mono font-bold text-emerald-500">
                    {formatCurrency(metrics.summary.netRevenue)}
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
