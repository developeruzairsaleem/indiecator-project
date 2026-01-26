'use client'

import { usePortfolioMetrics } from '@/lib/hooks/use-metrics'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { 
  Loader2,
  TrendingUp
} from 'lucide-react'

export default function MrrPage() {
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
          <h1 className="text-2xl font-bold tracking-tight">Monthly Recurring Revenue</h1>
          <p className="text-muted-foreground">
            Detailed breakdown of your MRR metrics
          </p>
        </div>
        
        <div className="flex items-center gap-4">
          {/* Gross/Net Toggle */}
          <div className="flex items-center gap-2 bg-muted/50 p-1 rounded-lg">
            <Button variant="default" size="sm" className="h-7 text-xs">
              Gross
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs">
              Net
            </Button>
          </div>
          
          {/* Period Selector */}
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
      </div>

      {hasMetrics ? (
        <>
          {/* Current MRR */}
          <div className="border border-border bg-card p-8">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                  Current MRR
                </p>
                <p className="text-5xl font-bold tracking-tight">
                  {formatCurrency(metrics.summary.mrr)}
                </p>
                <div className="flex items-center gap-2 mt-3">
                  <Badge variant="secondary" className="text-emerald-500 bg-emerald-500/10">
                    <TrendingUp className="h-3 w-3 mr-1" />
                    +8.3%
                  </Badge>
                  <span className="text-sm text-muted-foreground">vs last month</span>
                </div>
              </div>
              <div className="text-right">
                <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                  Take-Home MRR
                </p>
                <p className="text-2xl font-bold text-muted-foreground">
                  {formatCurrency(Math.round(metrics.summary.mrr * 0.97))}
                </p>
                <p className="text-xs text-muted-foreground mt-1">After ~3% fees</p>
              </div>
            </div>
          </div>

          {/* MRR Movement Waterfall */}
          <div className="border border-border bg-card p-6">
            <h3 className="font-bold mb-6">MRR Movement (This Month)</h3>
            
            <div className="flex items-end justify-center gap-4 h-48 mb-6">
              {/* New */}
              <div className="flex flex-col items-center">
                <div 
                  className="w-16 bg-emerald-500 rounded-t"
                  style={{ height: `${Math.min(100, (metrics.movement.newMrr / 5000) * 100)}%` }}
                />
                <p className="text-xs font-mono mt-2 text-emerald-500">
                  +{formatCurrency(metrics.movement.newMrr)}
                </p>
                <p className="text-xs text-muted-foreground">New</p>
              </div>

              {/* Plus Sign */}
              <div className="text-muted-foreground font-bold pb-8">+</div>

              {/* Expansion */}
              <div className="flex flex-col items-center">
                <div 
                  className="w-16 bg-blue-500 rounded-t"
                  style={{ height: `${Math.min(100, (metrics.movement.expansionMrr / 5000) * 100)}%` }}
                />
                <p className="text-xs font-mono mt-2 text-blue-500">
                  +{formatCurrency(metrics.movement.expansionMrr)}
                </p>
                <p className="text-xs text-muted-foreground">Expansion</p>
              </div>

              {/* Minus Sign */}
              <div className="text-muted-foreground font-bold pb-8">-</div>

              {/* Contraction */}
              <div className="flex flex-col items-center">
                <div 
                  className="w-16 bg-amber-500 rounded-t"
                  style={{ height: `${Math.min(100, (metrics.movement.contractionMrr / 5000) * 100)}%` }}
                />
                <p className="text-xs font-mono mt-2 text-amber-500">
                  -{formatCurrency(metrics.movement.contractionMrr)}
                </p>
                <p className="text-xs text-muted-foreground">Contraction</p>
              </div>

              {/* Minus Sign */}
              <div className="text-muted-foreground font-bold pb-8">-</div>

              {/* Churn */}
              <div className="flex flex-col items-center">
                <div 
                  className="w-16 bg-destructive rounded-t"
                  style={{ height: `${Math.min(100, (metrics.movement.churnedMrr / 5000) * 100)}%` }}
                />
                <p className="text-xs font-mono mt-2 text-destructive">
                  -{formatCurrency(metrics.movement.churnedMrr)}
                </p>
                <p className="text-xs text-muted-foreground">Churn</p>
              </div>

              {/* Equals Sign */}
              <div className="text-muted-foreground font-bold pb-8">=</div>

              {/* Net */}
              <div className="flex flex-col items-center">
                <div 
                  className={`w-16 rounded-t ${metrics.movement.netMrr >= 0 ? 'bg-primary' : 'bg-destructive'}`}
                  style={{ height: `${Math.min(100, (Math.abs(metrics.movement.netMrr) / 5000) * 100)}%` }}
                />
                <p className={`text-xs font-mono mt-2 ${metrics.movement.netMrr >= 0 ? 'text-primary' : 'text-destructive'}`}>
                  {metrics.movement.netMrr >= 0 ? '+' : ''}{formatCurrency(metrics.movement.netMrr)}
                </p>
                <p className="text-xs text-muted-foreground">Net</p>
              </div>
            </div>
          </div>

          {/* MRR History Table */}
          <div className="border border-border bg-card overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="font-bold">MRR History</h3>
            </div>
            
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-muted/50">
                    <th className="px-6 py-3 text-left text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Date
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      MRR
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      New
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Churn
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      Net
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {metrics.history && metrics.history.length > 0 ? (
                    metrics.history.slice(0, 10).map((day, i) => {
                      const netChange = day.newMrr + day.expansionMrr + day.reactivationMrr - day.contractionMrr - day.churnedMrr
                      return (
                        <tr key={i} className="hover:bg-muted/30">
                          <td className="px-6 py-4 text-sm font-mono">
                            {new Date(day.date).toLocaleDateString('en-US', { 
                              month: 'short', 
                              day: 'numeric' 
                            })}
                          </td>
                          <td className="px-6 py-4 text-sm font-mono text-right">
                            {formatCurrency(day.mrr)}
                          </td>
                          <td className="px-6 py-4 text-sm font-mono text-right text-emerald-500">
                            +{formatCurrency(day.newMrr)}
                          </td>
                          <td className="px-6 py-4 text-sm font-mono text-right text-destructive">
                            -{formatCurrency(day.churnedMrr)}
                          </td>
                          <td className={`px-6 py-4 text-sm font-mono text-right font-bold ${netChange >= 0 ? 'text-emerald-500' : 'text-destructive'}`}>
                            {netChange >= 0 ? '+' : ''}{formatCurrency(netChange)}
                          </td>
                        </tr>
                      )
                    })
                  ) : (
                    <tr>
                      <td colSpan={5} className="px-6 py-8 text-center text-muted-foreground">
                        No history data available
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <p>No MRR data available. Connect an integration to see metrics.</p>
        </div>
      )}
    </div>
  )
}
