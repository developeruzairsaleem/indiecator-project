'use client'

export const runtime = 'edge'

import { use } from 'react'
import { useProject } from '@/lib/hooks/use-projects'
import { useProjectMetrics } from '@/lib/hooks/use-metrics'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { Button } from '@/components/ui/button'
import { Loader2, CreditCard } from 'lucide-react'

export default function ProjectSubscriptionsPage({ params }: { params: Promise<{ projectId: string }> }) {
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

  const hasMetrics = metrics && metrics.summary && metrics.summary.activeSubscriptions > 0

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Subscriptions</h1>
          <p className="text-muted-foreground">
            {project?.name} - Subscription overview and analytics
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
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <MetricsCard
            title="Active Subscriptions"
            value={metrics.summary.activeSubscriptions}
            loading={metricsLoading}
          />
          <MetricsCard
            title="MRR"
            value={formatCurrency(metrics.summary.mrr)}
            loading={metricsLoading}
          />
          <MetricsCard
            title="Avg. Subscription Value"
            value={formatCurrency(metrics.summary.activeSubscriptions > 0 ? metrics.summary.mrr / metrics.summary.activeSubscriptions : 0)}
            loading={metricsLoading}
          />
          <MetricsCard
            title="Churn Rate"
            value={`${(metrics.summary.churnRate || 0).toFixed(1)}%`}
            loading={metricsLoading}
          />
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <CreditCard className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-lg font-bold mb-2">No Subscription Data Yet</h3>
          <p className="text-muted-foreground max-w-md">
            Connect an integration to start tracking your subscriptions.
          </p>
        </div>
      )}
    </div>
  )
}
