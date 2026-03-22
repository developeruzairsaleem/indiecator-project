'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import {
  getMetricsDrilldown,
  type MetricsDrilldownResponse,
  type MetricsScopeParams,
} from '@/lib/api'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import {
  buildMovementGroups,
  formatAmount,
  formatSignedAmount,
  getDisplayRowData,
  MovementSection,
} from '@/components/dashboard/metrics-drilldown-shared'

export interface MetricsDrilldownBucket {
  label: string
  rangeStart: string
  rangeEnd: string
  primaryValue: number
  primaryLabel?: string
  previousValue?: number
  previousLabel?: string
  newMrr: number
  expansionMrr: number
  contractionMrr: number
  churnedMrr: number
  reactivationMrr: number
  billingSuspendedMrr: number
  billingResumedMrr: number
  fxAdjustmentMrr: number
  expansionToMrr?: number
  expansionFromMrr?: number
  contractionToMrr?: number
  contractionFromMrr?: number
}

export interface MetricsDrilldownFocus {
  title?: string
  subtitle?: string
  movementTypes?: string[]
  planId?: string
  planDirection?: 'to' | 'from'
  emptyStateMessage?: string
}

interface MetricsDrilldownDialogProps {
  open: boolean
  onClose: () => void
  scope: MetricsScopeParams
  bucket: MetricsDrilldownBucket | null
  metric: 'mrr' | 'arr'
  focus?: MetricsDrilldownFocus | null
}

function scaleBucket(bucket: MetricsDrilldownBucket, metric: 'mrr' | 'arr'): MetricsDrilldownBucket {
  if (metric === 'mrr') {
    return bucket
  }

  return {
    ...bucket,
    newMrr: bucket.newMrr * 12,
    expansionMrr: bucket.expansionMrr * 12,
    contractionMrr: bucket.contractionMrr * 12,
    churnedMrr: bucket.churnedMrr * 12,
    reactivationMrr: bucket.reactivationMrr * 12,
    billingSuspendedMrr: bucket.billingSuspendedMrr * 12,
    billingResumedMrr: bucket.billingResumedMrr * 12,
    fxAdjustmentMrr: bucket.fxAdjustmentMrr * 12,
    expansionToMrr: (bucket.expansionToMrr || 0) * 12,
    expansionFromMrr: (bucket.expansionFromMrr || 0) * 12,
    contractionToMrr: (bucket.contractionToMrr || 0) * 12,
    contractionFromMrr: (bucket.contractionFromMrr || 0) * 12,
  }
}

function SummaryRow({
  label,
  value,
  currency,
  tone,
  emphasize = false,
  signed = true,
}: {
  label: string
  value: number
  currency: string
  tone?: string
  emphasize?: boolean
  signed?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className={cn('text-muted-foreground', emphasize && 'font-semibold text-foreground')}>{label}</span>
      <span className={cn('font-mono', emphasize ? 'text-base font-semibold' : 'font-medium', tone)}>
        {signed ? formatSignedAmount(value, currency) : formatAmount(value, currency)}
      </span>
    </div>
  )
}

