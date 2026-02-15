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
  Legend,
} from 'recharts'
import { Loader2 } from 'lucide-react'
import { useContextMetrics, type MetricsScope } from '@/lib/hooks/use-metrics'
import type { DailySnapshot } from '@/lib/api'
import { cn } from '@/lib/utils'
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

type MonthRange = '3m' | '6m' | '1y'

interface ExpansionBreakdownChartProps {
  scope: MetricsScope
  projectId: string | null
  integrationId: string | null
  planId: string | null
  height?: number
}

function formatCurrency(value: number): string {
  const absValue = Math.abs(value)
  if (absValue >= 100000000) return `$${(value / 100000000).toFixed(1)}M`
  if (absValue >= 100000) return `$${(value / 100000).toFixed(0)}K`
  return `$${Math.round(value / 100).toLocaleString()}`
}

function formatFullCurrency(value: number): string {
  return `$${Math.round(Math.abs(value) / 100).toLocaleString()}`
}

interface MonthlyData {
  month: string
  date: string
  expansionMrr: number
  expansionToMrr: number
  expansionFromMrr: number
  expansionSubscriptions: number
  expansionToSubscriptions: number
  expansionFromSubscriptions: number
  displayExpansionMrr: number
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
    if (!monthMap.has(key)) monthMap.set(key, [])
    monthMap.get(key)!.push(snapshot)
  })

  const result: MonthlyData[] = []
  const sortedMonths = Array.from(monthMap.keys()).sort()

  sortedMonths.forEach((monthKey) => {
    const snapshots = monthMap.get(monthKey)!
    const dateStr = `${monthKey}-01`

    const expansionMrr = snapshots.reduce((sum, s) => sum + (s.expansionMrr || 0), 0)
    const expansionToMrr = snapshots.reduce((sum, s) => sum + (s.expansionToMrr || 0), 0)
    const expansionFromMrr = snapshots.reduce((sum, s) => sum + (s.expansionFromMrr || 0), 0)
    const expansionSubscriptions = snapshots.reduce((sum, s) => sum + (s.expansionSubscriptions || 0), 0)
    const expansionToSubscriptions = snapshots.reduce((sum, s) => sum + (s.expansionToSubscriptions || 0), 0)
    const expansionFromSubscriptions = snapshots.reduce((sum, s) => sum + (s.expansionFromSubscriptions || 0), 0)

    result.push({
      month: formatMonth(dateStr),
      date: dateStr,
      expansionMrr,
      expansionToMrr,
      expansionFromMrr,
      expansionSubscriptions,
      expansionToSubscriptions,
      expansionFromSubscriptions,
      displayExpansionMrr: expansionMrr,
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
  isPlanScope?: boolean
}

function CustomTooltip({ active, payload, label, isPlanScope }: CustomTooltipProps) {
  if (!active || !payload || !payload.length || !label) return null

  const data = payload[0].payload

  return (
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[220px]">
      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
        {formatFullMonth(data.date)}
      </p>

      {isPlanScope ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-emerald-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Upgraded to this plan</span>
            </div>
            <span className="text-sm font-semibold text-emerald-600">
              {formatFullCurrency(data.expansionToMrr)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-orange-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Upgraded from this plan</span>
            </div>
            <span className="text-sm font-semibold text-orange-600">
              {formatFullCurrency(data.expansionFromMrr)}
            </span>
          </div>
          <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 mt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500">To Subscriptions</span>
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {data.expansionToSubscriptions}
              </span>
            </div>
            <div className="flex items-center justify-between mt-1">
              <span className="text-xs text-zinc-500">From Subscriptions</span>
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {data.expansionFromSubscriptions}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-emerald-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Expansion MRR</span>
            </div>
            <span className="text-sm font-semibold text-emerald-600">
              {formatFullCurrency(data.expansionMrr)}
            </span>
          </div>
          <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 mt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500">Expansion Subscriptions</span>
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {data.expansionSubscriptions}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function ExpansionBreakdownChart({
  scope,
  projectId,
  integrationId,
  planId,
  height = 400,
}: ExpansionBreakdownChartProps) {
  const [range, setRange] = useState<MonthRange>('1y')
  const isDark = useIsDarkMode()
  const isPlanScope = scope === 'plan'

  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId,
    integrationId,
    planId,
    period: 'all',
  })

  const monthlyData = useMemo(() => {
    if (!metrics?.history) return []
    return aggregateMonthly(metrics.history)
  }, [metrics?.history])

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
      <div className="flex items-center justify-center text-zinc-500 dark:text-zinc-400" style={{ height }}>
        No expansion data available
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
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          {isPlanScope ? 'Monthly expansion to & from this plan' : 'Monthly breakdown of expansion MRR'}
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

      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={filteredData} margin={{ top: 20, right: 10, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#3f3f46' : '#e4e4e7'} vertical={false} />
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
          <Tooltip content={<CustomTooltip isPlanScope={isPlanScope} />} cursor={{ fill: 'transparent' }} />

          {isPlanScope ? (
            <>
              <Bar dataKey="expansionToMrr" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={30} />
              <Bar dataKey="expansionFromMrr" fill="#f97316" radius={[4, 4, 0, 0]} maxBarSize={30} />
            </>
          ) : (
            <Bar dataKey="expansionMrr" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={60}>
              <LabelList
                dataKey="displayExpansionMrr"
                position="top"
                formatter={(value: unknown) => formatCurrency(value as number)}
                style={{
                  fill: isDark ? '#a1a1aa' : '#71717a',
                  fontSize: 11,
                  fontWeight: 500,
                }}
              />
            </Bar>
          )}
        </ComposedChart>
      </ResponsiveContainer>

      <div className="flex items-center justify-center gap-6 text-sm">
        {isPlanScope ? (
          <>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-emerald-500" />
              <span className="text-muted-foreground">Upgraded to this plan</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-orange-500" />
              <span className="text-muted-foreground">Upgraded from this plan</span>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded bg-emerald-500" />
            <span className="text-muted-foreground">Expansion MRR</span>
          </div>
        )}
      </div>
    </div>
  )
}
