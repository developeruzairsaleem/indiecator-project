'use client'

import { useState } from 'react'
import { usePortfolioMetrics } from '@/lib/hooks/use-metrics'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Loader2, Search, CreditCard, ChevronRight } from 'lucide-react'

export default function SubscriptionsPage() {
  const { data: metrics, isLoading, period, setPeriod } = usePortfolioMetrics()
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'trialing' | 'past_due' | 'canceled'>('all')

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
          <h1 className="text-2xl font-bold tracking-tight">Subscriptions</h1>
          <p className="text-muted-foreground">
            Subscription analytics and status tracking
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
              title="Active Subscriptions"
              value={metrics.summary.activeSubscriptions}
              change={4.8}
              changeLabel="vs last period"
              loading={isLoading}
            />
            <MetricsCard
              title="MRR per Subscription"
              value={`$${metrics.summary.activeSubscriptions > 0 ? Math.round(metrics.summary.mrr / metrics.summary.activeSubscriptions / 100) : 0}`}
              loading={isLoading}
            />
            <MetricsCard
              title="MRR Churn Rate"
              value={`${metrics.summary.mrrChurnRate.toFixed(1)}%`}
              change={-0.2}
              changeLabel="vs last period"
              loading={isLoading}
            />
            <MetricsCard
              title="Total MRR"
              value={`$${(metrics.summary.mrr / 100).toLocaleString()}`}
              loading={isLoading}
            />
          </div>

          {/* Subscription List */}
          <div className="border border-border bg-card overflow-hidden">
            <div className="p-6 border-b border-border">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-bold">Subscription List</h3>
                
                <div className="flex items-center gap-4">
                  {/* Search */}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search subscriptions..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-9 w-64 h-9"
                    />
                  </div>
                  
                  {/* Status Filter */}
                  <div className="flex items-center gap-1 bg-muted/50 p-1 rounded-lg overflow-x-auto">
                    {(['all', 'active', 'trialing', 'past_due', 'canceled'] as const).map((status) => (
                      <Button
                        key={status}
                        variant={statusFilter === status ? 'default' : 'ghost'}
                        size="sm"
                        className="h-7 text-xs capitalize whitespace-nowrap"
                        onClick={() => setStatusFilter(status)}
                      >
                        {status === 'past_due' ? 'Past Due' : status}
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
                    <th className="px-6 py-3 text-left text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Plan
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      MRR
                    </th>
                    <th className="px-6 py-3 text-center text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Status
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Started
                    </th>
                    <th className="px-6 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {/* Placeholder data */}
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                      <CreditCard className="h-8 w-8 mx-auto mb-3 opacity-50" />
                      <p>Subscription list will appear here once you have data</p>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <p>No subscription data available. Connect an integration to see metrics.</p>
        </div>
      )}
    </div>
  )
}
