'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, Loader2, X } from 'lucide-react'
import {
  getCashflowDrilldown,
  type CashflowDrilldownItem,
  type CashflowDrilldownResponse,
  type MetricsScopeParams,
} from '@/lib/api'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

export interface CashflowDrilldownBucket {
  label: string
  rangeStart: string
  rangeEnd: string
  grossRevenue: number
  fees: number
  refunds: number
  netCash: number
  yearlyGross?: number
  monthlyGross?: number
  onetimeGross?: number
}

interface CashflowDrilldownDialogProps {
  open: boolean
  onClose: () => void
  scope: MetricsScopeParams
  bucket: CashflowDrilldownBucket | null
}

const CASHFLOW_SECTIONS = {
  YEARLY_GROSS: {
    label: 'Yearly Subscriptions',
    tone: 'text-violet-600',
    accent: 'bg-violet-500/10 text-violet-700 border-violet-200/80',
    description: 'Actual successful yearly subscription charges inside this bucket.',
  },
  MONTHLY_GROSS: {
    label: 'Monthly Subscriptions',
    tone: 'text-blue-600',
    accent: 'bg-blue-500/10 text-blue-700 border-blue-200/80',
    description: 'Actual successful monthly subscription charges inside this bucket.',
  },
  ONETIME_GROSS: {
    label: 'One-time Charges',
    tone: 'text-teal-600',
    accent: 'bg-teal-500/10 text-teal-700 border-teal-200/80',
    description: 'Actual successful non-recurring charges inside this bucket.',
  },
  GROSS_REVENUE: {
    label: 'Gross Revenue',
    tone: 'text-emerald-600',
    accent: 'bg-emerald-500/10 text-emerald-700 border-emerald-200/80',
    description: 'Actual successful charges that landed on this plan in this bucket.',
  },
  FEES: {
    label: 'Fees',
    tone: 'text-red-600',
    accent: 'bg-red-500/10 text-red-700 border-red-200/80',
    description: 'Processor fees deducted from the successful charges in this bucket.',
  },
  REFUNDS: {
    label: 'Refunds',
    tone: 'text-amber-600',
    accent: 'bg-amber-500/10 text-amber-700 border-amber-200/80',
    description: 'Refunded cash that reduced net cash in this bucket.',
  },
} as const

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

function formatPlanName(item: CashflowDrilldownItem['plan']) {
  return item?.name || item?.nickname || item?.productName || 'No plan'
}

