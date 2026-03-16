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
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'

interface ContractionMrrLineChartProps {
  data: DailySnapshot[]
  height?: number
  isPlanScope?: boolean
}

function formatCurrency(value: number, currency: string): string {
  return formatMinorCurrencyCompact(value, currency)
}

function formatFullCurrency(value: number, currency: string): string {
  return formatMinorCurrency(value, currency)
}

interface AggregatedData {
  date: string
  contractionMrr: number
  contractionToMrr: number
  contractionFromMrr: number
  periodLabel: string
}

function aggregateData(data: DailySnapshot[], granularity: TimeGranularity): AggregatedData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

  if (granularity === 'days') {
    return sorted.map((snapshot) => ({
      date: snapshot.date,
      contractionMrr: snapshot.contractionMrr || 0,
      contractionToMrr: snapshot.contractionToMrr || 0,
      contractionFromMrr: snapshot.contractionFromMrr || 0,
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
    contractionMrr: snapshots.reduce((sum, s) => sum + (s.contractionMrr || 0), 0),
    contractionToMrr: snapshots.reduce((sum, s) => sum + (s.contractionToMrr || 0), 0),
    contractionFromMrr: snapshots.reduce((sum, s) => sum + (s.contractionFromMrr || 0), 0),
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
  const reportingCurrency = useReportingCurrency()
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
              <div className="w-3 h-3 rounded-sm bg-blue-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Downgraded to this plan</span>
            </div>
            <span className="text-sm font-semibold text-blue-600">
              {formatFullCurrency(data.contractionToMrr, reportingCurrency)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm bg-red-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Downgraded from this plan</span>
            </div>
            <span className="text-sm font-semibold text-red-600">
              {formatFullCurrency(data.contractionFromMrr, reportingCurrency)}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-orange-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Contraction MRR</span>
          </div>
          <span className="text-sm font-semibold text-orange-600">
              {formatFullCurrency(data.contractionMrr, reportingCurrency)}
          </span>
        </div>
      )}
    </div>
  )
}

export function ContractionMrrLineChart({ data, height = 350, isPlanScope = false }: ContractionMrrLineChartProps) {
  const reportingCurrency = useReportingCurrency()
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
            tickFormatter={(value) => formatCurrency(value, reportingCurrency)}
            tick={{ fill: '#71717a', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={70}
          />
          <Tooltip content={<CustomTooltip isPlanScope={isPlanScope} />} />
          {isPlanScope ? (
            <>
              <Line type="monotone" dataKey="contractionToMrr" stroke="#3b82f6" strokeWidth={2.5} dot={{ fill: '#3b82f6', r: 3 }} activeDot={{ r: 5, fill: '#3b82f6' }} name="Downgraded to this plan" />
              <Line type="monotone" dataKey="contractionFromMrr" stroke="#ef4444" strokeWidth={2.5} dot={{ fill: '#ef4444', r: 3 }} activeDot={{ r: 5, fill: '#ef4444' }} name="Downgraded from this plan" />
              <Legend />
            </>
          ) : (
            <Line type="monotone" dataKey="contractionMrr" stroke="#f97316" strokeWidth={2.5} dot={{ fill: '#f97316', r: 3 }} activeDot={{ r: 5, fill: '#f97316' }} />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
