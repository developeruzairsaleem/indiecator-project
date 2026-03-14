'use client'

import { use, useCallback, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useProject } from '@/lib/hooks/use-projects'
import { useIntegrationMetrics } from '@/lib/hooks/use-metrics'
import { useBackfillStatus } from '@/lib/hooks/use-backfill-status'
import { startIntegrationBackfill, startIntegrationSync } from '@/lib/api'
import { BackfillProgress } from '@/components/dashboard/backfill-progress'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { MrrLineChart, MrrMovementChart } from '@/components/charts'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Loader2, AlertCircle, Check, RefreshCw, TrendingUp, BarChart3 } from 'lucide-react'

export default function IntegrationPage({ params }: { params: Promise<{ projectId: string; integrationId: string }> }) {
  const { projectId, integrationId } = use(params)
  const { project, isLoading: projectLoading, refresh: refreshProject } = useProject(projectId)
  const { data: metrics, isLoading: metricsLoading, period, setPeriod } = useIntegrationMetrics(integrationId)
  const { status: syncStatus, refresh: refreshStatus, startPolling } = useBackfillStatus(integrationId)
  const [actionLoading, setActionLoading] = useState<'sync' | 'backfill' | null>(null)
  const supabase = createClient()

  const integration = project?.integrations?.find((item) => item.id === integrationId)

  const runAction = useCallback(async (type: 'sync' | 'backfill') => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) return

    setActionLoading(type)
    try {
      if (type === 'sync') {
        await startIntegrationSync(session.access_token, integrationId)
      } else {
        await startIntegrationBackfill(session.access_token, integrationId)
      }
      await refreshStatus()
      startPolling()
      await refreshProject()
    } finally {
      setActionLoading(null)
    }
  }, [integrationId, refreshProject, refreshStatus, startPolling, supabase.auth])

  if (projectLoading) {
    return <div className="flex items-center justify-center py-24"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
  }

  if (!project || !integration) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <AlertCircle className="mb-4 h-12 w-12 text-muted-foreground" />
        <h3 className="mb-2 text-lg font-bold">Integration Not Found</h3>
        <p className="text-muted-foreground">The integration you're looking for doesn't exist.</p>
      </div>
    )
  }

  const formatCurrency = (amount: number) => new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount / 100)

  const hasMetrics = Boolean(metrics?.summary && metrics.summary.mrr > 0)
  const isBusy = syncStatus?.status === 'running' || syncStatus?.status === 'pending'
  const summary = metrics?.summary

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight capitalize">{integration.provider}</h1>
            <Badge variant="secondary" className={integration.isActive ? 'bg-emerald-500/10 text-emerald-600' : ''}>
              {integration.isActive ? <Check className="mr-1 h-3 w-3" /> : null}
              {integration.isActive ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          <p className="text-sm font-mono text-muted-foreground">{integration.platformId || 'Connected'}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => runAction('sync')} disabled={Boolean(actionLoading) || isBusy}>
            {actionLoading === 'sync' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Sync Now
          </Button>
          <Button size="sm" onClick={() => runAction('backfill')} disabled={Boolean(actionLoading)}>
            {actionLoading === 'backfill' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Re-run Backfill
          </Button>
          {hasMetrics && (
            <div className="flex items-center gap-2 rounded-lg bg-muted/50 p-1">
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

      <BackfillProgress
        integrationId={integrationId}
        title={`${syncStatus?.jobType === 'restate' ? 'Restate' : 'Sync'} progress`}
        onComplete={() => refreshProject()}
        onRetry={() => runAction('backfill')}
      />

      {hasMetrics && summary && (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <MetricsCard title="MRR" value={formatCurrency(summary.mrr)} loading={metricsLoading} />
            <MetricsCard title="ARR" value={formatCurrency(summary.arr)} loading={metricsLoading} />
            <MetricsCard title="Active Customers" value={summary.activeCustomers} loading={metricsLoading} />
            <MetricsCard title="Active Subscriptions" value={summary.activeSubscriptions} loading={metricsLoading} />
          </div>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-blue-500" />
                <CardTitle>MRR Trend</CardTitle>
              </div>
              <CardDescription>Monthly Recurring Revenue over the selected period</CardDescription>
            </CardHeader>
            <CardContent>
              {metrics.history?.length ? (
                <MrrLineChart data={metrics.history} height={280} />
              ) : (
                <div className="flex h-[280px] items-center justify-center text-muted-foreground">Not enough data to display trend</div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-violet-500" />
                <CardTitle>MRR Movement</CardTitle>
              </div>
              <CardDescription>Daily breakdown of new, expansion, contraction, churn, and reactivation.</CardDescription>
            </CardHeader>
            <CardContent>
              <MrrMovementChart
                scope="integration"
                projectId={projectId}
                integrationId={integrationId}
                planId={null}
                height={280}
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
