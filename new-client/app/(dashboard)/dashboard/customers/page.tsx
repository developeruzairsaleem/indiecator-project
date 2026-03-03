'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Info, Search, Users, ChevronLeft, ChevronRight } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { useCustomers } from '@/lib/hooks/use-customers'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { CustomerSummary } from '@/components/dashboard/customer-summary'
import { ActiveCustomersLineChart } from '@/components/charts/active-customers-line-chart'
import { CustomerMovementChart } from '@/components/charts/customer-movement-chart'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount / 100)
}

function getPeriodLabel(period: string): string {
  switch (period) {
    case '7d': return 'last 7 days'
    case '30d': return 'last 30 days'
    case '90d': return 'last 90 days'
    case '1y': return 'last year'
    default: return 'selected period'
  }
}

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
  const { scope, selectedProjectId, selectedIntegrationId, selectedPlanId, period, getContextLabel } = useMetricsContext()

  // Metrics for charts + hero
  const { data: metrics, isLoading: metricsLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    period,
  })

  // Customer table state
  const [page, setPage] = useState(1)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'churned'>('all')
  const [payingOnly, setPayingOnly] = useState(false)
  const [trialingOnly, setTrialingOnly] = useState(false)
  const [atRiskOnly, setAtRiskOnly] = useState(false)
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
    status: statusFilter,
    paying: payingOnly ? true : undefined,
    trialing: trialingOnly ? true : undefined,
    atRisk: atRiskOnly ? true : undefined,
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

  const handleStatusChange = (status: 'all' | 'active' | 'churned') => {
    setStatusFilter(status)
    setPage(1)
  }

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
              <div className="mt-6 pt-6 border-t border-border grid grid-cols-4 gap-4">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Paying</p>
                  <p className="text-xl font-bold text-blue-600 dark:text-blue-400">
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
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">New</p>
                  <p className="text-xl font-bold text-green-600 dark:text-green-400">+{periodTotals.newCustomers}</p>
                  <p className="text-xs text-muted-foreground">{getPeriodLabel(period)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Churned</p>
                  <p className="text-xl font-bold text-red-600 dark:text-red-400">-{periodTotals.churnedCustomers}</p>
                  <p className="text-xs text-muted-foreground">{getPeriodLabel(period)}</p>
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
              <ActiveCustomersLineChart data={metrics.history} height={350} />
            </div>

            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="font-bold mb-2">Customer Movement</h3>
              <p className="text-sm text-muted-foreground mb-4">
                New customers gained vs customers lost to churn
              </p>
              <CustomerMovementChart data={metrics.history} height={350} />
            </div>
          </div>

          {/* Customer Table */}
          <div className="border border-border bg-card rounded-lg overflow-hidden">
            <div className="p-6 border-b border-border">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-bold">Customer List</h3>

                <div className="flex items-center gap-4">
                  {/* Search */}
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

                  {/* Status Filter */}
                  <div className="flex items-center gap-1 bg-muted/50 p-1 rounded-lg">
                    {(['all', 'active', 'churned'] as const).map((status) => (
                      <Button
                        key={status}
                        variant={statusFilter === status ? 'default' : 'ghost'}
                        size="sm"
                        className="h-7 text-xs capitalize"
                        onClick={() => handleStatusChange(status)}
                      >
                        {status}
                      </Button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 bg-muted/50 p-1 rounded-lg">
                    <Button
                      variant={payingOnly ? 'default' : 'ghost'}
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        setPayingOnly(!payingOnly)
                        setPage(1)
                      }}
                    >
                      Paying
                    </Button>
                    <Button
                      variant={trialingOnly ? 'default' : 'ghost'}
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        setTrialingOnly(!trialingOnly)
                        setPage(1)
                      }}
                    >
                      Trialing
                    </Button>
                    <Button
                      variant={atRiskOnly ? 'default' : 'ghost'}
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        setAtRiskOnly(!atRiskOnly)
                        setPage(1)
                      }}
                    >
                      At Risk
                    </Button>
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
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      MRR
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      LTV
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Plan
                    </th>
                    <th className="px-6 py-3 text-center text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Status
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      First Charge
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
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="text-sm font-mono font-medium">
                            {formatCurrency(customer.mrr)}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="text-sm font-mono text-muted-foreground">
                            {formatCurrency(customer.ltv)}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-sm">
                            {customer.planName || '—'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <Badge
                            variant={customer.status === 'active' ? 'default' : 'secondary'}
                            className={cn(
                              "text-xs",
                              customer.status === 'active' && "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20",
                              customer.status === 'churned' && "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20"
                            )}
                          >
                            {customer.status}
                          </Badge>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="text-sm text-muted-foreground">
                            {formatDate(customer.firstChargeAt)}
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
