'use client'

import { useEffect } from 'react'
import { useBackfillStatus } from '@/lib/hooks/use-backfill-status'
import { Loader2, Check, AlertCircle, Database, Users, CreditCard, FileText, Receipt, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/utils'

interface BackfillProgressProps {
  integrationId: string
  onComplete?: () => void
}

const steps = [
  { key: 'products', label: 'Products', icon: Database },
  { key: 'prices', label: 'Prices', icon: FileText },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'subscriptions', label: 'Subscriptions', icon: CreditCard },
  { key: 'invoices', label: 'Invoices', icon: Receipt },
  { key: 'charges', label: 'Charges', icon: Receipt },
  { key: 'metrics', label: 'Calculating Metrics', icon: TrendingUp },
]

export function BackfillProgress({ integrationId, onComplete }: BackfillProgressProps) {
  const { status, startPolling, stopPolling } = useBackfillStatus(integrationId)

  useEffect(() => {
    if (integrationId) {
      startPolling()
    }
    return () => stopPolling()
  }, [integrationId, startPolling, stopPolling])

  useEffect(() => {
    if (status?.status === 'completed' && onComplete) {
      onComplete()
    }
  }, [status, onComplete])

  if (!status) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (status.status === 'failed') {
    return (
      <div className="p-6 border border-destructive/20 bg-destructive/5 rounded-lg">
        <div className="flex items-center gap-3 mb-3">
          <AlertCircle className="h-5 w-5 text-destructive" />
          <h3 className="font-bold text-destructive">Sync Failed</h3>
        </div>
        <p className="text-sm text-muted-foreground mb-4">{status.error || 'An error occurred during sync'}</p>
      </div>
    )
  }

  const currentStep = status.progress?.step || ''
  const percentage = status.progress?.percentage || 0

  return (
    <div className="p-6 border border-border bg-card">
      <div className="flex items-center gap-3 mb-6">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        <div>
          <h3 className="font-bold">Syncing Your Stripe Data...</h3>
          <p className="text-sm text-muted-foreground">Usually takes 1-3 minutes depending on data volume</p>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="relative h-2 bg-muted rounded-full mb-6 overflow-hidden">
        <div 
          className="absolute inset-y-0 left-0 bg-primary transition-all duration-500 ease-out"
          style={{ width: `${percentage}%` }}
        />
        <div 
          className="absolute inset-y-0 left-0 bg-primary/50 animate-pulse"
          style={{ width: `${percentage}%` }}
        />
      </div>

      {/* Step List */}
      <div className="space-y-3">
        {steps.map((step, index) => {
          const isComplete = status.stats && (status.stats as any)[step.key] !== undefined
          const isCurrent = currentStep.toLowerCase().includes(step.key)
          const isPending = !isComplete && !isCurrent

          return (
            <div 
              key={step.key}
              className={cn(
                "flex items-center gap-3 p-3 rounded-lg transition-colors",
                isCurrent && "bg-primary/5 border border-primary/20",
                isComplete && "opacity-70"
              )}
            >
              <div className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center",
                isComplete && "bg-emerald-500/10 text-emerald-500",
                isCurrent && "bg-primary/10 text-primary",
                isPending && "bg-muted text-muted-foreground"
              )}>
                {isComplete ? (
                  <Check className="h-4 w-4" />
                ) : isCurrent ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <step.icon className="h-4 w-4" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className={cn(
                  "text-sm font-medium",
                  isPending && "text-muted-foreground"
                )}>
                  {step.label}
                </p>
                {isComplete && status.stats && (
                  <p className="text-xs text-muted-foreground font-mono">
                    {(status.stats as any)[step.key]?.toLocaleString() || '0'} synced
                  </p>
                )}
                {isCurrent && status.progress && (
                  <p className="text-xs text-primary font-mono">
                    {status.progress.current?.toLocaleString() || 0} / {status.progress.total?.toLocaleString() || '?'}
                  </p>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
