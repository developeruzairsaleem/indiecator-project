'use client'

import { useMemo, useState, useEffect } from 'react'
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
} from 'recharts'
import { Loader2 } from 'lucide-react'
import { useContextMetrics, type MetricsScope } from '@/lib/hooks/use-metrics'
import type { DailySnapshot } from '@/lib/api'
import { cn } from '@/lib/utils'
import { getMonthKey, formatMonth, formatFullMonth } from '@/lib/chart-utils'

// Hook to detect dark mode
function useIsDarkMode() {
  const [isDark, setIsDark] = useState(false)

  useEffect(() => {
    const checkDarkMode = () => {
      setIsDark(document.documentElement.classList.contains('dark'))
    }
    checkDarkMode()

    const observer = new MutationObserver(checkDarkMode)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class']
    })

    return () => observer.disconnect()
  }, [])

  return isDark
}

type MonthRange = '3m' | '6m' | '1y'

interface NewMrrBreakdownChartProps {
  scope: MetricsScope
  projectId: string | null
  integrationId: string | null
  planId: string | null
  height?: number
}

function formatCurrency(value: number): string {
  const absValue = Math.abs(value)
  if (absValue >= 100000000) {
    return `$${(value / 100000000).toFixed(1)}M`
  }
  if (absValue >= 100000) {
    return `$${(value / 100000).toFixed(0)}K`
  }
  return `$${Math.round(value / 100).toLocaleString()}`
}

function formatFullCurrency(value: number): string {
  return `$${Math.round(Math.abs(value) / 100).toLocaleString()}`
}

interface MonthlyData {
  month: string
  date: string
  newMrr: number
  newSubscriptions: number
  displayNewMrr: number
}

// Aggregate daily data into monthly buckets
function aggregateMonthly(data: DailySnapshot[]): MonthlyData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  )

  // Group by month
  const monthMap = new Map<string, DailySnapshot[]>()

  sorted.forEach(snapshot => {
    const date = new Date(snapshot.date)
    const key = getMonthKey(date)

    if (!monthMap.has(key)) {
      monthMap.set(key, [])
    }
    monthMap.get(key)!.push(snapshot)
  })

  // Calculate monthly aggregates
  const result: MonthlyData[] = []
  const sortedMonths = Array.from(monthMap.keys()).sort()

  sortedMonths.forEach((monthKey) => {
    const snapshots = monthMap.get(monthKey)!

    // Use first day of month for consistency with dual chart
    const dateStr = `${monthKey}-01`

    // Sum new MRR for the month
    const newMrr = snapshots.reduce((sum, s) => sum + (s.newMrr || 0), 0)
    const newSubscriptions = snapshots.reduce((sum, s) => sum + (s.newSubscriptions || 0), 0)

    result.push({
      month: formatMonth(dateStr),
      date: dateStr,
      newMrr,
      newSubscriptions,
      displayNewMrr: newMrr,
    })
  })

  return result
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    value: number
    dataKey: string
    payload: MonthlyData
  }>
  label?: string
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || !payload.length || !label) {
    return null
  }

  const data = payload[0].payload

  return (
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[220px]">
      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
        {formatFullMonth(data.date)}
      </p>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded bg-emerald-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">New MRR</span>
          </div>
          <span className="text-sm font-semibold text-emerald-600">
            {formatFullCurrency(data.newMrr)}
          </span>
        </div>

        <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 mt-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">New Subscriptions</span>
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {data.newSubscriptions}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

export function NewMrrBreakdownChart({
  scope,
  projectId,
  integrationId,
  planId,
  height = 400,
}: NewMrrBreakdownChartProps) {
  const [range, setRange] = useState<MonthRange>('1y')
  const isDark = useIsDarkMode()

  // Always fetch with period='all' to get full history
  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId,
    integrationId,
    planId,
    period: 'all',
  })

  // Aggregate data into monthly buckets
  const monthlyData = useMemo(() => {
    if (!metrics?.history) return []
    return aggregateMonthly(metrics.history)
  }, [metrics?.history])

  // Filter data based on selected range
  const filteredData = useMemo(() => {
    if (monthlyData.length === 0) return []

    const monthsToShow = range === '3m' ? 3 : range === '6m' ? 6 : 12
    return monthlyData.slice(-monthsToShow)
  }, [monthlyData, range])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center" style={{ height }}>
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (filteredData.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-zinc-500 dark:text-zinc-400"
        style={{ height }}
      >
        No new MRR data available
      </div>
    )
  }

  const ranges: { value: MonthRange; label: string }[] = [
    { value: '3m', label: '3M' },
    { value: '6m', label: '6M' },
    { value: '1y', label: '1Y' },
  ]

  return (
    <div className="space-y-4">
      {/* Range Selector */}
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          Monthly breakdown of new MRR
        </div>
        <div className="flex items-center gap-1 bg-muted rounded-lg p-1">
          {ranges.map((r) => (
            <button
              key={r.value}
              onClick={() => setRange(r.value)}
              className={cn(
                "px-3 py-1.5 text-xs font-medium rounded-md transition-colors",
                range === r.value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chart */}
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart
          data={filteredData}
          margin={{ top: 20, right: 10, left: 0, bottom: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke={isDark ? '#3f3f46' : '#e4e4e7'}
            vertical={false}
          />
          <XAxis
            dataKey="month"
            tick={{ fill: isDark ? '#a1a1aa' : '#71717a', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: isDark ? '#3f3f46' : '#e4e4e7' }}
          />
          <YAxis
            tickFormatter={formatCurrency}
            tick={{ fill: isDark ? '#a1a1aa' : '#71717a', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={70}
          />
          <Tooltip content={<CustomTooltip />} cursor={{ fill: 'transparent' }} />

          {/* Bar for New MRR */}
          <Bar
            dataKey="newMrr"
            fill="#10b981"
            radius={[4, 4, 0, 0]}
            maxBarSize={60}
          >
            <LabelList
              dataKey="displayNewMrr"
              position="top"
              formatter={(value: unknown) => formatCurrency(value as number)}
              style={{
                fill: isDark ? '#a1a1aa' : '#71717a',
                fontSize: 11,
                fontWeight: 500,
              }}
            />
          </Bar>

          {/* Line showing new subscription count */}
          <Line
            type="monotone"
            dataKey="newSubscriptions"
            stroke="#3b82f6"
            strokeWidth={2}
            dot={{ fill: '#3b82f6', r: 4 }}
            yAxisId="right"
            hide
          />
        </ComposedChart>
      </ResponsiveContainer>

      {/* Legend */}
      <div className="flex items-center justify-center gap-6 text-sm">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-emerald-500" />
          <span className="text-muted-foreground">New MRR</span>
        </div>
      </div>
    </div>
  )
}
