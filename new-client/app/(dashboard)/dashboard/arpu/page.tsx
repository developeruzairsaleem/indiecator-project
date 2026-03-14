'use client'

import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useArpuAnalytics } from '@/lib/hooks/use-arpu'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { ArpuDualLineChart, ArpuCustomerCompositionChart } from '@/components/charts'
import { Badge } from '@/components/ui/badge'

function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(cents / 100)
}

export default function ArpuPage() {
  const {
    scope,
    selectedProjectId,
    selectedIntegrationId,
    selectedPlanId,
    dateRange,
    getContextLabel,
    getDateRangeLabel,
  } = useMetricsContext()

  const { data, isLoading } = useArpuAnalytics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    dateRange,
  })

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const hasData =
    !!data &&
    (data.history.length > 0 || data.summary.mrr > 0 || data.summary.activeCustomers > 0)

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">ARPU</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="mt-1 text-muted-foreground">
            ARPU is MRR divided by active customers (paying + trialing).
            <span className="ml-1">Showing {getDateRangeLabel({ lowercase: true })}.</span>
          </p>
        </div>
      </div>

      {hasData && data ? (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-lg border border-border bg-card p-6">
              <MetricHero
                title="ARPU"
                value={formatCurrency(data.summary.arpu)}
                subtitle="MRR / Active customers"
                change={data.comparison.arpuDeltaPct}
                changeLabel="vs previous period"
                info="Average Revenue Per User uses active customers (paying + trialing) as denominator."
              />
            </div>

            <div className="rounded-lg border border-border bg-card p-6">
              <MetricHero
                title="ARPPU"
                value={formatCurrency(data.summary.arppu)}
                subtitle="MRR / Paying customers"
                change={data.comparison.arppuDeltaPct}
                changeLabel="vs previous period"
                info="Average Revenue Per Paying User isolates revenue efficiency among paying customers only."
              />
            </div>

            <div className="rounded-lg border border-border bg-card p-6">
              <h3 className="mb-3 text-sm font-medium uppercase tracking-wider text-muted-foreground">
                Formula
              </h3>
              <div className="space-y-2 text-sm">
                <p className="font-medium">
                  ARPU = <span className="font-mono">MRR / Active Customers</span>
                </p>
                <p className="text-muted-foreground">
                  {formatCurrency(data.summary.mrr)} /{' '}
                  {data.summary.activeCustomers.toLocaleString()} ={' '}
                  <span className="font-semibold text-foreground">{formatCurrency(data.summary.arpu)}</span>
                </p>
                <p className="pt-2 font-medium">
                  ARPPU = <span className="font-mono">MRR / Paying Customers</span>
                </p>
                <p className="text-muted-foreground">
                  {formatCurrency(data.summary.mrr)} /{' '}
                  {data.summary.payingCustomers.toLocaleString()} ={' '}
                  <span className="font-semibold text-foreground">{formatCurrency(data.summary.arppu)}</span>
                </p>
                <div className="grid grid-cols-3 gap-2 pt-3 text-xs">
                  <div className="rounded-md bg-muted/50 p-2">
                    <p className="text-muted-foreground">Active</p>
                    <p className="font-semibold">{data.summary.activeCustomers.toLocaleString()}</p>
                  </div>
                  <div className="rounded-md bg-muted/50 p-2">
                    <p className="text-muted-foreground">Paying</p>
                    <p className="font-semibold">{data.summary.payingCustomers.toLocaleString()}</p>
                  </div>
                  <div className="rounded-md bg-muted/50 p-2">
                    <p className="text-muted-foreground">Trialing</p>
                    <p className="font-semibold">{data.summary.trialingCustomers.toLocaleString()}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-6">
            <h3 className="mb-2 font-bold">ARPU vs ARPPU Trend</h3>
            <p className="mb-4 text-sm text-muted-foreground">
              Compare blended revenue per active customer with revenue per paying customer.
            </p>
            <ArpuDualLineChart data={data.history} height={350} />
          </div>

          <div className="rounded-lg border border-border bg-card p-6">
            <h3 className="mb-2 font-bold">Customer Composition</h3>
            <p className="mb-4 text-sm text-muted-foreground">
              Active customer denominator is composed of paying and trialing customers.
            </p>
            <ArpuCustomerCompositionChart data={data.history} height={340} />
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
            <Info className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="mb-2 text-lg font-semibold">No ARPU Data Available</h3>
          <p className="max-w-md text-muted-foreground">
            {scope === 'portfolio'
              ? 'Connect a payment provider and sync data to start tracking ARPU.'
              : 'This context does not have enough customer and MRR data yet.'}
          </p>
        </div>
      )}
    </div>
  )
}
