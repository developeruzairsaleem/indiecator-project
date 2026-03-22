'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Info, Search, Users, ChevronLeft, ChevronRight } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { useCustomers } from '@/lib/hooks/use-customers'
import type { CustomerStateFilter } from '@/lib/api'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { CustomerSummary } from '@/components/dashboard/customer-summary'
import { CustomerStateBadges } from '@/components/dashboard/customer-state-badges'
import { ActiveCustomersLineChart } from '@/components/charts/active-customers-line-chart'
import { CustomerMovementChart } from '@/components/charts/customer-movement-chart'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—'
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export default function CustomersPage() {
  const router = useRouter()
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

  const drilldownScope =
    scope === 'portfolio'
      ? { scope: 'portfolio' as const }
      : scope === 'project' && selectedProjectId
        ? { scope: 'project' as const, projectId: selectedProjectId }
        : scope === 'integration' && selectedIntegrationId
          ? { scope: 'integration' as const, integrationId: selectedIntegrationId }
          : scope === 'plan' && selectedPlanId
            ? { scope: 'plan' as const, planId: selectedPlanId }
            : undefined

  // Metrics for charts + hero
  const { data: metrics, isLoading: metricsLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    dateRange,
  })

  // Customer table state
  const [page, setPage] = useState(1)
  const [searchQuery, setSearchQuery] = useState('')
  const [stateFilter, setStateFilter] = useState<CustomerStateFilter>('all')
  const [sortBy, setSortBy] = useState<'mrr_desc' | 'ltv_desc' | 'recent_desc'>('mrr_desc')
  const [searchInput, setSearchInput] = useState('')

  const { customers, total, isLoading: customersLoading } = useCustomers({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    page,
    limit: 20,
    search: searchQuery || undefined,
    state: stateFilter,
    sort: sortBy,
  })

  const periodTotals = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) {
      return { newCustomers: 0, churnedCustomers: 0 }
    }

    return metrics.history.reduce(
      (acc, snapshot) => ({
        newCustomers: acc.newCustomers + (snapshot.newCustomers ?? 0),
        churnedCustomers: acc.churnedCustomers + (snapshot.churnedCustomers ?? 0),
      }),
      { newCustomers: 0, churnedCustomers: 0 }
    )
  }, [metrics])

  const handleSearch = () => {
    setSearchQuery(searchInput)
    setPage(1)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSearch()
    }
  }

  const handleStateChange = (nextState: CustomerStateFilter) => {
    setStateFilter(nextState)
    setPage(1)
  }

  const lifecycleOptions: Array<{ value: CustomerStateFilter; label: string }> = [
    { value: 'all', label: 'All' },
    { value: 'paying', label: 'Paying' },
    { value: 'trialing', label: 'Trialing' },
    { value: 'at_risk', label: 'At Risk' },
    { value: 'churned', label: 'Churned' },
  ]

  const totalPages = Math.ceil(total / 20)

  if (metricsLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const hasMetrics = metrics && metrics.summary

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">Customers</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            Customer analytics and lifecycle tracking
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Hero Section */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <MetricHero
                title="Active Customers"
                value={metrics.summary.activeCustomers.toLocaleString()}
                subtitle="as of today"
                info="Active customers include paying and trialing customers."
              />

              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border grid gap-4 grid-cols-2 md:grid-cols-5">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Paying</p>
                  <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {metrics.summary.payingCustomers.toLocaleString()}
                  </p>
                  <p className="text-xs text-muted-foreground">active + past_due</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Trialing</p>
                  <p className="text-xl font-bold text-amber-600 dark:text-amber-400">
                    {metrics.summary.trialingCustomers.toLocaleString()}
                  </p>
                  <p className="text-xs text-muted-foreground">non-paying trials</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">At Risk</p>
                  <p className="text-xl font-bold text-orange-600 dark:text-orange-400">
                    {metrics.summary.atRiskCustomers.toLocaleString()}
                  </p>
                  <p className="text-xs text-muted-foreground">subset of paying</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">New</p>
                  <p className="text-xl font-bold text-green-600 dark:text-green-400">+{periodTotals.newCustomers}</p>
                  <p className="text-xs text-muted-foreground">{getDateRangeLabel({ lowercase: true })}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Churned</p>
                  <p className="text-xl font-bold text-red-600 dark:text-red-400">-{periodTotals.churnedCustomers}</p>
                  <p className="text-xs text-muted-foreground">{getDateRangeLabel({ lowercase: true })}</p>
                </div>
              </div>
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                Customer Summary
              </h3>
              <CustomerSummary
                payingCustomers={metrics.summary.payingCustomers}
                trialingCustomers={metrics.summary.trialingCustomers}
                atRiskCustomers={metrics.summary.atRiskCustomers}
                newCustomers={periodTotals.newCustomers}
                churnedCustomers={periodTotals.churnedCustomers}
                arpu={metrics.summary.arpu}
                churnRate={metrics.summary.churnRate}
              />
            </div>
          </div>

          {/* Trend Charts - Side by Side */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">Active Customers Trend</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Total active customers over time
              </p>
              <ActiveCustomersLineChart data={metrics.history} height={350} drilldownScope={drilldownScope} />
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">Customer Movement</h3>
              <p className="text-sm text-muted-foreground mb-4">
                New customers gained vs customers lost to churn
              </p>
              <CustomerMovementChart data={metrics.history} height={350} drilldownScope={drilldownScope} />
            </div>
          </div>

          {/* Customer Table */}
          <div className="border border-border bg-card rounded-lg overflow-hidden">
            <div className="p-6 border-b border-border">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="font-bold">Customer List</h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      {stateFilter === 'all'
                        ? 'Showing all customers with subscriptions in this context.'
                        : `Filtered to ${lifecycleOptions.find((option) => option.value === stateFilter)?.label?.toLowerCase()} customers.`}
                    </p>
                  </div>

                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search customers..."
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      onKeyDown={handleKeyDown}
                      onBlur={handleSearch}
                      className="pl-9 w-64 h-9"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1 bg-muted/50 p-1 rounded-lg">
                    {lifecycleOptions.map((option) => (
                      <Button
                        key={option.value}
                        variant={stateFilter === option.value ? 'default' : 'ghost'}
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => handleStateChange(option.value)}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 bg-muted/50 p-1 rounded-lg">
                    {([
                      { value: 'mrr_desc', label: 'MRR' },
                      { value: 'ltv_desc', label: 'LTV' },
                      { value: 'recent_desc', label: 'Recent' },
                    ] as const).map((option) => (
                      <Button
                        key={option.value}
                        variant={sortBy === option.value ? 'default' : 'ghost'}
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => {
                          setSortBy(option.value)
                          setPage(1)
                        }}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>

                  <p className="text-xs text-muted-foreground">
                    Lifecycle reflects current customer state. At-risk customers are still paying customers.
                  </p>
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-muted/50">
                    <th className="px-6 py-3 text-left text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Customer
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Lifecycle
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      MRR
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      LTV
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Subscriptions
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Last Charge
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {customersLoading ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center">
                        <Loader2 className="h-6 w-6 animate-spin mx-auto text-primary" />
                      </td>
                    </tr>
                  ) : customers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                        <Users className="h-8 w-8 mx-auto mb-3 opacity-50" />
                        <p>{searchQuery ? 'No customers found matching your search.' : 'No customers available.'}</p>
                      </td>
                    </tr>
                  ) : (
                    customers.map((customer) => (
                      <tr
                        key={customer.id}
                        className="hover:bg-muted/30 cursor-pointer transition-colors"
                        onClick={() => router.push(`/dashboard/customers/${customer.id}`)}
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold">
                              {(customer.name || customer.email || '?').charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <p className="text-sm font-medium">
                                {customer.name || 'Unknown'}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {customer.email || customer.platformId}
                              </p>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                {customer.planName || 'No dominant plan'}
                                {customer.country ? ` · ${customer.country}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <CustomerStateBadges customer={customer} />
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="text-sm font-mono font-medium">
                            {formatMinorCurrency(customer.mrr, reportingCurrency)}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="text-sm font-mono text-muted-foreground">
                            {formatMinorCurrency(customer.ltv, reportingCurrency)}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="text-sm">
                            <p className="font-medium">{customer.subscriptionCount} total</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {customer.payingSubscriptionCount || 0} paying
                              {' · '}
                              {customer.trialingSubscriptionCount || 0} trialing
                              {' · '}
                              {customer.atRiskSubscriptionCount || 0} at risk
                            </p>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="text-sm text-muted-foreground">
                            {formatDate(customer.lastChargeAt || customer.firstChargeAt)}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {total > 0 && (
              <div className="px-6 py-4 border-t border-border flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  Showing {((page - 1) * 20) + 1}–{Math.min(page * 20, total)} of {total}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft className="h-4 w-4 mr-1" />
                    Prev
                  </Button>
                  <span className="text-sm text-muted-foreground px-2">
                    {page} / {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={page >= totalPages}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                    <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
            <Info className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="text-lg font-semibold mb-2">No Customer Data Available</h3>
          <p className="text-muted-foreground max-w-md">
            {scope === 'portfolio'
              ? "Connect a payment provider to start tracking customers."
              : "This context doesn't have any customer data yet."}
          </p>
        </div>
      )}
    </div>
  )
}
