'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import {
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Legend,
} from 'recharts'
import type { DailySnapshot, MetricsScopeParams } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
    formatDate as formatChartDate,
    formatFullDate as formatChartFullDate,
    getMonthStart,
    getWeekStart,
    type TimeGranularity,
} from '@/lib/chart-utils'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'
import {
  CashflowDrilldownDialog,
  type CashflowDrilldownBucket,
} from '@/components/dashboard/cashflow-drilldown-dialog'

interface CashflowLineChartProps {
    data: DailySnapshot[]
    height?: number
    drilldownScope?: MetricsScopeParams | null
}

const COLORS = {
    grossRevenue: '#3b82f6',
    netRevenue: '#22c55e',
}

interface ChartDataPoint {
    date: string
    periodLabel: string
    rangeStart: string
    rangeEnd: string
    grossRevenue: number
    netRevenue: number
    fees: number
    refunds: number
}

function formatCurrency(value: number, currency: string): string {
    return formatMinorCurrencyCompact(value, currency)
}

function formatFullCurrency(value: number, currency: string): string {
    return formatMinorCurrency(value, currency)
}

function buildBucket(data: ChartDataPoint): CashflowDrilldownBucket {
    return {
        label: data.periodLabel,
        rangeStart: data.rangeStart,
        rangeEnd: data.rangeEnd,
        grossRevenue: data.grossRevenue,
        fees: data.fees,
        refunds: data.refunds,
        netCash: data.netRevenue,
    }
}

function aggregateData(data: DailySnapshot[], granularity: TimeGranularity): ChartDataPoint[] {
    if (!data || data.length === 0) return []

    const sorted = [...data].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

    if (granularity === 'days') {
        return sorted.map(snapshot => ({
            date: snapshot.date,
            periodLabel: formatChartFullDate(snapshot.date, granularity),
            rangeStart: snapshot.date,
            rangeEnd: snapshot.date,
            grossRevenue: snapshot.grossRevenue ?? 0,
            netRevenue: snapshot.netRevenue ?? 0,
            fees: snapshot.fees ?? 0,
            refunds: snapshot.refunds ?? 0,
        }))
    }

    const grouped = new Map<string, ChartDataPoint>()

    for (const snapshot of sorted) {
        const date = new Date(snapshot.date)
        const key = granularity === 'weeks' ? getWeekStart(date) : getMonthStart(date)

        if (!grouped.has(key)) {
            grouped.set(key, {
                date: key,
                periodLabel: formatChartFullDate(key, granularity),
                rangeStart: snapshot.date,
                rangeEnd: snapshot.date,
                grossRevenue: 0,
                netRevenue: 0,
                fees: 0,
                refunds: 0,
            })
        }

        const bucket = grouped.get(key)!
        bucket.grossRevenue += snapshot.grossRevenue ?? 0
        bucket.netRevenue += snapshot.netRevenue ?? 0
        bucket.fees += snapshot.fees ?? 0
        bucket.refunds += snapshot.refunds ?? 0
        if (snapshot.date < bucket.rangeStart) bucket.rangeStart = snapshot.date
        if (snapshot.date > bucket.rangeEnd) bucket.rangeEnd = snapshot.date
    }

    return Array.from(grouped.values()).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
}

function TooltipBody({
    data,
    granularity,
    currency,
    embedded = false,
}: {
    data: ChartDataPoint
    granularity: TimeGranularity
    currency: string
    embedded?: boolean
}) {
    const grossRevenue = data.grossRevenue ?? 0
    const netRevenue = data.netRevenue ?? 0
    const fees = data.fees ?? 0
    const refunds = data.refunds ?? 0

    const content = (
        <>
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 mb-2">
                {formatChartFullDate(data.date, granularity)}
            </p>
            <div className="space-y-1">
                <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.grossRevenue }} />
                        <span className="text-sm text-zinc-600 dark:text-zinc-400">Gross</span>
                    </div>
                    <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {formatCurrency(grossRevenue, currency)}
                    </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.netRevenue }} />
                        <span className="text-sm text-zinc-600 dark:text-zinc-400">Net</span>
                    </div>
                    <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {formatCurrency(netRevenue, currency)}
                    </span>
                </div>
                <div className="border-t border-zinc-200 dark:border-zinc-700 mt-2 pt-2 space-y-1">
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-500 dark:text-zinc-500">Fees</span>
                        <span className="text-xs text-red-500 dark:text-red-400">
                            -{formatFullCurrency(fees, currency)}
                        </span>
                    </div>
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-500 dark:text-zinc-500">Refunds</span>
                        <span className="text-xs text-amber-500 dark:text-amber-400">
                            -{formatFullCurrency(refunds, currency)}
                        </span>
                    </div>
                </div>
            </div>
        </>
    )

    if (embedded) {
        return content
    }

    return (
        <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-lg p-3 min-w-[180px]">
            {content}
        </div>
    )
}

interface CustomTooltipProps {
    active?: boolean
    payload?: Array<{
        payload: ChartDataPoint
    }>
    label?: string
    granularity: TimeGranularity
    currency: string
}

function CustomTooltip({ active, payload, granularity, currency }: CustomTooltipProps) {
    if (!active || !payload || !payload.length) {
        return null
    }

    return <TooltipBody data={payload[0].payload} granularity={granularity} currency={currency} />
}

