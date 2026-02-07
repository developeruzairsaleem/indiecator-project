'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { MrrFormulaBar, MrrMovementSummary } from '@/components/dashboard/mrr-formula-bar'
import { MrrLineChart } from '@/components/charts/mrr-line-chart'
import { MrrMovementChart } from '@/components/charts/mrr-movement-chart'
import { Badge } from '@/components/ui/badge'

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount / 100)
}

function formatLargeCurrency(amount: number): string {
  const absAmount = Math.abs(amount)
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/fd8cb10e-1dfa-4c2e-9cd4-fc085b619f72',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'mrr/page.tsx:formatLargeCurrency',message:'Currency formatting',data:{rawAmount:amount,rawAmountDollars:amount/100,absAmount,willUseKFormat:absAmount>=100000&&absAmount<100000000},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
  // #endregion
  if (absAmount >= 100000000) {
    return `$${(amount / 100000000).toFixed(2)}M`
  }
  if (absAmount >= 100000) {
    return `$${(amount / 100000).toFixed(0)}K`
  }
  return formatCurrency(amount)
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

export default function MrrPage() {
  const { scope, selectedProjectId, selectedIntegrationId, selectedPlanId, period, getContextLabel } = useMetricsContext()
  
  // Use the optimized hook that only fetches data for the current scope
  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    period,
  })

  // Get starting MRR from the first snapshot in history (beginning of selected period)
  const startingMrr = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) return 0
    // Sort by date and get the first snapshot's MRR
    const sorted = [...metrics.history].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/fd8cb10e-1dfa-4c2e-9cd4-fc085b619f72',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'mrr/page.tsx:startingMrr',message:'Starting MRR calculation',data:{historyLength:metrics.history.length,firstDate:sorted[0]?.date,firstMrr:sorted[0]?.mrr,lastDate:sorted[sorted.length-1]?.date,lastMrr:sorted[sorted.length-1]?.mrr},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
    // #endregion
    return sorted[0].mrr
  }, [metrics?.history])

  // Get ending MRR from the last snapshot in history (end of selected period)
  const endingMrr = useMemo(() => {
    if (!metrics?.history || metrics.history.length === 0) return metrics?.summary?.mrr || 0
    const sorted = [...metrics.history].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/fd8cb10e-1dfa-4c2e-9cd4-fc085b619f72',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'mrr/page.tsx:endingMrr',message:'Ending MRR calculation',data:{summaryMrr:metrics?.summary?.mrr,historyLastMrr:sorted[sorted.length-1]?.mrr,usingHistory:true},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
    // #endregion
    return sorted[sorted.length - 1].mrr
  }, [metrics?.history, metrics?.summary?.mrr])

  // Calculate percentage change based on starting vs ending MRR
  const percentageChange = useMemo(() => {
    if (startingMrr === 0) return endingMrr > 0 ? 100 : 0
    return ((endingMrr - startingMrr) / startingMrr) * 100
  }, [startingMrr, endingMrr])

  // #region agent log
  useMemo(() => {
    if (!metrics?.movement) return;
    const netCalc = (metrics.movement.newMrr || 0) + (metrics.movement.expansionMrr || 0) + (metrics.movement.reactivationMrr || 0) - (metrics.movement.contractionMrr || 0) - (metrics.movement.churnedMrr || 0);
    fetch('http://127.0.0.1:7242/ingest/fd8cb10e-1dfa-4c2e-9cd4-fc085b619f72',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'mrr/page.tsx:movements',message:'Movement values and discrepancy check',data:{newMrr:metrics.movement.newMrr,expansionMrr:metrics.movement.expansionMrr,reactivationMrr:metrics.movement.reactivationMrr,contractionMrr:metrics.movement.contractionMrr,churnedMrr:metrics.movement.churnedMrr,calculatedNet:netCalc,startingMrr,endingMrr,expectedEndingFromMovements:startingMrr+netCalc,discrepancy:endingMrr-(startingMrr+netCalc),period},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1,H2,H5'})}).catch(()=>{});
  }, [metrics?.movement, startingMrr, endingMrr, period]);
  // #endregion

  if (isLoading) {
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
            <h1 className="text-2xl font-bold tracking-tight">Monthly Recurring Revenue</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            Track your subscription revenue growth and movements
          </p>
        </div>
      </div>

      {hasMetrics ? (
        <>
          {/* Hero Section - Large MRR Display */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Main MRR */}
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <MetricHero
                title="MRR"
                value={formatLargeCurrency(metrics.summary.mrr)}
                change={percentageChange}
                changeLabel={`in ${getPeriodLabel(period)}`}
                info="Monthly Recurring Revenue is the sum of all active subscription revenue, normalized to a monthly amount."
              />
              
              {/* Mini stats */}
              <div className="mt-6 pt-6 border-t border-border">
                <p className="text-xs text-muted-foreground uppercase tracking-wider">ARR</p>
                <p className="text-xl font-bold">{formatLargeCurrency(metrics.summary.arr)}</p>
              </div>
            </div>

            {/* MRR Movement Summary */}
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                MRR Movements
              </h3>
              <MrrMovementSummary
                newMrr={metrics.movement.newMrr}  
                expansionMrr={metrics.movement.expansionMrr}
                contractionMrr={metrics.movement.contractionMrr}
                churnedMrr={metrics.movement.churnedMrr}
                reactivationMrr={metrics.movement.reactivationMrr}
              />
            </div>
          </div>

          {/* MRR Chart */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="font-bold mb-2">MRR Trend</h3>
            <MrrLineChart data={metrics.history} height={350} />
          </div>

          {/* MRR Formula Bar (ProfitWell style) - uses period data */}
          <div>
            <h3 className="font-bold mb-3">MRR Breakdown <span className="text-sm font-normal text-muted-foreground">({getPeriodLabel(period)})</span></h3>
            <MrrFormulaBar
              mrr={endingMrr}
              newMrr={metrics.movement.newMrr}
              reactivationMrr={metrics.movement.reactivationMrr}
              expansionMrr={metrics.movement.expansionMrr}
              existingMrr={startingMrr}
              contractionMrr={metrics.movement.contractionMrr}
              churnedMrr={metrics.movement.churnedMrr}
            />
          </div>

          {/* MRR Movement Overview (ProfitWell style) - fetches its own data */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <MrrMovementChart 
              scope={scope}
              projectId={selectedProjectId}
              integrationId={selectedIntegrationId}
              planId={selectedPlanId}
              height={400} 
            />
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
            <Info className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="text-lg font-semibold mb-2">No MRR Data Available</h3>
          <p className="text-muted-foreground max-w-md">
            {scope === 'portfolio' 
              ? "Connect a payment provider to one of your projects to start tracking MRR."
              : "This context doesn't have any MRR data yet. Make sure you have active subscriptions."}
          </p>
        </div>
      )}
    </div>
  )
}
