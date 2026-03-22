'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import {
  getMetricsDrilldown,
  type MetricsDrilldownResponse,
  type MetricsScopeParams,
} from '@/lib/api'
import { createClient } from '@/lib/supabase/client'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { cn } from '@/lib/utils'
import type { MetricsDrilldownFocus } from '@/components/dashboard/metrics-drilldown-dialog'
import {
  buildMovementGroups,
  formatAmount,
  getDisplayRowData,
  MovementSection,
} from '@/components/dashboard/metrics-drilldown-shared'

export interface MovementCountDrilldownStat {
  label: string
  value: number
  format: 'count' | 'currency' | 'percent'
  tone?: string
}

export interface MovementCountDrilldownBucket {
  label: string
  rangeStart: string
  rangeEnd: string
  stats: MovementCountDrilldownStat[]
}

interface MovementCountDrilldownDialogProps {
  open: boolean
  onClose: () => void
  scope: MetricsScopeParams
  bucket: MovementCountDrilldownBucket | null
  focus?: MetricsDrilldownFocus | null
}

function SummaryStat({
  stat,
  currency,
}: {
  stat: MovementCountDrilldownStat
  currency: string
}) {
  const value =
    stat.format === 'currency'
      ? formatAmount(stat.value, currency)
      : stat.format === 'percent'
        ? `${stat.value.toFixed(2)}%`
        : stat.value.toLocaleString()

  return (
    <div className="rounded-lg border border-border bg-card/70 p-3">
      <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{stat.label}</div>
      <div className={cn('mt-2 text-xl font-semibold', stat.tone)}>{value}</div>
    </div>
  )
}

export function MovementCountDrilldownDialog({
  open,
  onClose,
  scope,
  bucket,
  focus = null,
}: MovementCountDrilldownDialogProps) {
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
  const activePlanId = focus?.planId || (scope.scope === 'plan' ? scope.planId : null)

  const filteredMovementItems = useMemo(() => {
    let rows = data?.movementItems || []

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
  }, [data?.movementItems, focus])

  const movementGroups = useMemo(
    () => buildMovementGroups(filteredMovementItems, activePlanId),
    [activePlanId, filteredMovementItems]
  )

  const uniqueCustomerCount = useMemo(
    () => new Set(filteredMovementItems.map((item) => item.customer?.id).filter(Boolean)).size,
    [filteredMovementItems]
  )

  const totalReportingAmount = useMemo(
    () => movementGroups.reduce((sum, group) => {
      return sum + group.rows.reduce((groupSum, item) => {
        const row = getDisplayRowData(item, currency, activePlanId, group.key)
        return groupSum + Math.abs(row.reportingSignedAmount)
      }, 0)
    }, 0),
    [activePlanId, currency, movementGroups]
  )

  const summaryStats = useMemo(() => {
    const base = bucket?.stats || []
    return [
      ...base,
      { label: 'Unique Customers', value: uniqueCustomerCount, format: 'count' as const },
      { label: 'Subscription Movements', value: filteredMovementItems.length, format: 'count' as const },
      {
        label: activePlanId ? 'Plan Value' : 'Reporting Value',
        value: totalReportingAmount,
        format: 'currency' as const,
        tone: 'text-blue-600',
      },
    ]
  }, [activePlanId, bucket?.stats, filteredMovementItems.length, totalReportingAmount, uniqueCustomerCount])

  if (!open || !bucket) {
    return null
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 py-6" onClick={onClose}>
      <div
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-border px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{focus?.title || 'Movement Drilldown'}</p>
            <h2 className="mt-1 text-2xl font-bold">{bucket.label}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{focus?.subtitle || `${bucket.rangeStart} to ${bucket.rangeEnd}`}</p>
          </div>
          <button onClick={onClose} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          <div className="space-y-6">
            <section className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Selected Bucket</p>
              <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {summaryStats.map((stat) => (
                  <SummaryStat key={stat.label} stat={stat} currency={currency} />
                ))}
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
            ) : movementGroups.length > 0 ? (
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
                {focus?.emptyStateMessage || 'No movement rows matched this bucket.'}
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
