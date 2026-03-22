'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, Loader2, X } from 'lucide-react'
import {
  getCustomerPopulationDrilldown,
  type CustomerPopulationDrilldownResponse,
  type CustomerPopulationMetric,
  type MetricsScopeParams,
} from '@/lib/api'
import { createClient } from '@/lib/supabase/client'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { cn } from '@/lib/utils'

export interface CustomerPopulationBucket {
  label: string
  rangeStart: string
  rangeEnd: string
  primaryValue: number
  primaryLabel: string
  primaryFormat?: 'count' | 'currency' | 'percent'
}

interface CustomerPopulationDrilldownDialogProps {
  open: boolean
  onClose: () => void
  scope: MetricsScopeParams
  bucket: CustomerPopulationBucket | null
  metric: CustomerPopulationMetric
  title: string
  subtitle: string
}

function formatAmount(amount: number, currency: string) {
  return Math.abs(amount) >= 100000
    ? formatMinorCurrencyCompact(amount, currency)
    : formatMinorCurrency(amount, currency)
}

function formatValue(value: number, format: 'count' | 'currency' | 'percent', currency: string) {
  if (format === 'currency') {
    return formatAmount(value, currency)
  }
  if (format === 'percent') {
    return `${value.toFixed(2)}%`
  }
  return value.toLocaleString()
}

function formatIsoDate(value: string | null) {
  if (!value) return '—'
  return value.slice(0, 10)
}

function statusTone(status: string | null | undefined) {
  switch (status) {
    case 'active':
      return 'text-emerald-600'
    case 'needs_review':
      return 'text-amber-600'
    case 'churned':
      return 'text-red-600'
    default:
      return 'text-muted-foreground'
  }
}

