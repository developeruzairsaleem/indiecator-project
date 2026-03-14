'use client'

import { useMemo, useState, useEffect } from 'react'
import {
  ComposedChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
} from 'recharts'
import type { DailySnapshot } from '@/lib/api'
import { getMonthKey, formatMonth, formatFullMonth } from '@/lib/chart-utils'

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

interface ReactivationBreakdownChartProps {
  history: DailySnapshot[]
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
  reactivationMrr: number
  reactivationSubscriptions: number
  displayReactivationMrr: number
}

function aggregateMonthly(data: DailySnapshot[]): MonthlyData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  )

  const monthMap = new Map<string, DailySnapshot[]>()

  sorted.forEach(snapshot => {
    const date = new Date(snapshot.date)
    const key = getMonthKey(date)

    if (!monthMap.has(key)) {
      monthMap.set(key, [])
    }
    monthMap.get(key)!.push(snapshot)
  })

  const result: MonthlyData[] = []
  const sortedMonths = Array.from(monthMap.keys()).sort()

  sortedMonths.forEach((monthKey) => {
    const snapshots = monthMap.get(monthKey)!

    const dateStr = `${monthKey}-01`

    const reactivationMrr = snapshots.reduce((sum, s) => sum + (s.reactivationMrr || 0), 0)
    const reactivationSubscriptions = snapshots.reduce((sum, s) => sum + (s.reactivationSubscriptions || 0), 0)

    result.push({
      month: formatMonth(dateStr),
      date: dateStr,
      reactivationMrr,
      reactivationSubscriptions,
      displayReactivationMrr: reactivationMrr,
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
            <div className="w-3 h-3 rounded bg-violet-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Reactivation MRR</span>
          </div>
          <span className="text-sm font-semibold text-violet-600">
            {formatFullCurrency(data.reactivationMrr)}
          </span>
        </div>

        <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 mt-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Reactivated Subscriptions</span>
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {data.reactivationSubscriptions}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

export function ReactivationBreakdownChart({
  history,
  height = 400,
}: ReactivationBreakdownChartProps) {
  const isDark = useIsDarkMode()

  const monthlyData = useMemo(() => {
    return aggregateMonthly(history || [])
  }, [history])

  if (monthlyData.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-zinc-500 dark:text-zinc-400"
        style={{ height }}
      >
        No reactivation data available
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="text-sm text-muted-foreground">
        Monthly breakdown of reactivation MRR
      </div>

      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart
          data={monthlyData}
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

          <Bar
            dataKey="reactivationMrr"
            fill="#8b5cf6"
            radius={[4, 4, 0, 0]}
            maxBarSize={60}
          >
            <LabelList
              dataKey="displayReactivationMrr"
              position="top"
              formatter={(value: unknown) => formatCurrency(value as number)}
              style={{
                fill: isDark ? '#a1a1aa' : '#71717a',
                fontSize: 11,
                fontWeight: 500,
              }}
            />
          </Bar>
        </ComposedChart>
      </ResponsiveContainer>

      <div className="flex items-center justify-center gap-6 text-sm">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-violet-500" />
          <span className="text-muted-foreground">Reactivation MRR</span>
        </div>
      </div>
    </div>
  )
}
