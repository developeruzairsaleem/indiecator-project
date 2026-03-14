'use client'

import { useMemo, useState } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts'
import type { DailySnapshot } from '@/lib/api'
import { cn } from '@/lib/utils'
import { type TimeGranularity, getWeekStart, getMonthStart, formatDate, formatFullDate } from '@/lib/chart-utils'

interface CustomerMovementChartProps {
  data: DailySnapshot[]
  height?: number
}

interface AggregatedData {
  date: string
  newCustomers: number
  churnedCustomers: number
  periodLabel: string
}

function aggregateData(data: DailySnapshot[], granularity: TimeGranularity): AggregatedData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

  if (granularity === 'days') {
    return sorted.map((snapshot) => ({
      date: snapshot.date,
      newCustomers: snapshot.newCustomers || 0,
      churnedCustomers: -(snapshot.churnedCustomers || 0),
      periodLabel: formatFullDate(snapshot.date, 'days'),
    }))
  }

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

  return Object.entries(groups).map(([key, snapshots]) => {
    // Counter metrics: sum across the period
    const newCustomers = snapshots.reduce((sum, s) => sum + (s.newCustomers || 0), 0)
    const churnedCustomers = snapshots.reduce((sum, s) => sum + (s.churnedCustomers || 0), 0)

    return {
      date: key,
      newCustomers,
      churnedCustomers: -churnedCustomers,
      periodLabel: formatFullDate(key, granularity),
    }
  }).sort((a, b) => a.date.localeCompare(b.date))
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    value: number
    dataKey: string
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
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[200px]">
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
          {data.periodLabel}
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-green-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">New</span>
          </div>
          <span className="text-sm font-semibold text-green-600">
            +{data.newCustomers}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-red-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Churned</span>
          </div>
          <span className="text-sm font-semibold text-red-600">
            {data.churnedCustomers}
          </span>
        </div>
        <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-700">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Net</span>
          <span className={cn(
            "text-sm font-bold",
            (data.newCustomers + data.churnedCustomers) >= 0
              ? "text-green-600"
              : "text-red-600"
          )}>
            {(data.newCustomers + data.churnedCustomers) >= 0 ? '+' : ''}
            {data.newCustomers + data.churnedCustomers}
          </span>
        </div>
      </div>
    </div>
  )
}

export function CustomerMovementChart({ data, height = 350 }: CustomerMovementChartProps) {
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

      <ResponsiveContainer width="100%" height={height}>
        <BarChart
          data={chartData}
          margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
          stackOffset="sign"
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
          <YAxis
            tick={{ fill: '#71717a', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          <Tooltip content={<CustomTooltip />} />
          <ReferenceLine y={0} stroke="#d4d4d8" strokeWidth={1} />
          <Bar
            dataKey="newCustomers"
            stackId="stack"
            fill="#22c55e"
            radius={[4, 4, 0, 0]}
          />
          <Bar
            dataKey="churnedCustomers"
            stackId="stack"
            fill="#ef4444"
            radius={[0, 0, 4, 4]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
