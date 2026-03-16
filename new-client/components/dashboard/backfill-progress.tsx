'use client'

import { useEffect, useMemo, useRef } from 'react'
import type { ComponentType } from 'react'
import { Check, AlertCircle, Loader2, Database, FileText, Users, CreditCard, Receipt, TrendingUp, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useBackfillStatus } from '@/lib/hooks/use-backfill-status'
import type { BackfillStatus } from '@/lib/api'

interface BackfillProgressProps {
  integrationId?: string
  status?: BackfillStatus | null
  title?: string
  onComplete?: () => void
  onRetry?: () => void
}

const iconByStep: Record<string, ComponentType<{ className?: string }>> = {
  products: Database,
  prices: FileText,
  customers: Users,
  subscriptions: CreditCard,
  invoices: Receipt,
  invoice_movements: TrendingUp,
  churn_completion: RefreshCw,
  charges: Receipt,
  snapshots: TrendingUp,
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

function formatElapsed(startedAt: string | null) {
  if (!startedAt) return '--'
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000))
  const mins = Math.floor(diffSec / 60)
  const secs = diffSec % 60
  if (mins === 0) return `${secs}s`
  return `${mins}m ${secs}s`
}

function getProgressPercentage(status: BackfillStatus) {
  if (!status.steps.length) return 0
  const completedSteps = status.steps.filter((step) => step.status === 'completed').length
  const currentStepOrder = status.currentStep?.order || completedSteps
  if (status.status === 'completed') return 100
  if (status.status === 'failed') {
    return Math.round((completedSteps / status.steps.length) * 100)
  }
  return Math.round((currentStepOrder / status.steps.length) * 100)
}

export function BackfillProgress({ integrationId, status: providedStatus, title, onComplete, onRetry }: BackfillProgressProps) {
  const { status: liveStatus, startPolling, stopPolling } = useBackfillStatus(providedStatus ? null : integrationId || null)
  const status = providedStatus || liveStatus
  const previousStatusRef = useRef<string | null>(null)

  useEffect(() => {
    if (!providedStatus && integrationId) {
      startPolling()
      return () => stopPolling()
    }
  }, [integrationId, providedStatus, startPolling, stopPolling])

  useEffect(() => {
    const previousStatus = previousStatusRef.current
    previousStatusRef.current = status?.status || null

    const transitionedFromActiveState =
      previousStatus === 'running' || previousStatus === 'pending'

    if (status?.status === 'completed' && transitionedFromActiveState && onComplete) {
      onComplete()
    }
  }, [onComplete, status?.status])

  const percentage = useMemo(() => (status ? getProgressPercentage(status) : 0), [status])

  if (!status) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const currentTitle = title || `${status.jobType === 'restate' ? 'Restating' : 'Syncing'} integration`

  return (
    <div className="rounded-lg border border-border bg-card p-6 space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            {status.status === 'failed' ? (
              <AlertCircle className="h-5 w-5 text-destructive" />
            ) : status.status === 'completed' ? (
              <Check className="h-5 w-5 text-emerald-500" />
            ) : (
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
            )}
            <h3 className="font-bold">{currentTitle}</h3>
            <Badge variant="secondary" className="text-xs uppercase">
              {status.status}
            </Badge>
            <Badge variant="outline" className="text-xs uppercase">
              {status.jobType}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {status.currentStep?.label || (status.status === 'completed' ? 'All steps completed' : 'Waiting for job state')}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 text-sm lg:text-right">
          <div>
            <p className="text-muted-foreground">Elapsed</p>
            <p className="font-mono">{formatElapsed(status.startedAt)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Heartbeat</p>
            <p className="font-mono">{formatRelativeTime(status.lastHeartbeatAt)}</p>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-all duration-500" style={{ width: `${percentage}%` }} />
        </div>
        <p className="text-xs text-muted-foreground">{percentage}% complete</p>
      </div>

      <div className="space-y-2">
        {status.steps.map((step) => {
          const StepIcon = iconByStep[step.key] || Database
          const isRunning = step.status === 'running'
          const isFailed = step.status === 'failed'
          const isCompleted = step.status === 'completed'

          return (
            <div
              key={step.key}
              className={cn(
                'flex items-center gap-3 rounded-lg border px-3 py-3 transition-colors',
                isRunning && 'border-primary/30 bg-primary/5',
                isCompleted && 'border-emerald-500/20 bg-emerald-500/5',
                isFailed && 'border-destructive/30 bg-destructive/5',
                step.status === 'pending' && 'border-border bg-background'
              )}
            >
              <div className={cn(
                'flex h-9 w-9 items-center justify-center rounded-full',
                isCompleted && 'bg-emerald-500/10 text-emerald-500',
                isRunning && 'bg-primary/10 text-primary',
                isFailed && 'bg-destructive/10 text-destructive',
                step.status === 'pending' && 'bg-muted text-muted-foreground'
              )}>
                {isCompleted ? (
                  <Check className="h-4 w-4" />
                ) : isFailed ? (
                  <AlertCircle className="h-4 w-4" />
                ) : isRunning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <StepIcon className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-medium">{step.label}</p>
                  <Badge variant="outline" className="text-[10px] uppercase">
                    {step.status}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  {(step.count || 0).toLocaleString()} {step.unit || 'items'}
                </p>
                {step.error && (
                  <p className="mt-1 text-xs text-destructive">{step.error}</p>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="grid gap-3 border-t border-border pt-4 md:grid-cols-4 xl:grid-cols-8">
        {[
          ['Customers', status.summary.customers || 0],
          ['Subscriptions', status.summary.subscriptions || 0],
          ['Invoices', status.summary.invoices || 0],
          ['Movements', status.summary.invoiceMovements || 0],
          ['Churn', status.summary.churnMovements || 0],
          ['Charges', status.summary.charges || 0],
          ['Snapshot Days', status.summary.snapshots || 0],
          ['Last Sync', status.lastSyncAt ? 1 : 0],
        ].map(([label, value]) => (
          <div key={label as string}>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
            <p className="font-mono text-sm">{label === 'Last Sync' ? (status.lastSyncAt ? formatRelativeTime(status.lastSyncAt) : '--') : Number(value).toLocaleString()}</p>
          </div>
        ))}
      </div>

      {status.status === 'failed' && onRetry && (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        </div>
      )}
    </div>
  )
}
