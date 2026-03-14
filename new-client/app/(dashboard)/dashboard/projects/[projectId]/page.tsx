'use client'

import { use } from 'react'
import Link from 'next/link'
import { useProject } from '@/lib/hooks/use-projects'
import { useProjectMetrics } from '@/lib/hooks/use-metrics'
import { useProjectIntegrationStatuses } from '@/lib/hooks/use-backfill-status'
import { EmptyState } from '@/components/dashboard/empty-state'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { BackfillProgress } from '@/components/dashboard/backfill-progress'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Loader2, Plug, ChevronRight, AlertCircle, TrendingUp } from 'lucide-react'

export default function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params)
  const { project, isLoading: projectLoading, refresh: refreshProject } = useProject(projectId)
  const { data: metrics, isLoading: metricsLoading, period, setPeriod } = useProjectMetrics(projectId)
  const { statuses, isLoading: statusLoading } = useProjectIntegrationStatuses(projectId)

  if (projectLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!project) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Project Not Found"
        description="The project you're looking for doesn't exist or you don't have access."
        action={{ label: 'Back to Dashboard', href: '/dashboard' }}
      />
    )
  }

  const hasIntegrations = project.integrations.length > 0
  const hasMetrics = Boolean(metrics?.summary && metrics.summary.mrr > 0)
  const summary = metrics?.summary

  const formatCurrency = (amount: number) => new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount / 100)

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{project.name}</h1>
            <Badge variant="secondary" className="text-xs">
              {project.integrations.length} integration{project.integrations.length !== 1 ? 's' : ''}
            </Badge>
          </div>
          <p className="text-muted-foreground">
            {hasIntegrations ? 'Project metrics and integration health' : 'Connect an integration to start tracking revenue'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <Link href={`/dashboard/projects/${projectId}/integrations`}>
            <Button variant="outline" size="sm">
              <Plug className="mr-2 h-4 w-4" />
              Manage Integrations
            </Button>
          </Link>
        </div>
      </div>

      {!hasIntegrations && (
        <EmptyState
          icon={Plug}
          title="No Integrations Connected"
          description="This project needs a connected billing provider before metrics can appear."
          action={{
            label: 'Connect Integration',
            href: `/dashboard/projects/${projectId}/integrations/connect`,
          }}
        />
      )}

      {hasIntegrations && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold">Integration Sync Overview</h2>
              <p className="text-sm text-muted-foreground">Live backfill and restate progress per integration.</p>
            </div>
            <Link href={`/dashboard/projects/${projectId}/integrations`}>
              <Button variant="ghost" size="sm" className="text-xs">
                Open hub <ChevronRight className="ml-1 h-3 w-3" />
              </Button>
            </Link>
          </div>

          {statusLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="space-y-4">
              {statuses.map((status) => (
                <BackfillProgress
                  key={status.integration?.id || status.currentStep?.key}
                  status={status}
                  title={`${status.integration?.provider?.toUpperCase() || 'Integration'} sync`}
                  onComplete={() => refreshProject()}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {hasIntegrations && hasMetrics && summary && (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <MetricsCard title="Monthly Recurring Revenue" value={formatCurrency(summary.mrr)} loading={metricsLoading} />
            <MetricsCard title="Annual Run Rate" value={formatCurrency(summary.arr)} loading={metricsLoading} />
            <MetricsCard title="Active Customers" value={summary.activeCustomers} loading={metricsLoading} />
            <MetricsCard title="Churn Rate" value={`${summary.churnRate.toFixed(1)}%`} loading={metricsLoading} />
          </div>

          <div className="rounded-lg border border-border bg-card p-6">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h3 className="font-bold">Connected Integrations</h3>
                <p className="text-sm text-muted-foreground">Open a specific integration to inspect metrics and sync history.</p>
              </div>
              <Link href={`/dashboard/projects/${projectId}/integrations/connect`}>
                <Button variant="outline" size="sm">Connect Another</Button>
              </Link>
            </div>

            <div className="space-y-3">
              {project.integrations.map((integration) => (
                <Link
                  key={integration.id}
                  href={`/dashboard/projects/${projectId}/integrations/${integration.id}`}
                  className="flex items-center justify-between rounded-lg border border-border p-4 transition-colors hover:border-primary/30"
                >
                  <div>
                    <p className="font-medium capitalize">{integration.provider}</p>
                    <p className="text-xs text-muted-foreground font-mono">{integration.platformId || 'Connected'}</p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </Link>
              ))}
            </div>
          </div>
        </>
      )}

      {hasIntegrations && !hasMetrics && !statuses.some((status) => status.status === 'running' || status.status === 'pending') && (
        <EmptyState
          icon={TrendingUp}
          title="No Revenue Data Yet"
          description="The integration is connected, but there is no recurring revenue history available yet."
        />
      )}
    </div>
  )
}