export function CashflowLineChart({ data, height = 300, drilldownScope = null }: CashflowLineChartProps) {
    const reportingCurrency = useReportingCurrency()
    const [granularity, setGranularity] = useState<TimeGranularity>('months')
    const [selectedBucket, setSelectedBucket] = useState<CashflowDrilldownBucket | null>(null)
    const chartContainerRef = useRef<HTMLDivElement | null>(null)
    const selection = useChartSelection<ChartDataPoint>({
      getKey: (value) => `${value.rangeStart}:${value.rangeEnd}:${value.periodLabel}`,
    })

    const chartData = useMemo(() => {
        return aggregateData(data, granularity)
    }, [data, granularity])

    const handleGranularityChange = useCallback((value: TimeGranularity) => {
        setGranularity(value)
        setSelectedBucket(null)
        selection.clearPinned()
        selection.handleMouseLeave()
    }, [selection])

    if (chartData.length === 0) {
        return (
            <div className="flex items-center justify-center text-zinc-500 dark:text-zinc-400" style={{ height }}>
                No cashflow data available for this period
            </div>
        )
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-end">
                <div className="flex items-center gap-1 bg-muted rounded-lg p-1">
                    {([
                        { value: 'days', label: 'Days' },
                        { value: 'weeks', label: 'Weeks' },
                        { value: 'months', label: 'Months' },
                    ] as const).map((option) => (
                        <button
                            key={option.value}
                            onClick={() => handleGranularityChange(option.value)}
                            className={cn(
                                'px-3 py-1.5 text-xs font-medium rounded-md transition-colors',
                                granularity === option.value
                                    ? 'bg-background text-foreground shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            )}
                        >
                            {option.label}
                        </button>
                    ))}
                </div>
            </div>

            <div ref={chartContainerRef} className="relative">
                <ResponsiveContainer width="100%" height={height}>
                    <LineChart
                        data={chartData}
                        margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                        onClick={(state) => selection.handleChartClick(state, chartData)}
                        onMouseMove={(state) => selection.handleChartMouseMove(state, chartData)}
                        onMouseLeave={selection.handleMouseLeave}
                    >
                        <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="#e4e4e7"
                            className="dark:stroke-zinc-700"
                        />
                        <XAxis
                            dataKey="date"
                            tickFormatter={(value) => formatChartDate(value, granularity)}
                            tick={{ fill: '#71717a', fontSize: 12 }}
                            tickLine={{ stroke: '#d4d4d8' }}
                            axisLine={{ stroke: '#d4d4d8' }}
                            interval="preserveStartEnd"
                            minTickGap={granularity === 'days' ? 50 : 30}
                        />
                        <YAxis
                            tickFormatter={(value) => formatCurrency(value, reportingCurrency)}
                            tick={{ fill: '#71717a', fontSize: 12 }}
                            tickLine={{ stroke: '#d4d4d8' }}
                            axisLine={{ stroke: '#d4d4d8' }}
                            width={60}
                        />
                        <Tooltip
                          content={<CustomTooltip granularity={granularity} currency={reportingCurrency} />}
                          wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
                          allowEscapeViewBox={{ x: true, y: true }}
                          cursor={{ stroke: COLORS.grossRevenue, strokeWidth: 1, strokeDasharray: '4 4' }}
                        />
                        <Legend
                            wrapperStyle={{ paddingTop: 10 }}
                            formatter={(value) => (
                                <span className="text-sm text-zinc-600 dark:text-zinc-400">
                                    {value === 'grossRevenue' ? 'Gross Revenue' : 'Net Revenue'}
                                </span>
                            )}
                        />
                        <Line
                            type="monotone"
                            dataKey="grossRevenue"
                            stroke={COLORS.grossRevenue}
                            strokeWidth={2}
                            dot={false}
                            activeDot={{ r: 4, fill: COLORS.grossRevenue, style: { cursor: 'pointer' } }}
                            name="grossRevenue"
                        />
                        <Line
                            type="monotone"
                            dataKey="netRevenue"
                            stroke={COLORS.netRevenue}
                            strokeWidth={2}
                            dot={false}
                            activeDot={{ r: 4, fill: COLORS.netRevenue, style: { cursor: 'pointer' } }}
                            name="netRevenue"
                        />
                    </LineChart>
                </ResponsiveContainer>

                {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
                  <ChartSelectionPopover
                    anchor={selection.pinnedPoint}
                    containerRef={chartContainerRef}
                    label={selection.pinnedData.periodLabel}
                    subtitle="Open the exact customers, plans, fees, refunds, and net cash behind this bucket."
                    details={<TooltipBody data={selection.pinnedData} granularity={granularity} currency={reportingCurrency} embedded />}
                    actions={[
                      {
                        label: 'Drill down',
                        onClick: () => setSelectedBucket(buildBucket(selection.pinnedData!)),
                      },
                    ]}
                    onClose={selection.clearPinned}
                  />
                ) : null}
            </div>

            <p className="text-xs text-center text-muted-foreground">
              Hover to preview. Click a point to pin it and inspect the actual charge rows behind that bucket.
            </p>

            <CashflowDrilldownDialog
              open={Boolean(selectedBucket && drilldownScope)}
              onClose={() => setSelectedBucket(null)}
              scope={drilldownScope || { scope: 'portfolio' }}
              bucket={selectedBucket}
            />
        </div>
    )
}
