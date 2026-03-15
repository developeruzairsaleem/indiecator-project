'use client'

import Link from 'next/link'
import { use, useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { startIntegrationBackfill, startIntegrationSync } from '@/lib/api'
import { useProject } from '@/lib/hooks/use-projects'
import { useProjectIntegrationOverview } from '@/lib/hooks/use-project-integration-overview'
import { useBackfillStatus } from '@/lib/hooks/use-backfill-status'
import { BackfillProgress } from '@/components/dashboard/backfill-progress'
import { EmptyState } from '@/components/dashboard/empty-state'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { formatUtcDate } from '@/lib/date-format'
import { AlertCircle, ArrowLeft, Check, Loader2, RefreshCw } from 'lucide-react'

function formatProvider(provider: string) {
  return provider.charAt(0).toUpperCase() + provider.slice(1)
}

function formatRelativeTime(value: string | null) {
  if (!value) return 'Never'

  const diffMs = Date.now() - new Date(value).getTime()
  const diffMin = Math.max(0, Math.floor(diffMs / 60000))

  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`

  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `${diffHours}h ago`

  return `${Math.floor(diffHours / 24)}d ago`
}

export default function IntegrationTrackingPage({ params }: { params: Promise<{ projectId: string; integrationId: string }> }) {
  const { projectId, integrationId } = use(params)
  const { project, isLoading: projectLoading, refresh: refreshProject } = useProject(projectId)
  const { overview, refresh: refreshOverview } = useProjectIntegrationOverview(projectId)
  const { status: syncStatus, refresh: refreshStatus, startPolling } = useBackfillStatus(integrationId)
  const [actionLoading, setActionLoading] = useState<'sync' | 'backfill' | null>(null)
  const previousSyncStatusRef = useRef<string | null>(null)
  const supabase = createClient()

  const integration = project?.integrations?.find((item) => item.id === integrationId)
  const integrationOverview = overview?.integrations.find((item) => item.id === integrationId)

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
      await refreshOverview()
      startPolling()
      await refreshProject()
    } finally {
      setActionLoading(null)
    }
  }, [integrationId, refreshOverview, refreshProject, refreshStatus, startPolling, supabase.auth])

  useEffect(() => {
    const previousStatus = previousSyncStatusRef.current
    previousSyncStatusRef.current = syncStatus?.status || null

    const transitionedFromActiveState =
      previousStatus === 'running' || previousStatus === 'pending'

    if (syncStatus?.status === 'completed' && transitionedFromActiveState) {
      void refreshProject()
      void refreshOverview()
    }
  }, [refreshOverview, refreshProject, syncStatus?.status])

  if (projectLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!project || !integration) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Integration Not Found"
        description="The integration you’re trying to track no longer exists."
        action={{ label: 'Back to Projects', href: '/dashboard/projects' }}
      />
    )
  }

  const isBusy = syncStatus?.status === 'running'

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <Link href="/dashboard/projects">
          <Button variant="ghost" size="sm" className="pl-0 text-muted-foreground">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Projects
          </Button>
        </Link>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight">{project.name} · {formatProvider(integration.provider)}</h1>
              <Badge variant="secondary" className={integration.isActive ? 'bg-emerald-500/10 text-emerald-600' : ''}>
                {integration.isActive ? <Check className="mr-1 h-3 w-3" /> : null}
                {integration.isActive ? 'Active' : 'Inactive'}
              </Badge>
              {syncStatus ? (
                <Badge variant={syncStatus.status === 'failed' ? 'destructive' : syncStatus.status === 'running' ? 'default' : 'outline'}>
                  {syncStatus.status}
                </Badge>
              ) : null}
            </div>
            <p className="text-sm font-mono text-muted-foreground">{integration.platformId || 'Connected account'}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Use this page only for sync and backfill tracking. All project creation and integration connection happens on the Projects page.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => runAction('sync')} disabled={Boolean(actionLoading) || isBusy}>
              {actionLoading === 'sync' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              Sync Now
            </Button>
            <Button size="sm" onClick={() => runAction('backfill')} disabled={Boolean(actionLoading)}>
              {actionLoading === 'backfill' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              Re-run Backfill
            </Button>
          </div>
        </div>
      </div>

      {integrationOverview ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Card className="border-border/80">
            <CardContent className="p-5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Customers in DB</p>
              <p className="mt-2 text-3xl font-semibold">{integrationOverview.dbCounts.customers.toLocaleString()}</p>
            </CardContent>
          </Card>
          <Card className="border-border/80">
            <CardContent className="p-5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Subscriptions in DB</p>
              <p className="mt-2 text-3xl font-semibold">{integrationOverview.dbCounts.subscriptions.toLocaleString()}</p>
            </CardContent>
          </Card>
          <Card className="border-border/80">
            <CardContent className="p-5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Invoices in DB</p>
              <p className="mt-2 text-3xl font-semibold">{integrationOverview.dbCounts.invoices.toLocaleString()}</p>
            </CardContent>
          </Card>
          <Card className="border-border/80">
            <CardContent className="p-5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Snapshot coverage</p>
              <p className="mt-2 text-sm font-medium">
                {integrationOverview.coverage.firstSnapshotAt && integrationOverview.coverage.lastSnapshotAt
                  ? `${formatUtcDate(integrationOverview.coverage.firstSnapshotAt)} - ${formatUtcDate(integrationOverview.coverage.lastSnapshotAt)}`
                  : 'Awaiting backfill'}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Last sync {formatRelativeTime(integration.lastSyncAt)}
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <BackfillProgress
        integrationId={integrationId}
        status={syncStatus}
        title={`${formatProvider(integration.provider)} backfill tracking`}
        onRetry={() => runAction('backfill')}
      />
    </div>
  )
}
