'use client'

import { useState } from 'react'
import { usePortfolioMetrics } from '@/lib/hooks/use-metrics'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Loader2, Search, Users, UserPlus, UserMinus, ChevronRight } from 'lucide-react'

export default function CustomersPage() {
  const { data: metrics, isLoading, period, setPeriod } = usePortfolioMetrics()
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'churned'>('all')

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const hasMetrics = metrics && metrics.summary

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Customers</h1>
          <p className="text-muted-foreground">
            Customer analytics and lifecycle tracking
          </p>
        </div>
        
        <div className="flex items-center gap-2 bg-muted/50 p-1 rounded-lg">
          {['7d', '30d', '90d'].map((p) => (
            <Button
              key={p}
              variant={period === p ? 'default' : 'ghost'}
              size="sm"
              className="h-7 text-xs"
              onClick={() => setPeriod(p)}
            >
              {p === '7d' ? '7 Days' : p === '30d' ? '30 Days' : '90 Days'}
            </Button>
          ))}
        </div>
      </div>

      {hasMetrics ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <MetricsCard
              title="Active Customers"
              value={metrics.summary.activeCustomers}
              change={5.2}
              changeLabel="vs last period"
              loading={isLoading}
            />
            <MetricsCard
              title="ARPU"
              value={`$${(metrics.summary.arpu / 100).toFixed(0)}`}
              change={3.1}
              changeLabel="vs last period"
              loading={isLoading}
            />
            <MetricsCard
              title="Churn Rate"
              value={`${metrics.summary.churnRate.toFixed(1)}%`}
              change={-0.3}
              changeLabel="vs last period"
              loading={isLoading}
            />
            <MetricsCard
              title="Active Subscriptions"
              value={metrics.summary.activeSubscriptions}
              change={4.8}
              changeLabel="vs last period"
              loading={isLoading}
            />
          </div>

          {/* Customer List */}
          <div className="border border-border bg-card overflow-hidden">
            <div className="p-6 border-b border-border">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-bold">Customer List</h3>
                
                <div className="flex items-center gap-4">
                  {/* Search */}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search customers..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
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
                        onClick={() => setStatusFilter(status)}
                      >
                        {status}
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
                    <th className="px-6 py-3 text-center text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Status
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      First Charge
                    </th>
                    <th className="px-6 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {/* Placeholder data */}
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                      <Users className="h-8 w-8 mx-auto mb-3 opacity-50" />
                      <p>Customer list will appear here once you have data</p>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <p>No customer data available. Connect an integration to see metrics.</p>
        </div>
      )}
    </div>
  )
}
