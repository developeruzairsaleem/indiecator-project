'use client'

import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Info, Loader2 } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { useLtvAnalytics, type LtvBucket } from '@/lib/hooks/use-ltv'
import { LtvCohortTrendChart, LtvDistributionChart } from '@/components/charts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

function formatCurrency(cents: number, currency: string): string {
  return formatMinorCurrency(cents, currency)
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0.0%'
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`
}

function formatDate(value: string | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

const PAGE_LIMIT = 20

export default function LtvPage() {
  const reportingCurrency = useReportingCurrency()
  const {
    scope,
    selectedProjectId,
    selectedIntegrationId,
    selectedPlanId,
    dateRange,
    getContextLabel,
    getDateRangeLabel,
  } = useMetricsContext()

  const [bucket, setBucket] = useState<LtvBucket>('month')
  const [membership, setMembership] = useState<'current' | 'ever'>('current')
  const [pageState, setPageState] = useState({ key: '', page: 1 })
  const pageKey = JSON.stringify({
    scope,
    selectedProjectId,
    selectedIntegrationId,
    selectedPlanId,
    dateRange,
    bucket,
    membership,
  })
  const page = pageState.key === pageKey ? pageState.page : 1

  const { data, isLoading } = useLtvAnalytics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    dateRange,
    bucket,
    page,
    limit: PAGE_LIMIT,
    membership,
  })

  const totalPages = useMemo(() => {
    if (!data) return 1
    return Math.max(1, Math.ceil(data.topCustomers.total / data.topCustomers.limit))
  }, [data])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const hasData =
    !!data &&
    (data.summary.customersWithRevenue > 0 || data.topCustomers.total > 0 || data.summary.totalLtv !== 0)

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">Customer Lifetime Value</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="mt-1 text-muted-foreground">
            LTV is successful gross charges minus refunds. Showing {getDateRangeLabel({ lowercase: true })}.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-lg bg-muted/50 p-1">
          {([
            { value: 'day', label: 'Daily' },
            { value: 'week', label: 'Weekly' },
            { value: 'month', label: 'Monthly' },
          ] as const).map((option) => (
            <Button
              key={option.value}
              variant={bucket === option.value ? 'default' : 'ghost'}
              size="sm"
              className="h-7 text-xs"
              onClick={() => {
                setBucket(option.value)
                setPageState({ key: '', page: 1 })
              }}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      {scope === 'plan' && (
        <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-card p-1">
          {([
            { value: 'current', label: 'Current Members' },
            { value: 'ever', label: 'Ever Members' },
          ] as const).map((option) => (
            <Button
              key={option.value}
              variant={membership === option.value ? 'default' : 'ghost'}
              size="sm"
              className="h-8 text-xs"
              onClick={() => {
                setMembership(option.value)
                setPageState({ key: '', page: 1 })
              }}
            >
              {option.label}
            </Button>
          ))}
        </div>
      )}

      {hasData && data ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border bg-card p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Average LTV</p>
              <p className="mt-2 text-3xl font-bold">{formatCurrency(data.summary.averageLtv, reportingCurrency)}</p>
            </div>
            <div className="rounded-lg border border-border bg-card p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Median LTV</p>
              <p className="mt-2 text-3xl font-bold">{formatCurrency(data.summary.medianLtv, reportingCurrency)}</p>
            </div>
            <div className="rounded-lg border border-border bg-card p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">P90 LTV</p>
              <p className="mt-2 text-3xl font-bold">{formatCurrency(data.summary.p90Ltv, reportingCurrency)}</p>
            </div>
            <div className="rounded-lg border border-border bg-card p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Total LTV</p>
              <p className="mt-2 text-3xl font-bold">{formatCurrency(data.summary.totalLtv, reportingCurrency)}</p>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-6">
            <h3 className="mb-3 text-sm font-medium uppercase tracking-wider text-muted-foreground">
              Period Delta
            </h3>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs text-muted-foreground">Prev Avg LTV</p>
                <p className="text-lg font-semibold">{formatCurrency(data.comparison.previousPeriodAverageLtv, reportingCurrency)}</p>
                <p
                  className={cn(
                    'text-xs font-medium',
                    data.comparison.averageLtvDeltaPct >= 0 ? 'text-emerald-600' : 'text-red-600'
                  )}
                >
                  {formatPercent(data.comparison.averageLtvDeltaPct)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Prev Total LTV</p>
                <p className="text-lg font-semibold">{formatCurrency(data.comparison.previousPeriodTotalLtv, reportingCurrency)}</p>
                <p
                  className={cn(
                    'text-xs font-medium',
                    data.comparison.totalLtvDeltaPct >= 0 ? 'text-emerald-600' : 'text-red-600'
                  )}
                >
                  {formatPercent(data.comparison.totalLtvDeltaPct)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Customers w/ Revenue</p>
                <p className="text-lg font-semibold">{data.summary.customersWithRevenue.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Top 10 Share</p>
                <p className="text-lg font-semibold">{data.summary.top10SharePct.toFixed(1)}%</p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-6">
            <h3 className="mb-2 font-bold">First-Charge Cohort Trend</h3>
            <p className="mb-4 text-sm text-muted-foreground">
              Cohort LTV grouped by first successful charge bucket.
            </p>
            <LtvCohortTrendChart data={data.trend} height={340} />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-lg border border-border bg-card p-6 lg:col-span-2">
              <h3 className="mb-2 font-bold">LTV Distribution</h3>
              <p className="mb-4 text-sm text-muted-foreground">
                Distribution of customer LTV by band.
              </p>
              <LtvDistributionChart data={data.distribution} height={320} />
            </div>
            <div className="rounded-lg border border-border bg-card p-6">
              <h3 className="mb-4 text-sm font-medium uppercase tracking-wider text-muted-foreground">
                Distribution Bands
              </h3>
              <div className="space-y-3 text-sm">
                {data.distribution.map((band) => {
                  const share = data.summary.totalLtv
                    ? (band.totalLtv / data.summary.totalLtv) * 100
                    : 0

                  return (
                    <div key={band.band} className="rounded-md bg-muted/50 p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{band.band}</span>
                        <span className="text-xs text-muted-foreground">{band.customers.toLocaleString()} cust.</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                        <span>{formatCurrency(band.totalLtv, reportingCurrency)}</span>
                        <span>{share.toFixed(1)}%</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card">
            <div className="border-b border-border p-6">
              <h3 className="font-bold">Top Customers by LTV</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Sorted by scope LTV descending.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-muted/50">
                    <th className="px-6 py-3 text-left text-xs font-mono uppercase tracking-wider text-muted-foreground">Customer</th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">Scope LTV</th>
                    {scope === 'plan' && (
                      <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">Total LTV</th>
                    )}
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">MRR</th>
                    <th className="px-6 py-3 text-center text-xs font-mono uppercase tracking-wider text-muted-foreground">Status</th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">First Charge</th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">Last Charge</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.topCustomers.items.map((customer) => (
                    <tr key={customer.id} className="hover:bg-muted/30">
                      <td className="px-6 py-4">
                        <div className="space-y-0.5">
                          <p className="font-medium">{customer.name || customer.email || customer.platformId}</p>
                          <p className="text-xs text-muted-foreground">{customer.email || customer.platformId}</p>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right font-semibold">{formatCurrency(customer.ltv, reportingCurrency)}</td>
                      {scope === 'plan' && (
                        <td className="px-6 py-4 text-right text-muted-foreground">
                          {formatCurrency(customer.totalLtv || 0, reportingCurrency)}
                        </td>
                      )}
                      <td className="px-6 py-4 text-right">{formatCurrency(customer.mrr, reportingCurrency)}</td>
                      <td className="px-6 py-4 text-center">
                        <span
                          className={cn(
                            'inline-flex rounded-full px-2 py-1 text-xs font-medium',
                            customer.status === 'paying'
                              ? 'bg-green-500/15 text-green-700 dark:text-green-400'
                              : customer.status === 'trialing'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                                : customer.status === 'at_risk'
                                  ? 'bg-orange-500/15 text-orange-700 dark:text-orange-400'
                                  : 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300'
                          )}
                        >
                          {customer.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right text-muted-foreground">{formatDate(customer.firstChargeAt)}</td>
                      <td className="px-6 py-4 text-right text-muted-foreground">{formatDate(customer.lastChargeAt)}</td>
                    </tr>
                  ))}

                  {data.topCustomers.items.length === 0 && (
                    <tr>
                      <td colSpan={scope === 'plan' ? 7 : 6} className="px-6 py-10 text-center text-muted-foreground">
                        No customers found for this scope.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-border p-4">
              <p className="text-sm text-muted-foreground">
                Showing {(page - 1) * PAGE_LIMIT + 1}
                {' - '}
                {Math.min(page * PAGE_LIMIT, data.topCustomers.total)}
                {' of '}
                {data.topCustomers.total.toLocaleString()}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPageState({ key: pageKey, page: Math.max(1, page - 1) })}
                  disabled={page <= 1}
                >
                  <ChevronLeft className="mr-1 h-4 w-4" /> Prev
                </Button>
                <span className="text-sm text-muted-foreground">
                  Page {page} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPageState({ key: pageKey, page: Math.min(totalPages, page + 1) })}
                  disabled={page >= totalPages}
                >
                  Next <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
            <Info className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="mb-2 text-lg font-semibold">No LTV Data Available</h3>
          <p className="max-w-md text-muted-foreground">
            {scope === 'portfolio'
              ? 'Connect a payment provider and sync charges to unlock LTV analytics.'
              : 'This context does not have enough customer charge history yet.'}
          </p>
        </div>
      )}
    </div>
  )
}
