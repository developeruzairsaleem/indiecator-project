'use client'

import { useMemo, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { ArpuAnalyticsPoint } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatFullDate, getMonthStart, getWeekStart, type TimeGranularity } from '@/lib/chart-utils'

interface ArpuCustomerCompositionChartProps {
  data: ArpuAnalyticsPoint[]
  height?: number
}

interface ChartPoint {
  date: string
  periodLabel: string
  activeCustomers: number
  payingCustomers: number
  trialingCustomers: number
}

function aggregateData(data: ArpuAnalyticsPoint[], granularity: TimeGranularity): ChartPoint[] {
  if (!data.length) return []

  const sorted = [...data].sort((a, b) => a.date.localeCompare(b.date))

  if (granularity === 'days') {
    return sorted.map((point) => ({
      date: point.date,
      periodLabel: formatFullDate(point.date, granularity),
      activeCustomers: point.activeCustomers,
      payingCustomers: point.payingCustomers,
      trialingCustomers: point.trialingCustomers,
    }))
  }

  const grouped = new Map<string, ArpuAnalyticsPoint[]>()

  for (const point of sorted) {
    const date = new Date(point.date)
    const key = granularity === 'weeks' ? getWeekStart(date) : getMonthStart(date)
    const items = grouped.get(key) || []
    items.push(point)
    grouped.set(key, items)
  }

  return Array.from(grouped.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, points]) => {
      const last = points[points.length - 1]
      return {
        date,
        periodLabel: formatFullDate(date, granularity),
        activeCustomers: last.activeCustomers,
        payingCustomers: last.payingCustomers,
        trialingCustomers: last.trialingCustomers,
      }
    })
}

interface TooltipProps {
  active?: boolean
  payload?: Array<{ payload: ChartPoint }>
}

function CustomTooltip({ active, payload }: TooltipProps) {
  if (!active || !payload?.length) return null

  const point = payload[0].payload

  return (
    <div className="min-w-[220px] rounded-lg border border-zinc-200 bg-white p-4 shadow-xl dark:border-zinc-700 dark:bg-zinc-800">
      <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">{point.periodLabel}</p>
      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-zinc-600 dark:text-zinc-400">Active Customers</span>
          <span className="font-semibold text-blue-600">{point.activeCustomers.toLocaleString()}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-zinc-600 dark:text-zinc-400">Paying</span>
          <span className="font-semibold text-emerald-600">{point.payingCustomers.toLocaleString()}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-zinc-600 dark:text-zinc-400">Trialing</span>
          <span className="font-semibold text-amber-600">{point.trialingCustomers.toLocaleString()}</span>
        </div>
      </div>
    </div>
  )
}

export function ArpuCustomerCompositionChart({
  data,
  height = 320,
}: ArpuCustomerCompositionChartProps) {
  const [granularity, setGranularity] = useState<TimeGranularity>('months')

  const chartData = useMemo(() => aggregateData(data, granularity), [data, granularity])

  if (!chartData.length) {
    return (
      <div className="flex items-center justify-center text-zinc-500 dark:text-zinc-400" style={{ height }}>
        No data available
      </div>
    )
  }

  const options: Array<{ value: TimeGranularity; label: string }> = [
    { value: 'days', label: 'Days' },
    { value: 'weeks', label: 'Weeks' },
    { value: 'months', label: 'Months' },
  ]

  return (
    <div className="relative">
      <div className="mb-4 flex items-center justify-end">
        <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
          {options.map((option) => (
            <button
              key={option.value}
              onClick={() => setGranularity(option.value)}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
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

      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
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
            tickFormatter={(value) => value.toLocaleString()}
            tick={{ fill: '#71717a', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={55}
          />
          <Tooltip content={<CustomTooltip />} />
          <Line
            type="monotone"
            dataKey="activeCustomers"
            stroke="#3b82f6"
            strokeWidth={2.5}
            dot={{ fill: '#3b82f6', r: 3 }}
            activeDot={{ r: 5, fill: '#3b82f6' }}
            name="Active"
          />
          <Line
            type="monotone"
            dataKey="payingCustomers"
            stroke="#10b981"
            strokeWidth={2.5}
            dot={{ fill: '#10b981', r: 3 }}
            activeDot={{ r: 5, fill: '#10b981' }}
            name="Paying"
          />
          <Line
            type="monotone"
            dataKey="trialingCustomers"
            stroke="#f59e0b"
            strokeWidth={2.5}
            dot={{ fill: '#f59e0b', r: 3 }}
            activeDot={{ r: 5, fill: '#f59e0b' }}
            name="Trialing"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