export function MetricsDrilldownDialog({
  open,
  onClose,
  scope,
  bucket,
  metric,
  focus = null,
}: MetricsDrilldownDialogProps) {
  const selectedReportingCurrency = useReportingCurrency()
  const [data, setData] = useState<MetricsDrilldownResponse | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !bucket) return

    let cancelled = false
    const activeBucket = bucket

    async function load() {
      try {
        setIsLoading(true)
        setError(null)

        const supabase = createClient()
        const {
          data: { session },
        } = await supabase.auth.getSession()

        if (!session?.access_token) {
          throw new Error('Missing session')
        }

        const response = await getMetricsDrilldown(session.access_token, scope, {
          startDate: activeBucket.rangeStart,
          endDate: activeBucket.rangeEnd,
        })

        if (!cancelled) {
          setData(response)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load drilldown')
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    load()

    return () => {
      cancelled = true
    }
  }, [open, bucket, scope, selectedReportingCurrency])

  useEffect(() => {
    if (!open) {
      setData(null)
      setError(null)
      setIsLoading(false)
    }
  }, [open])

  const currency = data?.meta.reportingCurrency || 'USD'
  const metricLabel = metric === 'arr' ? 'ARR' : 'MRR'
  const multiplier = metric === 'arr' ? 12 : 1
  const activePlanId = focus?.planId || (scope.scope === 'plan' ? scope.planId : null)
  const isPlanView = Boolean(activePlanId)
  const summaryBucket = useMemo(
    () => (bucket ? scaleBucket(bucket, metric) : null),
    [bucket, metric]
  )

  const scaledMovementItems = useMemo(
    () =>
      (data?.movementItems || []).map((item) => ({
        ...item,
        nativeAmount: item.nativeAmount * multiplier,
        reportingAmount: item.reportingAmount * multiplier,
        previousMrr: item.previousMrr * multiplier,
        newMrr: item.newMrr * multiplier,
        previousReportingMrr: item.previousReportingMrr * multiplier,
        newReportingMrr: item.newReportingMrr * multiplier,
      })),
    [data?.movementItems, multiplier]
  )

  const filteredMovementItems = useMemo(() => {
    let rows = scaledMovementItems

    if (focus?.movementTypes?.length) {
      const allowed = new Set(focus.movementTypes)
      rows = rows.filter((item) => allowed.has(item.type))
    }

    if (focus?.planId && focus.planDirection === 'to') {
      rows = rows.filter((item) => item.toPlan?.id === focus.planId)
    } else if (focus?.planId && focus.planDirection === 'from') {
      rows = rows.filter((item) => item.fromPlan?.id === focus.planId)
    }

    return rows
  }, [focus, scaledMovementItems])

  const movementGroups = useMemo(
    () => buildMovementGroups(filteredMovementItems, activePlanId),
    [activePlanId, filteredMovementItems]
  )

  const movementTotals = useMemo(
    () =>
      movementGroups.reduce<Record<string, number>>((acc, group) => {
        acc[group.key] = group.rows.reduce((sum, item) => {
          const row = getDisplayRowData(item, currency, activePlanId, group.key)
          return sum + row.reportingSignedAmount
        }, 0)
        return acc
      }, {}),
    [activePlanId, currency, movementGroups]
  )

  const scaledFxTotal = (data?.fx.totalAdjustmentMrr || 0) * multiplier
  const summaryRows = (
    isPlanView
      ? [
          { label: 'New', value: movementTotals.NEW || 0, tone: 'text-emerald-600' },
          { label: 'Reactivation', value: movementTotals.REACTIVATION || 0, tone: 'text-violet-600' },
          { label: 'Upgrades In', value: movementTotals.UPGRADES_IN || 0, tone: 'text-emerald-700' },
          { label: 'Downgrades In', value: movementTotals.DOWNGRADES_IN || 0, tone: 'text-blue-600' },
          { label: 'Billing Resumed', value: movementTotals.BILLING_RESUMED || 0, tone: 'text-sky-600' },
          { label: 'Upgrades Out', value: movementTotals.UPGRADES_OUT || 0, tone: 'text-orange-600' },
          { label: 'Downgrades Out', value: movementTotals.DOWNGRADES_OUT || 0, tone: 'text-red-600' },
          { label: 'Churn', value: movementTotals.CHURN || 0, tone: 'text-red-600' },
          { label: 'Billing Suspended', value: movementTotals.BILLING_SUSPENDED || 0, tone: 'text-sky-700' },
        ]
      : [
          { label: 'New', value: movementTotals.NEW || 0, tone: 'text-emerald-600' },
          { label: 'Expansion', value: movementTotals.EXPANSION || 0, tone: 'text-blue-600' },
          { label: 'Reactivation', value: movementTotals.REACTIVATION || 0, tone: 'text-violet-600' },
          { label: 'Billing Resumed', value: movementTotals.BILLING_RESUMED || 0, tone: 'text-sky-600' },
          { label: 'Contraction', value: movementTotals.CONTRACTION || 0, tone: 'text-amber-600' },
          { label: 'Churn', value: movementTotals.CHURN || 0, tone: 'text-red-600' },
          { label: 'Billing Suspended', value: movementTotals.BILLING_SUSPENDED || 0, tone: 'text-sky-700' },
        ]
  ).filter((row) => row.value !== 0)

  if (!open || !bucket || !summaryBucket) {
    return null
  }

  const dialogTitle = focus?.title || `${metricLabel} Drilldown`
  const dialogSubtitle = focus?.subtitle || `${bucket.rangeStart} to ${bucket.rangeEnd}`
  const previousLabel = bucket.previousLabel || `Starting ${metricLabel}`
  const primaryLabel = bucket.primaryLabel || `Ending ${metricLabel}`

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 py-6" onClick={onClose}>
      <div
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-border px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{dialogTitle}</p>
            <h2 className="mt-1 text-2xl font-bold">{bucket.label}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{dialogSubtitle}</p>
          </div>
          <button onClick={onClose} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          <div className="space-y-6">
            <section className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Bucket Formula</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {isPlanView
                  ? 'Actual plan flow in this bucket. We separate revenue moving into this plan from revenue moving away from it.'
                  : 'Net customer movements in this bucket. Upgrades and downgrades are shown as their actual delta, not gross from/to MRR.'}
              </p>
              <div className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
                {typeof summaryBucket.previousValue === 'number' ? (
                  <SummaryRow label={previousLabel} value={summaryBucket.previousValue} currency={currency} signed={false} />
                ) : null}
                {summaryRows.map((row) => (
                  <SummaryRow key={row.label} label={row.label} value={row.value} currency={currency} tone={row.tone} />
                ))}
                <SummaryRow
                  label="FX Revaluation"
                  value={scaledFxTotal}
                  currency={currency}
                  tone={scaledFxTotal >= 0 ? 'text-fuchsia-600' : 'text-red-600'}
                />
              </div>
              <div className="mt-4 border-t border-border pt-3">
                <SummaryRow
                  label={primaryLabel}
                  value={summaryBucket.primaryValue}
                  currency={currency}
                  tone="text-foreground"
                  emphasize
                  signed={false}
                />
              </div>
            </section>
            {isLoading ? (
              <div className="flex h-56 items-center justify-center rounded-lg border border-border bg-card">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : error ? (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                {error}
              </div>
            ) : (
              <>
                {movementGroups.length > 0 ? (
                  movementGroups.map((group) => (
                    <MovementSection
                      key={group.key}
                      label={group.label}
                      rows={group.rows}
                      reportingCurrency={currency}
                      tone={group.tone}
                      accent={group.accent}
                      planId={activePlanId}
                      groupKey={group.key}
                    />
                  ))
                ) : (
                  <section className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
                    {focus?.emptyStateMessage || 'No customer-level business movements matched this bucket. If the chart still moved, it came from carried MRR, FX revaluation, or range aggregation rather than a new movement row.'}
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
