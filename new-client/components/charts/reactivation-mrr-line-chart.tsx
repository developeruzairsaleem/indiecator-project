'use client'

import { useMemo, useRef, useState } from 'react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import type { DailySnapshot, MetricsScopeParams } from '@/lib/api'
import { cn } from '@/lib/utils'
import { type TimeGranularity, getWeekStart, getMonthStart, formatDate, formatFullDate } from '@/lib/chart-utils'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import {
  MetricsDrilldownDialog,
  type MetricsDrilldownBucket,
  type MetricsDrilldownFocus,
} from '@/components/dashboard/metrics-drilldown-dialog'
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'

interface ReactivationMrrLineChartProps {
  data: DailySnapshot[]
  height?: number
  drilldownScope?: MetricsScopeParams
}

function formatCurrency(value: number, currency: string): string {
  return formatMinorCurrencyCompact(value, currency)
}

function formatFullCurrency(value: number, currency: string): string {
  return formatMinorCurrency(value, currency)
}

interface AggregatedData {
  date: string
  rangeStart: string
  rangeEnd: string
  reactivationMrr: number
  previousReactivationMrr?: number
  periodLabel: string
}

function aggregateData(data: DailySnapshot[], granularity: TimeGranularity): AggregatedData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

  if (granularity === 'days') {
    return sorted.map((snapshot, index) => ({
      date: snapshot.date,
      rangeStart: snapshot.date,
      rangeEnd: snapshot.date,
      reactivationMrr: snapshot.reactivationMrr || 0,
      previousReactivationMrr: index > 0 ? sorted[index - 1].reactivationMrr || 0 : 0,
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

  return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b)).map(([key, snapshots], index, arr) => {
    const reactivationMrr = snapshots.reduce((sum, s) => sum + (s.reactivationMrr || 0), 0)
    const previousSnapshots = index > 0 ? arr[index - 1][1] : []
    const previousReactivationMrr = previousSnapshots.reduce((sum, s) => sum + (s.reactivationMrr || 0), 0)

    return {
      date: key,
      rangeStart: snapshots[0].date,
      rangeEnd: snapshots[snapshots.length - 1].date,
      reactivationMrr,
      previousReactivationMrr,
      periodLabel: formatFullDate(key, granularity),
    }
  })
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    value: number
    dataKey: string
    payload: AggregatedData
  }>
  label?: string
  data?: AggregatedData
  embedded?: boolean
}

function CustomTooltip({ active, payload, label, data, embedded = false }: CustomTooltipProps) {
  const reportingCurrency = useReportingCurrency()
  const resolvedData = data || payload?.[0]?.payload
  const resolvedLabel = label || data?.periodLabel

  if ((!active && !data) || !resolvedData || !resolvedLabel) {
    return null
  }

  return (
    <div className={embedded ? 'space-y-3' : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[200px]'}>
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
          {resolvedLabel}
        </p>
      </div>

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm bg-violet-500" />
          <span className="text-sm text-zinc-600 dark:text-zinc-400">Reactivation MRR</span>
        </div>
        <span className="text-sm font-semibold text-violet-600">
          {formatFullCurrency(resolvedData.reactivationMrr, reportingCurrency)}
        </span>
      </div>
    </div>
  )
}

function createBucketFromAggregate(data: AggregatedData): MetricsDrilldownBucket {
  return {
    label: data.periodLabel,
    rangeStart: data.rangeStart,
    rangeEnd: data.rangeEnd,
    primaryValue: data.reactivationMrr,
    primaryLabel: 'Reactivation MRR',
    previousValue: data.previousReactivationMrr,
    previousLabel: 'Previous bucket',
    newMrr: 0,
    expansionMrr: 0,
    contractionMrr: 0,
    churnedMrr: 0,
    reactivationMrr: data.reactivationMrr,
    billingSuspendedMrr: 0,
    billingResumedMrr: 0,
    fxAdjustmentMrr: 0,
  }
}

const REACTIVATION_FOCUS: MetricsDrilldownFocus = {
  title: 'Reactivation Drilldown',
  subtitle: 'Returning-customer revenue in the selected bucket.',
  movementTypes: ['REACTIVATION'],
  emptyStateMessage: 'No reactivation movements matched this bucket.',
}

export function ReactivationMrrLineChart({ data, height = 350, drilldownScope }: ReactivationMrrLineChartProps) {
  const reportingCurrency = useReportingCurrency()
  const [granularity, setGranularity] = useState<TimeGranularity>('months')
  const [selectedBucket, setSelectedBucket] = useState<MetricsDrilldownBucket | null>(null)
  const chartContainerRef = useRef<HTMLDivElement | null>(null)
  const selection = useChartSelection<AggregatedData>({
    getKey: (value) => `${value.rangeStart}:${value.rangeEnd}:${value.periodLabel}`,
  })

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
              tickFormatter={(value) => formatCurrency(value, reportingCurrency)}
              tick={{ fill: '#71717a', fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={70}
            />
            <Tooltip
              content={<CustomTooltip />}
              wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
            />
            <Line
              type="monotone"
              dataKey="reactivationMrr"
              stroke="#8b5cf6"
              strokeWidth={2.5}
              dot={{ fill: '#8b5cf6', r: 3 }}
              activeDot={{ r: 5, fill: '#8b5cf6' }}
            />
          </LineChart>
        </ResponsiveContainer>

        {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={selection.pinnedData.periodLabel}
            subtitle="Open the returning customers and plans behind this reactivation bucket."
            details={<CustomTooltip data={selection.pinnedData} embedded />}
            actions={[
              {
                label: 'Drill down',
                onClick: () => setSelectedBucket(createBucketFromAggregate(selection.pinnedData!)),
              },
            ]}
            onClose={selection.clearPinned}
          />
        ) : null}
      </div>

      <p className="mt-2 text-center text-xs text-muted-foreground">
        Hover to preview. Click a point to pin it and inspect the customers and plans behind that reactivation.
      </p>

      <MetricsDrilldownDialog
        open={Boolean(selectedBucket && drilldownScope)}
        onClose={() => setSelectedBucket(null)}
        scope={drilldownScope || { scope: 'portfolio' }}
        bucket={selectedBucket}
        metric="mrr"
        focus={REACTIVATION_FOCUS}
      />
    </div>
  )
}
