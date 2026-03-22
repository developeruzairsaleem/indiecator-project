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
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'
import {
  MovementCountDrilldownDialog,
  type MovementCountDrilldownBucket,
} from '@/components/dashboard/movement-count-drilldown-dialog'
import type { MetricsDrilldownFocus } from '@/components/dashboard/metrics-drilldown-dialog'

interface ReactivationSubscriptionsChartProps {
  data: DailySnapshot[]
  height?: number
  drilldownScope?: MetricsScopeParams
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
  rangeStart: string
  rangeEnd: string
  reactivationSubscriptions: number
  previousReactivationSubscriptions: number
  reactivationMrr: number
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
      reactivationSubscriptions: snapshot.reactivationSubscriptions || 0,
      previousReactivationSubscriptions: index > 0 ? sorted[index - 1].reactivationSubscriptions || 0 : 0,
      reactivationMrr: snapshot.reactivationMrr || 0,
      periodLabel: formatFullDate(snapshot.date, 'days'),
    }))
  }

  const groups: { [key: string]: DailySnapshot[] } = {}
  for (const snapshot of sorted) {
    const date = new Date(snapshot.date)
    const key = granularity === 'weeks' ? getWeekStart(date) : getMonthStart(date)
    if (!groups[key]) {
      groups[key] = []
    }
    groups[key].push(snapshot)
  }

  return Object.entries(groups)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, snapshots], index, entries) => {
      const previousSnapshots = index > 0 ? entries[index - 1][1] : []
      return {
        date: key,
        rangeStart: snapshots[0].date,
        rangeEnd: snapshots[snapshots.length - 1].date,
        reactivationSubscriptions: snapshots.reduce((sum, snapshot) => sum + (snapshot.reactivationSubscriptions || 0), 0),
        previousReactivationSubscriptions: previousSnapshots.reduce((sum, snapshot) => sum + (snapshot.reactivationSubscriptions || 0), 0),
        reactivationMrr: snapshots.reduce((sum, snapshot) => sum + (snapshot.reactivationMrr || 0), 0),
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

  const content = (
    <>
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
          {resolvedLabel}
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-cyan-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Reactivated Subscriptions</span>
          </div>
          <span className="text-sm font-semibold text-cyan-600">
            {resolvedData.reactivationSubscriptions}
          </span>
        </div>
        <div className="flex items-center justify-between border-t border-zinc-200 pt-2 dark:border-zinc-700">
          <span className="text-xs text-zinc-500 dark:text-zinc-400">Reactivation MRR</span>
          <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
            {formatMinorCurrency(resolvedData.reactivationMrr, reportingCurrency)}
          </span>
        </div>
      </div>
    </>
  )

  if (embedded) {
    return <div className="space-y-2">{content}</div>
  }

  return (
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[220px]">
      {content}
    </div>
  )
}

function createBucket(data: AggregatedData): MovementCountDrilldownBucket {
  return {
    label: data.periodLabel,
    rangeStart: data.rangeStart,
    rangeEnd: data.rangeEnd,
    stats: [
      { label: 'Reactivated Subscriptions', value: data.reactivationSubscriptions, format: 'count', tone: 'text-cyan-600' },
      { label: 'Previous Bucket', value: data.previousReactivationSubscriptions, format: 'count' },
      { label: 'Reactivation MRR', value: data.reactivationMrr, format: 'currency', tone: 'text-violet-600' },
    ],
  }
}

const REACTIVATION_SUBSCRIPTIONS_FOCUS: MetricsDrilldownFocus = {
  title: 'Reactivated Subscriptions Drilldown',
  subtitle: 'Actual reactivation events that landed in this bucket.',
  movementTypes: ['REACTIVATION'],
  emptyStateMessage: 'No reactivation movements matched this bucket.',
}

export function ReactivationSubscriptionsChart({ data, height = 350, drilldownScope }: ReactivationSubscriptionsChartProps) {
  const [granularity, setGranularity] = useState<TimeGranularity>('months')
  const [selectedBucket, setSelectedBucket] = useState<MovementCountDrilldownBucket | null>(null)
  const chartContainerRef = useRef<HTMLDivElement | null>(null)
  const selection = useChartSelection<AggregatedData>({
    getKey: (value) => `${value.rangeStart}:${value.rangeEnd}:${value.periodLabel}`,
  })

  const chartData = useMemo(() => aggregateData(data, granularity), [data, granularity])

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
                'px-3 py-1.5 text-xs font-medium rounded-md transition-colors',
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
              tickFormatter={formatNumber}
              tick={{ fill: '#71717a', fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={70}
            />
            <Tooltip content={<CustomTooltip />} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
            <Line
              type="monotone"
              dataKey="reactivationSubscriptions"
              stroke="#06b6d4"
              strokeWidth={2.5}
              dot={{ fill: '#06b6d4', r: 3 }}
              activeDot={{ r: 5, fill: '#06b6d4' }}
            />
          </LineChart>
        </ResponsiveContainer>

        {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={selection.pinnedData.periodLabel}
            subtitle="Open the exact customers and plans behind these reactivations."
            details={<CustomTooltip data={selection.pinnedData} embedded />}
            actions={[
              {
                label: 'Drill down',
                onClick: () => setSelectedBucket(createBucket(selection.pinnedData!)),
              },
            ]}
            onClose={selection.clearPinned}
          />
        ) : null}
      </div>

      <p className="mt-2 text-center text-xs text-muted-foreground">
        Hover to preview. Click a point to pin it and inspect the subscriptions behind that reactivation bucket.
      </p>

      <MovementCountDrilldownDialog
        open={Boolean(selectedBucket && drilldownScope)}
        onClose={() => setSelectedBucket(null)}
        scope={drilldownScope || { scope: 'portfolio' }}
        bucket={selectedBucket}
        focus={REACTIVATION_SUBSCRIPTIONS_FOCUS}
      />
    </div>
  )
}
