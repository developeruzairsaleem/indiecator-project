'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, Loader2, X } from 'lucide-react'
import {
  getMetricsDrilldown,
  type MetricsDrilldownMovementItem,
  type MetricsDrilldownResponse,
  type MetricsScopeParams,
} from '@/lib/api'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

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

const MOVEMENT_GROUPS = [
  { key: 'NEW', label: 'New', tone: 'text-emerald-600', accent: 'bg-emerald-500/10 text-emerald-700 border-emerald-200/80' },
  { key: 'EXPANSION', label: 'Expansion', tone: 'text-blue-600', accent: 'bg-blue-500/10 text-blue-700 border-blue-200/80' },
  { key: 'REACTIVATION', label: 'Reactivation', tone: 'text-violet-600', accent: 'bg-violet-500/10 text-violet-700 border-violet-200/80' },
  { key: 'BILLING_RESUMED', label: 'Billing Resumed', tone: 'text-sky-600', accent: 'bg-sky-500/10 text-sky-700 border-sky-200/80' },
  { key: 'CONTRACTION', label: 'Contraction', tone: 'text-amber-600', accent: 'bg-amber-500/10 text-amber-700 border-amber-200/80' },
  { key: 'CHURN', label: 'Churn', tone: 'text-red-600', accent: 'bg-red-500/10 text-red-700 border-red-200/80' },
  { key: 'BILLING_SUSPENDED', label: 'Billing Suspended', tone: 'text-sky-700', accent: 'bg-sky-700/10 text-sky-800 border-sky-300/80' },
] as const

const PLAN_MOVEMENT_GROUPS = [
  { key: 'NEW', label: 'New', tone: 'text-emerald-600', accent: 'bg-emerald-500/10 text-emerald-700 border-emerald-200/80' },
  { key: 'REACTIVATION', label: 'Reactivation', tone: 'text-violet-600', accent: 'bg-violet-500/10 text-violet-700 border-violet-200/80' },
  { key: 'UPGRADES_IN', label: 'Upgrades In', tone: 'text-emerald-700', accent: 'bg-emerald-600/10 text-emerald-700 border-emerald-300/80' },
  { key: 'DOWNGRADES_IN', label: 'Downgrades In', tone: 'text-blue-600', accent: 'bg-blue-500/10 text-blue-700 border-blue-200/80' },
  { key: 'BILLING_RESUMED', label: 'Billing Resumed', tone: 'text-sky-600', accent: 'bg-sky-500/10 text-sky-700 border-sky-200/80' },
  { key: 'UPGRADES_OUT', label: 'Upgrades Out', tone: 'text-orange-600', accent: 'bg-orange-500/10 text-orange-700 border-orange-200/80' },
  { key: 'DOWNGRADES_OUT', label: 'Downgrades Out', tone: 'text-red-600', accent: 'bg-red-500/10 text-red-700 border-red-200/80' },
  { key: 'CHURN', label: 'Churn', tone: 'text-red-600', accent: 'bg-red-500/10 text-red-700 border-red-200/80' },
  { key: 'BILLING_SUSPENDED', label: 'Billing Suspended', tone: 'text-sky-700', accent: 'bg-sky-700/10 text-sky-800 border-sky-300/80' },
] as const

function formatAmount(amount: number, currency: string) {
  return Math.abs(amount) >= 100000
    ? formatMinorCurrencyCompact(amount, currency)
    : formatMinorCurrency(amount, currency)
}

function formatSignedAmount(amount: number, currency: string) {
  return `${amount > 0 ? '+' : amount < 0 ? '-' : ''}${formatAmount(Math.abs(amount), currency)}`
}

