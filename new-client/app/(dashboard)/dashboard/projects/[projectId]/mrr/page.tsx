'use client'

export const runtime = 'edge'

import { use } from 'react'
import { useProject } from '@/lib/hooks/use-projects'
import { useProjectMetrics } from '@/lib/hooks/use-metrics'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { Button } from '@/components/ui/button'
import { Loader2, TrendingUp, ArrowUpRight, ArrowDownRight } from 'lucide-react'

export default function ProjectMrrPage({ params }: { params: Promise<{ projectId: string }> }) {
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

  const hasMetrics = metrics && metrics.summary && metrics.summary.mrr > 0

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">MRR Overview</h1>
          <p className="text-muted-foreground">
            {project?.name} - Monthly Recurring Revenue breakdown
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
              title="Current MRR"
              value={formatCurrency(metrics.summary.mrr)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Annual Run Rate"
              value={formatCurrency(metrics.summary.arr)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="ARPU"
              value={formatCurrency(metrics.summary.arpu)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="MRR Churn Rate"
              value={`${(metrics.summary.mrrChurnRate || 0).toFixed(1)}%`}
              loading={metricsLoading}
            />
          </div>

          {/* MRR Movement */}
          <div className="border border-border bg-card p-6">
            <h3 className="font-bold mb-6">MRR Movement This Month</h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded bg-emerald-500" />
                  <span className="text-sm">New MRR</span>
                </div>
                <span className="font-mono text-sm text-emerald-500">
                  +{formatCurrency(metrics.movement.newMrr)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded bg-blue-500" />
                  <span className="text-sm">Expansion MRR</span>
                </div>
                <span className="font-mono text-sm text-blue-500">
                  +{formatCurrency(metrics.movement.expansionMrr)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded bg-purple-500" />
                  <span className="text-sm">Reactivation MRR</span>
                </div>
                <span className="font-mono text-sm text-purple-500">
                  +{formatCurrency(metrics.movement.reactivationMrr)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded bg-amber-500" />
                  <span className="text-sm">Contraction MRR</span>
                </div>
                <span className="font-mono text-sm text-amber-500">
                  -{formatCurrency(metrics.movement.contractionMrr)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded bg-destructive" />
                  <span className="text-sm">Churned MRR</span>
                </div>
                <span className="font-mono text-sm text-destructive">
                  -{formatCurrency(metrics.movement.churnedMrr)}
                </span>
              </div>
              
              <div className="border-t border-border pt-4 mt-4">
                <div className="flex items-center justify-between">
                  <span className="font-bold">Net MRR Movement</span>
                  <span className={`font-mono font-bold ${metrics.movement.netMrr >= 0 ? 'text-emerald-500' : 'text-destructive'}`}>
                    {metrics.movement.netMrr >= 0 ? '+' : ''}{formatCurrency(metrics.movement.netMrr)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <TrendingUp className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-lg font-bold mb-2">No MRR Data Yet</h3>
          <p className="text-muted-foreground max-w-md">
            Connect an integration to start tracking your Monthly Recurring Revenue.
          </p>
        </div>
      )}
    </div>
  )
}
