'use client'

export const runtime = 'edge'

import { use } from 'react'
import { useProject } from '@/lib/hooks/use-projects'
import { useIntegrationMetrics } from '@/lib/hooks/use-metrics'
import { useBackfillStatus } from '@/lib/hooks/use-backfill-status'
import { BackfillProgress } from '@/components/dashboard/backfill-progress'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Loader2, AlertCircle, Check, RefreshCw } from 'lucide-react'

export default function IntegrationPage({ 
  params 
}: { 
  params: Promise<{ projectId: string; integrationId: string }> 
}) {
  const { projectId, integrationId } = use(params)
  const { project, isLoading: projectLoading, refresh: refreshProject } = useProject(projectId)
  const { data: metrics, isLoading: metricsLoading, period, setPeriod } = useIntegrationMetrics(integrationId)
  const { status: backfillStatus } = useBackfillStatus(integrationId)

  const integration = project?.integrations?.find(i => i.id === integrationId)
  const isBackfilling = backfillStatus?.status === 'running' || backfillStatus?.status === 'pending'
  const backfillComplete = backfillStatus?.status === 'completed'
  const backfillFailed = backfillStatus?.status === 'failed'

  if (projectLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!project || !integration) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-bold mb-2">Integration Not Found</h3>
        <p className="text-muted-foreground">
          The integration you&apos;re looking for doesn&apos;t exist.
        </p>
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
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded bg-[#635BFF]/10 flex items-center justify-center">
              <svg viewBox="0 0 24 24" className="h-5 w-5 fill-[#635BFF]">
                <path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" />
              </svg>
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {integration.provider.charAt(0).toUpperCase() + integration.provider.slice(1)}
              </h1>
              <p className="text-sm text-muted-foreground font-mono">
                {integration.platformId || 'Connected'}
              </p>
            </div>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          <Badge 
            variant="secondary" 
            className={`text-xs ${integration.isActive ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' : 'bg-muted'}`}
          >
            {integration.isActive ? (
              <>
                <Check className="h-3 w-3 mr-1" />
                Active
              </>
            ) : 'Inactive'}
          </Badge>
          
          {hasMetrics && (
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
          )}
        </div>
      </div>

      {/* Backfilling State */}
      {(isBackfilling || (!backfillStatus && integration.isActive)) && (
        <BackfillProgress
          integrationId={integrationId}
          onComplete={() => refreshProject()}
        />
      )}

      {/* Backfill Failed */}
      {backfillFailed && (
        <div className="p-6 border border-destructive/20 bg-destructive/5 rounded-lg">
          <div className="flex items-center gap-3 mb-3">
            <AlertCircle className="h-5 w-5 text-destructive" />
            <h3 className="font-bold text-destructive">Sync Failed</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            {backfillStatus?.error || 'There was a problem syncing your data.'}
          </p>
          <Button variant="outline" size="sm">
            <RefreshCw className="h-4 w-4 mr-2" />
            Retry Sync
          </Button>
        </div>
      )}

      {/* Metrics */}
      {backfillComplete && hasMetrics && (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <MetricsCard
              title="MRR"
              value={formatCurrency(metrics.summary.mrr)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="ARR"
              value={formatCurrency(metrics.summary.arr)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Active Customers"
              value={metrics.summary.activeCustomers}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Active Subscriptions"
              value={metrics.summary.activeSubscriptions}
              loading={metricsLoading}
            />
          </div>

          {/* MRR Movement */}
          <div className="border border-border bg-card p-6">
            <h3 className="font-bold mb-6">MRR Movement This Month</h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm">New MRR</span>
                <span className="font-mono text-sm text-emerald-500">
                  +{formatCurrency(metrics.movement.newMrr)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm">Expansion</span>
                <span className="font-mono text-sm text-blue-500">
                  +{formatCurrency(metrics.movement.expansionMrr)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm">Contraction</span>
                <span className="font-mono text-sm text-amber-500">
                  -{formatCurrency(metrics.movement.contractionMrr)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm">Churn</span>
                <span className="font-mono text-sm text-destructive">
                  -{formatCurrency(metrics.movement.churnedMrr)}
                </span>
              </div>
              
              <div className="border-t border-border pt-4 mt-4">
                <div className="flex items-center justify-between">
                  <span className="font-bold">Net Movement</span>
                  <span className={`font-mono font-bold ${metrics.movement.netMrr >= 0 ? 'text-emerald-500' : 'text-destructive'}`}>
                    {metrics.movement.netMrr >= 0 ? '+' : ''}{formatCurrency(metrics.movement.netMrr)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* No Metrics */}
      {backfillComplete && !hasMetrics && (
        <div className="flex flex-col items-center justify-center py-24 text-center border border-border bg-card rounded-lg">
          <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-lg font-bold mb-2">No Data Yet</h3>
          <p className="text-muted-foreground max-w-md">
            Your integration is connected but we haven&apos;t found any subscription data yet.
          </p>
        </div>
      )}
    </div>
  )
}
