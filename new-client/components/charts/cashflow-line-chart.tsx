'use client'

import { useMemo } from 'react'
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
import type { DailySnapshot } from '@/lib/api'

interface CashflowLineChartProps {
    data: DailySnapshot[]
    height?: number
}

function formatCurrency(value: number): string {
    const absValue = Math.abs(value)
    if (absValue >= 100000) {
        return `$${(value / 100000).toFixed(1)}k`
    }
    return `$${(value / 100).toFixed(0)}`
}

function formatDate(dateStr: string): string {
    const date = new Date(dateStr)
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function formatFullDate(dateStr: string): string {
    const date = new Date(dateStr)
    return date.toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    })
}

const COLORS = {
    grossRevenue: '#3b82f6', // blue-500
    netRevenue: '#22c55e',   // green-500
}

interface ChartDataPoint {
    date: string
    grossRevenue: number
    netRevenue: number
    fees: number
    refunds: number
}

interface CustomTooltipProps {
    active?: boolean
    payload?: Array<{
        value: number
        dataKey: string
        color: string
        payload: ChartDataPoint
    }>
    label?: string
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
    if (!active || !payload || !payload.length || !label) {
        return null
    }

    const data = payload[0].payload
    const grossRevenue = data.grossRevenue ?? 0
    const netRevenue = data.netRevenue ?? 0
    const fees = data.fees ?? 0
    const refunds = data.refunds ?? 0

    return (
        <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-lg p-3 min-w-[180px]">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 mb-2">
                {formatFullDate(label)}
            </p>
            <div className="space-y-1">
                <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                        <div
                            className="w-3 h-3 rounded-sm"
                            style={{ backgroundColor: COLORS.grossRevenue }}
                        />
                        <span className="text-sm text-zinc-600 dark:text-zinc-400">Gross</span>
                    </div>
                    <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {formatCurrency(grossRevenue)}
                    </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                        <div
                            className="w-3 h-3 rounded-sm"
                            style={{ backgroundColor: COLORS.netRevenue }}
                        />
                        <span className="text-sm text-zinc-600 dark:text-zinc-400">Net</span>
                    </div>
                    <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {formatCurrency(netRevenue)}
                    </span>
                </div>
                <div className="border-t border-zinc-200 dark:border-zinc-700 mt-2 pt-2 space-y-1">
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-500 dark:text-zinc-500">Fees</span>
                        <span className="text-xs text-red-500 dark:text-red-400">
                            -{formatCurrency(fees)}
                        </span>
                    </div>
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-500 dark:text-zinc-500">Refunds</span>
                        <span className="text-xs text-amber-500 dark:text-amber-400">
                            -{formatCurrency(refunds)}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    )
}

export function CashflowLineChart({ data, height = 300 }: CashflowLineChartProps) {
    const chartData = useMemo(() => {
        if (!data || data.length === 0) return []

        return data
            .slice()
            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
            .map(snapshot => ({
                date: snapshot.date,
                grossRevenue: snapshot.grossRevenue ?? 0,
                netRevenue: snapshot.netRevenue ?? 0,
                fees: snapshot.fees ?? 0,
                refunds: snapshot.refunds ?? 0,
            }))
    }, [data])

    if (chartData.length === 0) {
        return (
            <div
                className="flex items-center justify-center text-zinc-500 dark:text-zinc-400"
                style={{ height }}
            >
                No cashflow data available for this period
            </div>
        )
    }

    return (
        <ResponsiveContainer width="100%" height={height}>
            <LineChart
                data={chartData}
                margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
            >
                <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#e4e4e7"
                    className="dark:stroke-zinc-700"
                />
                <XAxis
                    dataKey="date"
                    tickFormatter={formatDate}
                    tick={{ fill: '#71717a', fontSize: 12 }}
                    tickLine={{ stroke: '#d4d4d8' }}
                    axisLine={{ stroke: '#d4d4d8' }}
                    interval="preserveStartEnd"
                    minTickGap={50}
                />
                <YAxis
                    tickFormatter={formatCurrency}
                    tick={{ fill: '#71717a', fontSize: 12 }}
                    tickLine={{ stroke: '#d4d4d8' }}
                    axisLine={{ stroke: '#d4d4d8' }}
                    width={60}
                />
                <Tooltip content={<CustomTooltip />} />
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
                    activeDot={{ r: 4, fill: COLORS.grossRevenue }}
                    name="grossRevenue"
                />
                <Line
                    type="monotone"
                    dataKey="netRevenue"
                    stroke={COLORS.netRevenue}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, fill: COLORS.netRevenue }}
                    name="netRevenue"
                />
            </LineChart>
        </ResponsiveContainer>
    )
}
