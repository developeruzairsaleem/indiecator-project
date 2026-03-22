'use client'

import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { useMemo } from 'react'
import type { MetricsDrilldownMovementItem } from '@/lib/api'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { cn } from '@/lib/utils'

export const MOVEMENT_GROUPS = [
  { key: 'NEW', label: 'New', tone: 'text-emerald-600', accent: 'bg-emerald-500/10 text-emerald-700 border-emerald-200/80' },
  { key: 'EXPANSION', label: 'Expansion', tone: 'text-blue-600', accent: 'bg-blue-500/10 text-blue-700 border-blue-200/80' },
  { key: 'REACTIVATION', label: 'Reactivation', tone: 'text-violet-600', accent: 'bg-violet-500/10 text-violet-700 border-violet-200/80' },
  { key: 'BILLING_RESUMED', label: 'Billing Resumed', tone: 'text-sky-600', accent: 'bg-sky-500/10 text-sky-700 border-sky-200/80' },
  { key: 'CONTRACTION', label: 'Contraction', tone: 'text-amber-600', accent: 'bg-amber-500/10 text-amber-700 border-amber-200/80' },
  { key: 'CHURN', label: 'Churn', tone: 'text-red-600', accent: 'bg-red-500/10 text-red-700 border-red-200/80' },
  { key: 'BILLING_SUSPENDED', label: 'Billing Suspended', tone: 'text-sky-700', accent: 'bg-sky-700/10 text-sky-800 border-sky-300/80' },
] as const

export const PLAN_MOVEMENT_GROUPS = [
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

export function formatAmount(amount: number, currency: string) {
  return Math.abs(amount) >= 100000
    ? formatMinorCurrencyCompact(amount, currency)
    : formatMinorCurrency(amount, currency)
}

export function formatSignedAmount(amount: number, currency: string) {
  return `${amount > 0 ? '+' : amount < 0 ? '-' : ''}${formatAmount(Math.abs(amount), currency)}`
}

export function formatIsoDate(value: string) {
  return value.slice(0, 10)
}

export function formatPlanName(plan: MetricsDrilldownMovementItem['fromPlan'] | MetricsDrilldownMovementItem['toPlan']) {
  return plan?.name || plan?.nickname || plan?.productName || 'Unknown plan'
}

export function formatPlanChange(item: MetricsDrilldownMovementItem) {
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

export function getDisplayRowData(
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

export function buildMovementGroups(items: MetricsDrilldownMovementItem[], planId: string | null) {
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

export function MovementSection({
  label,
  rows,
  reportingCurrency,
  tone,
  accent,
  planId = null,
  groupKey = null,
  description = 'Actual customer and plan changes that landed in this bucket.',
}: {
  label: string
  rows: MetricsDrilldownMovementItem[]
  reportingCurrency: string
  tone: string
  accent: string
  planId?: string | null
  groupKey?: string | null
  description?: string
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
          <p className="mt-2 text-sm text-muted-foreground">{description}</p>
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
