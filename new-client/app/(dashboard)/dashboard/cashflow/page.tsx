'use client'

import { useMemo } from 'react'
import { Loader2, Info } from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { MetricHero } from '@/components/dashboard/metric-hero'
import { CashflowLineChart, CashflowMovementChart } from '@/components/charts'
import { CashflowFormulaBar, CashflowSummary } from '@/components/dashboard/cashflow-formula-bar'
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

export default function CashflowPage() {
    const { scope, selectedProjectId, selectedIntegrationId, selectedPlanId, period, getContextLabel } = useMetricsContext()

    // Use the optimized hook that only fetches data for the current scope
    const { data: metrics, isLoading } = useContextMetrics({
        scope,
        projectId: selectedProjectId,
        integrationId: selectedIntegrationId,
        planId: selectedPlanId,
        period,
    })

    // Get starting net revenue from the first snapshot in history
    const startingNetRevenue = useMemo(() => {
        if (!metrics?.history || metrics.history.length === 0) return 0
        const sorted = [...metrics.history].sort(
            (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
        )
        return sorted[0].netRevenue || 0
    }, [metrics?.history])

    // Get cumulative totals for the period
    const periodTotals = useMemo(() => {
        if (!metrics?.history || metrics.history.length === 0) {
            return {
                grossRevenue: metrics?.summary?.grossRevenue || 0,
                netRevenue: metrics?.summary?.netRevenue || 0,
                fees: metrics?.summary?.fees || 0,
                refunds: metrics?.summary?.refunds || 0,
            }
        }

        // Sum up all values in the period
        return metrics.history.reduce(
            (acc, snapshot) => ({
                grossRevenue: acc.grossRevenue + (snapshot.grossRevenue || 0),
                netRevenue: acc.netRevenue + (snapshot.netRevenue || 0),
                fees: acc.fees + (snapshot.fees || 0),
                refunds: acc.refunds + (snapshot.refunds || 0),
            }),
            { grossRevenue: 0, netRevenue: 0, fees: 0, refunds: 0 }
        )
    }, [metrics?.history, metrics?.summary])


    // Use calculated period totals, falling back to summary values
    const displayTotals = useMemo(() => ({
        grossRevenue: periodTotals.grossRevenue || metrics?.summary?.grossRevenue || 0,
        netRevenue: periodTotals.netRevenue || metrics?.summary?.netRevenue || 0,
        fees: periodTotals.fees || metrics?.summary?.fees || 0,
        refunds: periodTotals.refunds || metrics?.summary?.refunds || 0,
    }), [periodTotals, metrics?.summary])


    // Calculate percentage change based on starting vs ending net revenue
    const endingNetRevenue = displayTotals.netRevenue
    const percentageChange = useMemo(() => {
        if (startingNetRevenue === 0) return endingNetRevenue > 0 ? 100 : 0
        return ((endingNetRevenue - startingNetRevenue) / startingNetRevenue) * 100
    }, [startingNetRevenue, endingNetRevenue])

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
                        <h1 className="text-2xl font-bold tracking-tight">Cashflow</h1>
                        <Badge variant="secondary" className="text-xs">
                            {getContextLabel()}
                        </Badge>
                    </div>
                    <p className="text-muted-foreground mt-1">
                        Track your actual revenue after fees, refunds, and chargebacks
                    </p>
                </div>
            </div>

            {hasMetrics ? (
                <>
                    {/* Hero Section - Large Net Revenue Display */}
                    <div className="grid gap-6 lg:grid-cols-3">
                        {/* Main Net Revenue */}
                        <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
                            <MetricHero
                                title="Net Revenue"
                                value={formatLargeCurrency(displayTotals.netRevenue)}
                                change={percentageChange}
                                changeLabel={`in ${getPeriodLabel(period)}`}
                                info="Net Revenue is your take-home money after payment processor fees and refunds are deducted."
                            />

                            {/* Mini stats */}
                            <div className="mt-6 pt-6 border-t border-border grid grid-cols-2 gap-4">
                                <div>
                                    <p className="text-xs text-muted-foreground uppercase tracking-wider">Gross Revenue</p>
                                    <p className="text-xl font-bold">{formatLargeCurrency(displayTotals.grossRevenue)}</p>
                                </div>
                                <div>
                                    <p className="text-xs text-muted-foreground uppercase tracking-wider">Total Fees</p>
                                    <p className="text-xl font-bold text-destructive">-{formatLargeCurrency(displayTotals.fees)}</p>
                                </div>
                            </div>
                        </div>

                        {/* Cashflow Summary */}
                        <div className="p-6 bg-card border border-border rounded-lg">
                            <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                                Revenue Breakdown
                            </h3>
                            <CashflowSummary
                                grossRevenue={displayTotals.grossRevenue}
                                fees={displayTotals.fees}
                                refunds={displayTotals.refunds}
                                netRevenue={displayTotals.netRevenue}
                            />
                        </div>
                    </div>

                    {/* Cashflow Chart */}
                    <div className="p-6 bg-card border border-border rounded-lg">
                        <h3 className="font-bold mb-2">Cashflow Trend</h3>
                        <CashflowLineChart data={metrics.history} height={350} />
                    </div>

                    {/* Cashflow Formula Bar (ProfitWell style) */}
                    <div>
                        <h3 className="font-bold mb-3">Cashflow Breakdown <span className="text-sm font-normal text-muted-foreground">({getPeriodLabel(period)})</span></h3>
                        <CashflowFormulaBar
                            grossRevenue={displayTotals.grossRevenue}
                            fees={displayTotals.fees}
                            refunds={displayTotals.refunds}
                            netRevenue={displayTotals.netRevenue}
                        />
                    </div>

                    {/* Cashflow Movement Chart (Monthly breakdown by subscription type) */}
                    <div className="p-6 bg-card border border-border rounded-lg">
                        <CashflowMovementChart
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
                    <h3 className="text-lg font-semibold mb-2">No Cashflow Data Available</h3>
                    <p className="text-muted-foreground max-w-md">
                        {scope === 'portfolio'
                            ? "Connect a payment provider to one of your projects to start tracking cashflow."
                            : "This context doesn't have any cashflow data yet. Make sure you have processed payments."}
                    </p>
                </div>
            )}
        </div>
    )
}