function ChargeSection({
  category,
  rows,
  reportingCurrency,
}: {
  category: keyof typeof CASHFLOW_SECTIONS
  rows: CashflowDrilldownItem[]
  reportingCurrency: string
}) {
  const config = CASHFLOW_SECTIONS[category]
  const total = useMemo(
    () => rows.reduce((sum, item) => sum + item.reportingAmount, 0),
    [rows]
  )

  if (!rows.length) {
    return null
  }

  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide', config.accent)}>
              {config.label}
            </span>
            <span className="text-xs text-muted-foreground">{rows.length} {rows.length === 1 ? 'row' : 'rows'}</span>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{config.description}</p>
        </div>
        <div className={cn('text-sm font-semibold', config.tone)}>{formatSignedAmount(total, reportingCurrency)}</div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="pb-2">Date</th>
              <th className="pb-2">Customer</th>
              <th className="pb-2">Plan</th>
              <th className="pb-2">Charge</th>
              <th className="pb-2 text-right">Native</th>
              <th className="pb-2 text-right">Reporting</th>
              <th className="pb-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((item) => {
              const customerHref = item.customer?.id ? `/dashboard/customers/${item.customer.id}` : null
              return (
                <tr key={item.id}>
                  <td className="whitespace-nowrap py-3 pr-3 align-top">{formatIsoDate(item.date)}</td>
                  <td className="py-3 pr-3 align-top">
                    <div className="font-medium text-foreground">{item.customer?.name || 'Unknown customer'}</div>
                    {item.customer?.email ? <div className="text-xs text-muted-foreground">{item.customer.email}</div> : null}
                  </td>
                  <td className="py-3 pr-3 align-top text-muted-foreground">
                    <div>{formatPlanName(item.plan)}</div>
                    {item.interval ? <div className="mt-1 text-xs uppercase tracking-wide">{item.interval}</div> : null}
                  </td>
                  <td className="py-3 pr-3 align-top text-muted-foreground">
                    <div className="font-medium text-foreground">
                      {item.charge.description || (item.charge.isRefund ? 'Refund' : 'Charge')}
                    </div>
                    <div className="mt-1 text-[11px]">{item.charge.platformId}</div>
                    {item.charge.subscriptionPlatformId ? (
                      <div className="mt-1 text-[11px]">{item.charge.subscriptionPlatformId}</div>
                    ) : null}
                    <div className="mt-2 text-[11px] leading-5">
                      Gross {formatAmount(item.grossReportingAmount, reportingCurrency)}
                      {' • '}
                      Fee {formatAmount(item.feeReportingAmount, reportingCurrency)}
                      {' • '}
                      Net {formatSignedAmount(item.netReportingAmount, reportingCurrency)}
                    </div>
                  </td>
                  <td className={cn('py-3 pr-3 text-right font-mono', item.reportingAmount >= 0 ? 'text-emerald-600' : 'text-red-600')}>
                    {formatSignedAmount(item.nativeAmount, item.currency)}
                  </td>
                  <td className={cn('py-3 pr-3 text-right font-mono', item.reportingAmount >= 0 ? 'text-emerald-600' : 'text-red-600')}>
                    {formatSignedAmount(item.reportingAmount, reportingCurrency)}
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

export function CashflowDrilldownDialog({
  open,
  onClose,
  scope,
  bucket,
}: CashflowDrilldownDialogProps) {
  const selectedReportingCurrency = useReportingCurrency()
  const [data, setData] = useState<CashflowDrilldownResponse | null>(null)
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

        const response = await getCashflowDrilldown(session.access_token, scope, {
          startDate: activeBucket.rangeStart,
          endDate: activeBucket.rangeEnd,
        })

        if (!cancelled) {
          setData(response)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load cashflow drilldown')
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
  const summary = data?.summary || {
    grossRevenue: bucket?.grossRevenue || 0,
    yearlyGross: bucket?.yearlyGross || 0,
    monthlyGross: bucket?.monthlyGross || 0,
    onetimeGross: bucket?.onetimeGross || 0,
    fees: bucket?.fees || 0,
    refunds: bucket?.refunds || 0,
    netCash: bucket?.netCash || 0,
  }
  const isPlanScope = scope.scope === 'plan'

  const sectionOrder = useMemo<Array<keyof typeof CASHFLOW_SECTIONS>>(
    () => (
      isPlanScope
        ? ['GROSS_REVENUE', 'FEES', 'REFUNDS']
        : ['YEARLY_GROSS', 'MONTHLY_GROSS', 'ONETIME_GROSS', 'FEES', 'REFUNDS']
    ),
    [isPlanScope]
  )

  const sectionRows = useMemo(() => {
    const map = new Map<keyof typeof CASHFLOW_SECTIONS, CashflowDrilldownItem[]>()
    for (const key of sectionOrder) {
      map.set(key, [])
    }

    for (const item of data?.items || []) {
      if (!map.has(item.category)) continue
      map.get(item.category)?.push(item)
    }

    return map
  }, [data?.items, sectionOrder])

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
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Cashflow Drilldown</p>
            <h2 className="mt-1 text-2xl font-bold">{bucket.label}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{bucket.rangeStart} to {bucket.rangeEnd}</p>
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
                Actual cash movements inside this bucket. Reporting amounts are converted on the exact charge date.
              </p>
              <div className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
                {isPlanScope ? (
                  <SummaryRow label="Gross Revenue" value={summary.grossRevenue} currency={currency} tone="text-emerald-600" />
                ) : (
                  <>
                    <SummaryRow label="Yearly Subs" value={summary.yearlyGross} currency={currency} tone="text-violet-600" />
                    <SummaryRow label="Monthly Subs" value={summary.monthlyGross} currency={currency} tone="text-blue-600" />
                    <SummaryRow label="One-time" value={summary.onetimeGross} currency={currency} tone="text-teal-600" />
                  </>
                )}
                <SummaryRow label="Fees" value={-summary.fees} currency={currency} tone="text-red-600" />
                <SummaryRow label="Refunds" value={-summary.refunds} currency={currency} tone="text-amber-600" />
              </div>
              <div className="mt-4 border-t border-border pt-3">
                <SummaryRow label="Net Cash" value={summary.netCash} currency={currency} tone="text-foreground" emphasize signed={summary.netCash !== 0} />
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
                {sectionOrder.map((section) => (
                  <ChargeSection
                    key={section}
                    category={section}
                    rows={sectionRows.get(section) || []}
                    reportingCurrency={currency}
                  />
                ))}

                {sectionOrder.every((section) => (sectionRows.get(section) || []).length === 0) ? (
                  <section className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
                    No actual charge rows matched this bucket.
                  </section>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