export function CustomerPopulationDrilldownDialog({
  open,
  onClose,
  scope,
  bucket,
  metric,
  title,
  subtitle,
}: CustomerPopulationDrilldownDialogProps) {
  const selectedReportingCurrency = useReportingCurrency()
  const [data, setData] = useState<CustomerPopulationDrilldownResponse | null>(null)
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

        const response = await getCustomerPopulationDrilldown(session.access_token, scope, metric, {
          startDate: activeBucket.rangeStart,
          endDate: activeBucket.rangeEnd,
        })

        if (!cancelled) {
          setData(response)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load customer drilldown')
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
  }, [bucket, metric, open, scope, selectedReportingCurrency])

  useEffect(() => {
    if (!open) {
      setData(null)
      setError(null)
      setIsLoading(false)
    }
  }, [open])

  const currency = data?.meta.reportingCurrency || 'USD'
  const summary = data?.summary || {
    count: 0,
    reportingAmount: 0,
    subscriptionCount: 0,
    movementCount: 0,
    payingCustomers: 0,
    trialingCustomers: 0,
    atRiskCustomers: 0,
  }
  const rows = data?.customers || []

  const summaryStats = useMemo(() => {
    const stats = [
      {
        label: bucket?.primaryLabel || 'Customers',
        value: bucket?.primaryValue || 0,
        format: bucket?.primaryFormat || 'count',
      },
      {
        label: metric === 'active_customers' ? 'Reporting MRR' : metric === 'new_customers' ? 'MRR Added' : 'MRR Lost',
        value: summary.reportingAmount,
        format: 'currency' as const,
      },
      {
        label: metric === 'active_customers' ? 'Subscriptions' : 'Touched Subscriptions',
        value: summary.subscriptionCount,
        format: 'count' as const,
      },
    ]

    if (metric === 'active_customers') {
      stats.push(
        { label: 'Paying', value: summary.payingCustomers, format: 'count' as const },
        { label: 'Trialing', value: summary.trialingCustomers, format: 'count' as const },
        { label: 'At Risk', value: summary.atRiskCustomers, format: 'count' as const },
      )
    } else {
      stats.push({ label: 'Customer Rows', value: summary.count, format: 'count' as const })
      stats.push({ label: 'Movement Rows', value: summary.movementCount, format: 'count' as const })
    }

    return stats
  }, [
    bucket?.primaryFormat,
    bucket?.primaryLabel,
    bucket?.primaryValue,
    metric,
    summary.atRiskCustomers,
    summary.count,
    summary.movementCount,
    summary.payingCustomers,
    summary.reportingAmount,
    summary.subscriptionCount,
    summary.trialingCustomers,
  ])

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
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{title}</p>
            <h2 className="mt-1 text-2xl font-bold">{bucket.label}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          </div>
          <button onClick={onClose} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          <div className="space-y-6">
            <section className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Selected Bucket</p>
              <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {summaryStats.map((stat) => (
                  <div key={stat.label} className="rounded-lg border border-border bg-card/70 p-3">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{stat.label}</div>
                    <div className="mt-2 text-xl font-semibold">
                      {formatValue(stat.value, stat.format, currency)}
                    </div>
                  </div>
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
            ) : rows.length === 0 ? (
              <section className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
                No customers matched this bucket.
              </section>
            ) : (
              <section className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Customers</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {metric === 'active_customers'
                        ? 'Customers that were active at the end of this bucket.'
                        : metric === 'new_customers'
                          ? 'Customers whose first committed subscription movement landed in this bucket.'
                          : 'Customers that churned in this bucket.'}
                    </p>
                  </div>
                  <div className="text-sm text-muted-foreground">{rows.length} rows</div>
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="pb-2">Customer</th>
                        {metric !== 'active_customers' ? <th className="pb-2">Event Date</th> : null}
                        <th className="pb-2">Plan</th>
                        {metric === 'active_customers' ? <th className="pb-2">Status</th> : null}
                        <th className="pb-2 text-right">{metric === 'active_customers' ? 'Reporting MRR' : 'Reporting Value'}</th>
                        <th className="pb-2 text-right">Subscriptions</th>
                        {metric !== 'active_customers' ? <th className="pb-2 text-right">Movements</th> : null}
                        <th className="pb-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((row) => (
                        <tr key={row.id}>
                          <td className="py-3 pr-3 align-top">
                            <div className="font-medium text-foreground">{row.name || 'Unknown customer'}</div>
                            {row.email ? <div className="text-xs text-muted-foreground">{row.email}</div> : null}
                            {row.platformId ? <div className="mt-1 text-[11px] text-muted-foreground">{row.platformId}</div> : null}
                          </td>
                          {metric !== 'active_customers' ? <td className="py-3 pr-3 align-top whitespace-nowrap">{formatIsoDate(row.eventDate)}</td> : null}
                          <td className="py-3 pr-3 align-top text-muted-foreground">
                            <div>{row.planName || row.planNames[0] || 'Unknown plan'}</div>
                            {row.planNames.length > 1 ? (
                              <div className="mt-1 text-xs">{row.planNames.slice(1).join(' • ')}</div>
                            ) : null}
                            {row.churnReasons.length > 0 ? (
                              <div className="mt-1 text-xs">{row.churnReasons.join(' • ')}</div>
                            ) : null}
                          </td>
                          {metric === 'active_customers' ? (
                            <td className={cn('py-3 pr-3 align-top font-medium', statusTone(row.status))}>
                              {row.status || 'unknown'}
                            </td>
                          ) : null}
                          <td className="py-3 pr-3 text-right font-mono text-foreground">
                            {formatAmount(row.reportingAmount, currency)}
                          </td>
                          <td className="py-3 pr-3 text-right font-mono text-muted-foreground">{row.subscriptionCount}</td>
                          {metric !== 'active_customers' ? <td className="py-3 pr-3 text-right font-mono text-muted-foreground">{row.movementCount}</td> : null}
                          <td className="py-3 text-right align-top">
                            {row.detailPath ? (
                              <Link
                                href={row.detailPath}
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
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
