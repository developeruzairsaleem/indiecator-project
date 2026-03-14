'use client'

import { useMemo, useState } from 'react'
import {
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts'
import type { DailySnapshot } from '@/lib/api'
import { cn } from '@/lib/utils'
import { type TimeGranularity, getWeekStart, getMonthStart, formatDate, formatFullDate } from '@/lib/chart-utils'

interface NewMrrDualChartProps {
  data: DailySnapshot[]
  height?: number
}

function formatCurrency(value: number): string {
  if (value >= 100000000) {
    return `$${(value / 100000000).toFixed(2)}M`
  }
  if (value >= 100000) {
    return `$${(value / 100000).toFixed(1)}k`
  }
  return `$${Math.round(value / 100).toLocaleString()}`
}

function formatFullCurrency(value: number): string {
  return `$${Math.round(value / 100).toLocaleString()}`
}

function formatNumber(value: number): string {
  if (value >= 1000000) {
    return `${(value / 1000000).toFixed(1)}M`
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}k`
  }
  return value.toString()
}

interface AggregatedData {
  date: string
  newMrr: number
  newSubscriptions: number
  periodLabel: string
}

// Aggregate data based on granularity
function aggregateData(data: DailySnapshot[], granularity: TimeGranularity): AggregatedData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

  if (granularity === 'days') {
    return sorted.map((snapshot) => ({
      date: snapshot.date,
      newMrr: snapshot.newMrr || 0,
      newSubscriptions: snapshot.newSubscriptions || 0,
      periodLabel: formatFullDate(snapshot.date, 'days'),
    }))
  }

  // Group by week or month
  const groups: { [key: string]: DailySnapshot[] } = {}

  for (const snapshot of sorted) {
    const date = new Date(snapshot.date)
    let key: string

    if (granularity === 'weeks') {
      key = getWeekStart(date)
    } else {
      key = getMonthStart(date)
    }

    if (!groups[key]) {
      groups[key] = []
    }
    groups[key].push(snapshot)
  }

  // Aggregate each group
  return Object.entries(groups).map(([key, snapshots]) => {
    const newMrr = snapshots.reduce((sum, s) => sum + (s.newMrr || 0), 0)
    const newSubscriptions = snapshots.reduce((sum, s) => sum + (s.newSubscriptions || 0), 0)

    return {
      date: key,
      newMrr,
      newSubscriptions,
      periodLabel: formatFullDate(key, granularity),
    }
  }).sort((a, b) => a.date.localeCompare(b.date))
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    value: number
    dataKey: string
    color: string
    payload: AggregatedData
  }>
  label?: string
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || !payload.length || !label) {
    return null
  }

  const data = payload[0].payload

  return (
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[240px]">
      {/* Header */}
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
          {data.periodLabel}
        </p>
      </div>

      {/* Metrics */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-emerald-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">New MRR</span>
          </div>
          <span className="text-sm font-semibold text-emerald-600">
            {formatFullCurrency(data.newMrr)}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-blue-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">New Subscriptions</span>
          </div>
          <span className="text-sm font-semibold text-blue-600">
            {data.newSubscriptions}
          </span>
        </div>
      </div>
    </div>
  )
}

export function NewMrrDualChart({ data, height = 350 }: NewMrrDualChartProps) {
  const [granularity, setGranularity] = useState<TimeGranularity>('months')

  const chartData = useMemo(() => {
    return aggregateData(data, granularity)
  }, [data, granularity])

  if (chartData.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-zinc-500 dark:text-zinc-400"
        style={{ height }}
      >
        No data available
      </div>
    )
  }

  const granularityOptions: { value: TimeGranularity; label: string }[] = [
    { value: 'days', label: 'Days' },
    { value: 'weeks', label: 'Weeks' },
    { value: 'months', label: 'Months' },
  ]

  return (
    <div className="relative">
      {/* Granularity Selector */}
      <div className="flex items-center justify-end mb-4">
        <div className="flex items-center gap-1 bg-muted rounded-lg p-1">
          {granularityOptions.map((option) => (
            <button
              key={option.value}
              onClick={() => setGranularity(option.value)}
              className={cn(
                "px-3 py-1.5 text-xs font-medium rounded-md transition-colors",
                granularity === option.value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chart */}
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart
          data={chartData}
          margin={{ top: 10, right: 40, left: 0, bottom: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#e4e4e7"
            className="dark:stroke-zinc-700"
            vertical={false}
          />
          <XAxis
            dataKey="date"
            tickFormatter={(value) => formatDate(value, granularity)}
            tick={{ fill: '#71717a', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: '#e4e4e7' }}
            interval="preserveStartEnd"
            minTickGap={granularity === 'days' ? 50 : 30}
          />

          {/* Left Y-Axis for MRR */}
          <YAxis
            yAxisId="mrr"
            orientation="left"
            tickFormatter={formatCurrency}
            tick={{ fill: '#71717a', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={70}
            label={{
              value: 'New MRR ($)',
              angle: -90,
              position: 'insideLeft',
              style: { fill: '#10b981', fontSize: 12, fontWeight: 500 }
            }}
          />

          {/* Right Y-Axis for Subscription Count */}
          <YAxis
            yAxisId="count"
            orientation="right"
            tickFormatter={formatNumber}
            tick={{ fill: '#71717a', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={70}
            label={{
              value: 'Subscriptions (#)',
              angle: 90,
              position: 'insideRight',
              style: { fill: '#3b82f6', fontSize: 12, fontWeight: 500 }
            }}
          />

          <Tooltip content={<CustomTooltip />} />

          <Legend
            verticalAlign="top"
            height={36}
            iconType="line"
            formatter={(value) => {
              if (value === 'newMrr') return 'New MRR'
              if (value === 'newSubscriptions') return 'New Subscriptions'
              return value
            }}
          />

          {/* Line for New MRR */}
          <Line
            yAxisId="mrr"
            type="monotone"
            dataKey="newMrr"
            stroke="#10b981"
            strokeWidth={2.5}
            dot={{ fill: '#10b981', r: 3 }}
            activeDot={{ r: 5, fill: '#10b981' }}
            name="newMrr"
          />

          {/* Bars for New Subscriptions */}
          <Bar
            yAxisId="count"
            dataKey="newSubscriptions"
            fill="#3b82f6"
            opacity={0.7}
            radius={[4, 4, 0, 0]}
            name="newSubscriptions"
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