function formatIsoDate(value: string) {
  return value.slice(0, 10)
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

function formatPlanName(plan: MetricsDrilldownMovementItem['fromPlan'] | MetricsDrilldownMovementItem['toPlan']) {
  return plan?.name || plan?.nickname || plan?.productName || 'Unknown plan'
}

function formatPlanChange(item: MetricsDrilldownMovementItem) {
  if (item.fromPlan && item.toPlan) {
    if (item.fromPlan.id === item.toPlan.id) {
      return formatPlanName(item.toPlan)
    }
    return `${formatPlanName(item.fromPlan)} -> ${formatPlanName(item.toPlan)}`
  }

  if (item.toPlan) {
    return `None -> ${formatPlanName(item.toPlan)}`
  }

  if (item.fromPlan) {
    return `${formatPlanName(item.fromPlan)} -> None`
  }

  return 'Unknown plan'
}

function getPlanPerspectiveRow(item: MetricsDrilldownMovementItem, groupKey: string | null) {
  const isInbound =
    groupKey === 'NEW' ||
    groupKey === 'REACTIVATION' ||
    groupKey === 'BILLING_RESUMED' ||
    groupKey === 'UPGRADES_IN' ||
    groupKey === 'DOWNGRADES_IN'

  const isOutbound =
    groupKey === 'CHURN' ||
    groupKey === 'BILLING_SUSPENDED' ||
    groupKey === 'UPGRADES_OUT' ||
    groupKey === 'DOWNGRADES_OUT'

  if (!isInbound && !isOutbound) {
    return null
  }

  if (isInbound) {
    const nativeAmount = item.newMrr
    const reportingAmount = item.newReportingMrr
    return {
      nativeAmount,
      reportingAmount,
      previousPlanMrr: 0,
      newPlanMrr: item.newMrr,
      signedNativeAmount: nativeAmount,
      signedReportingAmount: reportingAmount,
    }
  }

  const nativeAmount = item.previousMrr
  const reportingAmount = item.previousReportingMrr
  return {
    nativeAmount,
    reportingAmount,
    previousPlanMrr: item.previousMrr,
    newPlanMrr: 0,
    signedNativeAmount: -nativeAmount,
    signedReportingAmount: -reportingAmount,
  }
}

function getDisplayRowData(
  item: MetricsDrilldownMovementItem,
  reportingCurrency: string,
  planId: string | null,
  groupKey: string | null
) {
  if (planId && groupKey) {
    const planRow = getPlanPerspectiveRow(item, groupKey)
    if (planRow) {
      return {
        nativeSignedAmount: planRow.signedNativeAmount,
        reportingSignedAmount: planRow.signedReportingAmount,
        previousDisplayMrr: planRow.previousPlanMrr,
        newDisplayMrr: planRow.newPlanMrr,
        reportingCurrency,
      }
    }
  }

  return {
    nativeSignedAmount: item.nativeAmount,
    reportingSignedAmount: item.reportingAmount,
    previousDisplayMrr: item.previousMrr,
    newDisplayMrr: item.newMrr,
    reportingCurrency,
  }
}

function buildMovementGroups(items: MetricsDrilldownMovementItem[], planId: string | null) {
  if (!planId) {
    return MOVEMENT_GROUPS.map((group) => ({
      ...group,
      rows: items.filter((item) => item.type === group.key),
    })).filter((group) => group.rows.length > 0)
  }

  return PLAN_MOVEMENT_GROUPS.map((group) => {
    let rows: MetricsDrilldownMovementItem[] = []

    switch (group.key) {
      case 'NEW':
      case 'REACTIVATION':
      case 'BILLING_RESUMED':
      case 'CHURN':
      case 'BILLING_SUSPENDED':
        rows = items.filter((item) => item.type === group.key)
        break
      case 'UPGRADES_IN':
        rows = items.filter((item) => item.type === 'EXPANSION' && item.toPlan?.id === planId)
        break
      case 'UPGRADES_OUT':
        rows = items.filter((item) => item.type === 'EXPANSION' && item.fromPlan?.id === planId)
        break
      case 'DOWNGRADES_IN':
        rows = items.filter((item) => item.type === 'CONTRACTION' && item.toPlan?.id === planId)
        break
      case 'DOWNGRADES_OUT':
        rows = items.filter((item) => item.type === 'CONTRACTION' && item.fromPlan?.id === planId)
        break
      default:
        rows = []
    }

    return {
      ...group,
      rows,
    }
  }).filter((group) => group.rows.length > 0)
}

function FxSummaryCard({
  total,
  byCurrency,
  currency,
}: {
  total: number
  byCurrency: MetricsDrilldownResponse['fx']['byCurrency']
  currency: string
}) {
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">FX Revaluation</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Sum of daily revaluations of carried foreign-currency MRR inside this selected bucket.
          </p>
        </div>
        <div className={cn('text-sm font-semibold', total >= 0 ? 'text-fuchsia-600' : 'text-red-600')}>
          {formatSignedAmount(total, currency)}
        </div>
      </div>

      {byCurrency.length > 0 ? (
        <div className="mt-4 space-y-2">
          {byCurrency.map((row) => (
            <div key={row.currency} className="flex items-center justify-between gap-4 rounded-md bg-muted/40 px-3 py-2 text-sm">
              <span className="font-medium text-foreground">{row.currency}</span>
              <span className={cn('font-mono', row.reportingAmount >= 0 ? 'text-fuchsia-600' : 'text-red-600')}>
                {formatSignedAmount(row.reportingAmount, currency)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">No FX revaluation happened in this bucket.</p>
      )}
    </section>
  )
}

function MovementSection({
  label,
  rows,
  reportingCurrency,
  tone,
  accent,
  planId = null,
  groupKey = null,
}: {
  label: string
  rows: MetricsDrilldownMovementItem[]
  reportingCurrency: string
  tone: string
  accent: string
  planId?: string | null
  groupKey?: string | null
}) {
  const total = useMemo(
    () =>
      rows.reduce((sum, item) => {
        const row = getDisplayRowData(item, reportingCurrency, planId, groupKey)
        return sum + row.reportingSignedAmount
      }, 0),
    [groupKey, planId, reportingCurrency, rows]
  )

  if (!rows.length) {
    return null
  }

  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide', accent)}>
              {label}
            </span>
            <span className="text-xs text-muted-foreground">{rows.length} {rows.length === 1 ? 'movement' : 'movements'}</span>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">Actual customer and plan changes that landed in this bucket.</p>
        </div>
        <div className={cn('text-sm font-semibold', tone)}>{formatSignedAmount(total, reportingCurrency)}</div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="pb-2">Date</th>
              <th className="pb-2">Customer</th>
              <th className="pb-2">Plan Change</th>
              <th className="pb-2 text-right">Native</th>
              <th className="pb-2 text-right">MRR Path</th>
              <th className="pb-2 text-right">{reportingCurrency}</th>
              <th className="pb-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((item) => {
              const customerHref = item.customer?.id ? `/dashboard/customers/${item.customer.id}` : null
              const rowData = getDisplayRowData(item, reportingCurrency, planId, groupKey)

              return (
                <tr key={item.id}>
                  <td className="py-3 pr-3 align-top whitespace-nowrap">{formatIsoDate(item.date)}</td>
                  <td className="py-3 pr-3 align-top">
                    <div className="font-medium text-foreground">{item.customer?.name || 'Unknown customer'}</div>
                    {item.customer?.email ? <div className="text-xs text-muted-foreground">{item.customer.email}</div> : null}
                    {item.subscription?.platformId ? (
                      <div className="mt-1 text-[11px] text-muted-foreground">{item.subscription.platformId}</div>
                    ) : null}
                  </td>
                  <td className="py-3 pr-3 align-top text-muted-foreground">
                    <div>{formatPlanChange(item)}</div>
                    {item.reason ? <div className="mt-1 text-xs">{item.reason}</div> : null}
                    {item.churnReason ? <div className="mt-1 text-xs">Reason: {item.churnReason}</div> : null}
                  </td>
                  <td className={cn('py-3 pr-3 text-right font-mono', rowData.reportingSignedAmount >= 0 ? 'text-emerald-600' : 'text-red-600')}>
                    {formatSignedAmount(rowData.nativeSignedAmount, item.currency)}
                  </td>
                  <td className="py-3 pr-3 text-right font-mono text-muted-foreground">
                    {formatAmount(rowData.previousDisplayMrr, item.currency)}
                    {' -> '}
                    {formatAmount(rowData.newDisplayMrr, item.currency)}
                  </td>
                  <td className={cn('py-3 pr-3 text-right font-mono', rowData.reportingSignedAmount >= 0 ? 'text-emerald-600' : 'text-red-600')}>
                    {formatSignedAmount(rowData.reportingSignedAmount, reportingCurrency)}
                  </td>
                  <td className="py-3 text-right align-top">
                    {customerHref ? (
                      <Link
                        href={customerHref}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted"
                      >
                        View customer
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground">
                        Customer unavailable
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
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

  const scaledFxByCurrency = useMemo(
    () =>
      (data?.fx.byCurrency || []).map((row) => ({
        ...row,
        reportingAmount: row.reportingAmount * multiplier,
      })),
    [data?.fx.byCurrency, multiplier]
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

            <FxSummaryCard total={scaledFxTotal} byCurrency={scaledFxByCurrency} currency={currency} />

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
