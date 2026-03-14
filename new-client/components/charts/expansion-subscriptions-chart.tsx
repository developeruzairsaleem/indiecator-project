'use client'

import { useMemo, useState } from 'react'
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
import { cn } from '@/lib/utils'
import { type TimeGranularity, getWeekStart, getMonthStart, formatDate, formatFullDate } from '@/lib/chart-utils'

interface ExpansionSubscriptionsChartProps {
  data: DailySnapshot[]
  height?: number
  isPlanScope?: boolean
}

function formatNumber(value: number): string {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
  return value.toString()
}

interface AggregatedData {
  date: string
  expansionSubscriptions: number
  expansionToSubscriptions: number
  expansionFromSubscriptions: number
  periodLabel: string
}

function aggregateData(data: DailySnapshot[], granularity: TimeGranularity): AggregatedData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

  if (granularity === 'days') {
    return sorted.map((snapshot) => ({
      date: snapshot.date,
      expansionSubscriptions: snapshot.expansionSubscriptions || 0,
      expansionToSubscriptions: snapshot.expansionToSubscriptions || 0,
      expansionFromSubscriptions: snapshot.expansionFromSubscriptions || 0,
      periodLabel: formatFullDate(snapshot.date, 'days'),
    }))
  }

  const groups: { [key: string]: DailySnapshot[] } = {}

  for (const snapshot of sorted) {
    const date = new Date(snapshot.date)
    const key = granularity === 'weeks' ? getWeekStart(date) : getMonthStart(date)

    if (!groups[key]) groups[key] = []
    groups[key].push(snapshot)
  }

  return Object.entries(groups).map(([key, snapshots]) => ({
    date: key,
    expansionSubscriptions: snapshots.reduce((sum, s) => sum + (s.expansionSubscriptions || 0), 0),
    expansionToSubscriptions: snapshots.reduce((sum, s) => sum + (s.expansionToSubscriptions || 0), 0),
    expansionFromSubscriptions: snapshots.reduce((sum, s) => sum + (s.expansionFromSubscriptions || 0), 0),
    periodLabel: formatFullDate(key, granularity),
  })).sort((a, b) => a.date.localeCompare(b.date))
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    value: number
    dataKey: string
    payload: AggregatedData
  }>
  label?: string
  isPlanScope?: boolean
}

function CustomTooltip({ active, payload, label, isPlanScope }: CustomTooltipProps) {
  if (!active || !payload || !payload.length || !label) return null

  const data = payload[0].payload

  return (
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[200px]">
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
          {data.periodLabel}
        </p>
      </div>

      {isPlanScope ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm bg-emerald-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Upgraded to this plan</span>
            </div>
            <span className="text-sm font-semibold text-emerald-600">
              {data.expansionToSubscriptions}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm bg-orange-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Upgraded from this plan</span>
            </div>
            <span className="text-sm font-semibold text-orange-600">
              {data.expansionFromSubscriptions}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-blue-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Expansion Subscriptions</span>
          </div>
          <span className="text-sm font-semibold text-blue-600">
            {data.expansionSubscriptions}
          </span>
        </div>
      )}
    </div>
  )
}

export function ExpansionSubscriptionsChart({ data, height = 350, isPlanScope = false }: ExpansionSubscriptionsChartProps) {
  const [granularity, setGranularity] = useState<TimeGranularity>('months')

  const chartData = useMemo(() => aggregateData(data, granularity), [data, granularity])

  if (chartData.length === 0) {
    return (
      <div className="flex items-center justify-center text-zinc-500 dark:text-zinc-400" style={{ height }}>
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
        <LineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" className="dark:stroke-zinc-700" vertical={false} />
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
            tickFormatter={formatNumber}
            tick={{ fill: '#71717a', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={70}
          />
          <Tooltip content={<CustomTooltip isPlanScope={isPlanScope} />} />
          {isPlanScope ? (
            <>
              <Line type="monotone" dataKey="expansionToSubscriptions" stroke="#10b981" strokeWidth={2.5} dot={{ fill: '#10b981', r: 3 }} activeDot={{ r: 5, fill: '#10b981' }} name="Upgraded to this plan" />
              <Line type="monotone" dataKey="expansionFromSubscriptions" stroke="#f97316" strokeWidth={2.5} dot={{ fill: '#f97316', r: 3 }} activeDot={{ r: 5, fill: '#f97316' }} name="Upgraded from this plan" />
              <Legend />
            </>
          ) : (
            <Line type="monotone" dataKey="expansionSubscriptions" stroke="#3b82f6" strokeWidth={2.5} dot={{ fill: '#3b82f6', r: 3 }} activeDot={{ r: 5, fill: '#3b82f6' }} />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
