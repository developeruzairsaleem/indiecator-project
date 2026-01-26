'use client'

import { usePortfolioMetrics } from '@/lib/hooks/use-metrics'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { Button } from '@/components/ui/button'
import { Loader2 } from 'lucide-react'

export default function RevenuePage() {
  const { data: metrics, isLoading, period, setPeriod } = usePortfolioMetrics()

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount / 100)
  }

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
          <h1 className="text-2xl font-bold tracking-tight">Revenue</h1>
          <p className="text-muted-foreground">
            Actual money movement and charges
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
              title="Gross Revenue"
              value={formatCurrency(metrics.summary.grossRevenue)}
              change={12.5}
              changeLabel="vs last period"
              loading={isLoading}
            />
            <MetricsCard
              title="Fees"
              value={formatCurrency(metrics.summary.fees)}
              loading={isLoading}
            />
            <MetricsCard
              title="Refunds"
              value={formatCurrency(metrics.summary.refunds)}
              loading={isLoading}
            />
            <MetricsCard
              title="Net Revenue"
              value={formatCurrency(metrics.summary.netRevenue)}
              change={11.2}
              changeLabel="vs last period"
              loading={isLoading}
            />
          </div>

          {/* Revenue breakdown */}
          <div className="border border-border bg-card p-6">
            <h3 className="font-bold mb-6">Revenue Breakdown</h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between p-4 bg-muted/30 rounded-lg">
                <div>
                  <p className="font-medium">Gross Revenue</p>
                  <p className="text-xs text-muted-foreground">Total charges collected</p>
                </div>
                <p className="text-xl font-bold font-mono">{formatCurrency(metrics.summary.grossRevenue)}</p>
              </div>
              
              <div className="flex items-center justify-between p-4 rounded-lg border-l-2 border-amber-500 ml-4">
                <div>
                  <p className="font-medium text-amber-500">- Processing Fees</p>
                  <p className="text-xs text-muted-foreground">Stripe fees (~2.9% + $0.30)</p>
                </div>
                <p className="text-lg font-bold font-mono text-amber-500">-{formatCurrency(metrics.summary.fees)}</p>
              </div>
              
              <div className="flex items-center justify-between p-4 rounded-lg border-l-2 border-destructive ml-4">
                <div>
                  <p className="font-medium text-destructive">- Refunds</p>
                  <p className="text-xs text-muted-foreground">Money returned to customers</p>
                </div>
                <p className="text-lg font-bold font-mono text-destructive">-{formatCurrency(metrics.summary.refunds)}</p>
              </div>
              
              <div className="flex items-center justify-between p-4 bg-primary/5 rounded-lg border border-primary/20">
                <div>
                  <p className="font-bold text-primary">Net Revenue</p>
                  <p className="text-xs text-muted-foreground">Take-home amount</p>
                </div>
                <p className="text-2xl font-bold font-mono text-primary">{formatCurrency(metrics.summary.netRevenue)}</p>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <p>No revenue data available. Connect an integration to see metrics.</p>
        </div>
      )}
    </div>
  )
}
