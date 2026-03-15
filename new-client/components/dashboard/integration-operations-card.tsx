'use client'

import Link from 'next/link'
import { AlertCircle, CheckCircle2, Clock3, Database, Loader2, PlayCircle, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { formatUtcDate } from '@/lib/date-format'
import { cn } from '@/lib/utils'
import type { ProjectIntegrationOverview } from '@/lib/api'

interface IntegrationOperationsCardProps {
  projectId: string
  overview: ProjectIntegrationOverview
  actionLoading?: 'sync' | 'backfill' | null
  onSync?: (integrationId: string) => Promise<void> | void
  onBackfill?: (integrationId: string) => Promise<void> | void
}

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

function getProgressPercentage(overview: ProjectIntegrationOverview) {
  const steps = overview.sync.steps || []
  if (!steps.length) return 0

  const completedSteps = steps.filter((step) => step.status === 'completed').length
  const currentStepOrder = overview.sync.currentStep?.order || completedSteps

  if (overview.sync.status === 'completed') return 100
  if (overview.sync.status === 'failed') {
    return Math.round((completedSteps / steps.length) * 100)
  }

  return Math.round((currentStepOrder / steps.length) * 100)
}

function getStatusMeta(overview: ProjectIntegrationOverview) {
  if (overview.flags.isSyncing) {
    return {
      label: overview.sync.jobType === 'daily' ? 'Syncing' : 'Backfill running',
      variant: 'default' as const,
      icon: Loader2,
      iconClassName: 'animate-spin',
    }
  }

  if (overview.flags.syncFailed) {
    return {
      label: 'Needs attention',
      variant: 'destructive' as const,
      icon: AlertCircle,
      iconClassName: '',
    }
  }

  if (overview.flags.hasBackfilledData) {
    return {
      label: 'DB synced',
      variant: 'secondary' as const,
      icon: CheckCircle2,
      iconClassName: 'text-emerald-600',
    }
  }

  return {
    label: 'Awaiting backfill',
    variant: 'outline' as const,
    icon: Clock3,
    iconClassName: 'text-amber-600',
  }
}

export function IntegrationOperationsCard({
  projectId,
  overview,
  actionLoading = null,
  onSync,
  onBackfill,
}: IntegrationOperationsCardProps) {
  const statusMeta = getStatusMeta(overview)
  const StatusIcon = statusMeta.icon
  const progress = getProgressPercentage(overview)
  const hasCoverage = overview.coverage.firstSnapshotAt && overview.coverage.lastSnapshotAt

  return (
    <Card className="border-border/80">
      <CardHeader className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <CardTitle className="text-lg">{formatProvider(overview.provider)}</CardTitle>
              <Badge variant={statusMeta.variant} className="gap-1.5 text-xs">
                <StatusIcon className={cn('h-3 w-3', statusMeta.iconClassName)} />
                {statusMeta.label}
              </Badge>
              <Badge variant="outline" className="text-xs">
                {overview.isActive ? 'Connected' : 'Inactive'}
              </Badge>
            </div>
            <CardDescription className="font-mono text-xs">
              {overview.platformId || 'Connected account'}
            </CardDescription>
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Last sync</p>
            <p className="text-sm font-medium">{formatRelativeTime(overview.lastSyncAt)}</p>
          </div>
        </div>

        {(overview.flags.isSyncing || overview.flags.syncFailed) && (
          <div className="space-y-2 rounded-lg border border-border bg-muted/30 px-3 py-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              <div>
                <p className="font-medium">{overview.sync.currentStep?.label || 'Preparing sync job'}</p>
                <p className="text-xs text-muted-foreground">
                  {overview.sync.jobType.toUpperCase()} · {overview.sync.status.toUpperCase()}
                </p>
              </div>
              <p className="text-xs font-mono text-muted-foreground">{progress}%</p>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary transition-all duration-500" style={{ width: `${progress}%` }} />
            </div>
            {overview.sync.error ? (
              <p className="text-xs text-destructive">{overview.sync.error}</p>
            ) : null}
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Customers', overview.dbCounts.customers],
            ['Subscriptions', overview.dbCounts.subscriptions],
            ['Invoices', overview.dbCounts.invoices],
            ['Snapshots', overview.dbCounts.snapshots],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-border bg-background px-3 py-3">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
              <p className="mt-1 text-lg font-semibold">{Number(value).toLocaleString()}</p>
            </div>
          ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-border bg-background px-3 py-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-medium">
              <Database className="h-4 w-4 text-primary" />
              DB sync coverage
            </div>
            <p className="text-sm text-muted-foreground">
              {hasCoverage
                ? `${formatUtcDate(overview.coverage.firstSnapshotAt!)} to ${formatUtcDate(overview.coverage.lastSnapshotAt!)}`
                : overview.flags.hasBackfilledData
                  ? 'Data exists locally, but snapshots are still rebuilding.'
                  : 'No backfilled snapshot history yet.'}
            </p>
          </div>

          <div className="rounded-lg border border-border bg-background px-3 py-3">
            <p className="text-sm font-medium">Cursor freshness</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {overview.sync.cursorLagHours == null
                ? 'No sync cursor recorded yet.'
                : `${overview.sync.cursorLagHours.toFixed(1)}h since last cursor update`}
            </p>
          </div>

          <div className="rounded-lg border border-border bg-background px-3 py-3">
            <p className="text-sm font-medium">Backfill summary</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {overview.sync.summary.customers || overview.sync.summary.invoices || overview.sync.summary.snapshots
                ? `${(overview.sync.summary.customers || 0).toLocaleString()} customers, ${(overview.sync.summary.invoices || 0).toLocaleString()} invoices, ${(overview.sync.summary.snapshots || 0).toLocaleString()} snapshots`
                : 'No completed backfill summary recorded yet.'}
            </p>
          </div>
        </div>
      </CardContent>

      <CardFooter className="flex flex-col gap-3 border-t border-border/80 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs text-muted-foreground">
          {overview.flags.hasBackfilledData
            ? `Movements synced: ${overview.dbCounts.movements.toLocaleString()}`
            : 'Run the first backfill to populate customers, invoices, snapshots, and movements.'}
        </div>

        <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
          {onSync ? (
            <Button
              variant="outline"
              size="sm"
              disabled={overview.flags.isSyncing || actionLoading !== null}
              onClick={() => onSync(overview.id)}
            >
              {actionLoading === 'sync' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              Sync now
            </Button>
          ) : null}
          {onBackfill ? (
            <Button
              size="sm"
              variant={overview.flags.syncFailed || overview.flags.needsInitialBackfill ? 'default' : 'outline'}
              disabled={actionLoading !== null}
              onClick={() => onBackfill(overview.id)}
            >
              {actionLoading === 'backfill' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <PlayCircle className="mr-2 h-4 w-4" />
              )}
              {overview.flags.hasBackfilledData ? 'Re-run backfill' : 'Run backfill'}
            </Button>
          ) : null}
          <Link href={`/dashboard/projects/${projectId}/integrations/${overview.id}`}>
            <Button variant="ghost" size="sm">Open details</Button>
          </Link>
        </div>
      </CardFooter>
    </Card>
  )
}
