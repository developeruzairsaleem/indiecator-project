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
import { getStartingMrrForSnapshot } from '@/lib/mrr-math'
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

interface ChurnRateLineChartProps {
  data: DailySnapshot[]
  height?: number
  drilldownScope?: MetricsScopeParams
}

interface AggregatedData {
  date: string
  bucketStart: string
  bucketEnd: string
  cumulativeMrrChurnRate: number
  startingMrr: number
  cumulativeChurnedMrr: number
  cumulativeChurnedSubscriptions: number
  bucketChurnedMrr: number
  bucketChurnedSubscriptions: number
  periodLabel: string
}

function aggregateData(data: DailySnapshot[], granularity: TimeGranularity): AggregatedData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  const periodStart = sorted[0]?.date
  const periodStartingMrr = getStartingMrrForSnapshot(sorted[0])

  if (!periodStart) {
    return []
  }

  if (granularity === 'days') {
    let cumulativeChurnedMrr = 0
    let cumulativeChurnedSubscriptions = 0

    return sorted.map((snapshot) => {
      cumulativeChurnedMrr += snapshot.churnedMrr || 0
      cumulativeChurnedSubscriptions += snapshot.churnedSubscriptions || 0

      return {
        date: snapshot.date,
        bucketStart: snapshot.date,
        bucketEnd: snapshot.date,
        cumulativeMrrChurnRate: periodStartingMrr > 0 ? (cumulativeChurnedMrr / periodStartingMrr) * 100 : 0,
        startingMrr: periodStartingMrr,
        cumulativeChurnedMrr,
        cumulativeChurnedSubscriptions,
        bucketChurnedMrr: snapshot.churnedMrr || 0,
        bucketChurnedSubscriptions: snapshot.churnedSubscriptions || 0,
        periodLabel: formatFullDate(snapshot.date, 'days'),
      }
    })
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

  let cumulativeChurnedMrr = 0
  let cumulativeChurnedSubscriptions = 0

  return Object.entries(groups)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, snapshots]) => {
      const bucketChurnedMrr = snapshots.reduce((sum, snapshot) => sum + (snapshot.churnedMrr || 0), 0)
      const bucketChurnedSubscriptions = snapshots.reduce((sum, snapshot) => sum + (snapshot.churnedSubscriptions || 0), 0)
      cumulativeChurnedMrr += bucketChurnedMrr
      cumulativeChurnedSubscriptions += bucketChurnedSubscriptions

      return {
        date: key,
        bucketStart: snapshots[0].date,
        bucketEnd: snapshots[snapshots.length - 1].date,
        cumulativeMrrChurnRate: periodStartingMrr > 0 ? (cumulativeChurnedMrr / periodStartingMrr) * 100 : 0,
        startingMrr: periodStartingMrr,
        cumulativeChurnedMrr,
        cumulativeChurnedSubscriptions,
        bucketChurnedMrr,
        bucketChurnedSubscriptions,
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
            <div className="w-3 h-3 rounded-sm bg-orange-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Cumulative Gross MRR Churn Rate</span>
          </div>
          <span className="text-sm font-semibold text-orange-600">
            {resolvedData.cumulativeMrrChurnRate.toFixed(2)}%
          </span>
        </div>
        <p className="text-[11px] leading-5 text-zinc-500 dark:text-zinc-400">
          Cumulative churn since the start of the selected range, divided by the starting MRR of that selected range.
        </p>
        <div className="grid grid-cols-2 gap-3 border-t border-zinc-200 pt-2 dark:border-zinc-700">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Starting MRR</div>
            <div className="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {formatMinorCurrency(resolvedData.startingMrr, reportingCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Churned MRR to Date</div>
            <div className="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {formatMinorCurrency(resolvedData.cumulativeChurnedMrr, reportingCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Bucket Churned MRR</div>
            <div className="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {formatMinorCurrency(resolvedData.bucketChurnedMrr, reportingCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Bucket Churned Subs</div>
            <div className="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {resolvedData.bucketChurnedSubscriptions.toLocaleString()}
            </div>
          </div>
        </div>
      </div>
    </>
  )

  if (embedded) {
    return <div className="space-y-2">{content}</div>
  }

  return (
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[240px]">
      {content}
    </div>
  )
}

function createBucket(data: AggregatedData): MovementCountDrilldownBucket {
  return {
    label: data.periodLabel,
    rangeStart: data.bucketStart,
    rangeEnd: data.bucketEnd,
    stats: [
      { label: 'Cumulative Gross MRR Churn Rate', value: data.cumulativeMrrChurnRate, format: 'percent', tone: 'text-orange-600' },
      { label: 'Starting MRR', value: data.startingMrr, format: 'currency' },
      { label: 'Churned MRR in Bucket', value: data.bucketChurnedMrr, format: 'currency', tone: 'text-red-600' },
      { label: 'Churned Subs in Bucket', value: data.bucketChurnedSubscriptions, format: 'count' },
    ],
  }
}

const CHURN_RATE_FOCUS: MetricsDrilldownFocus = {
  title: 'Cumulative Churn Rate Drilldown',
  subtitle: 'Churn rows in this bucket, while the rate stays cumulative from the selected range start.',
  movementTypes: ['CHURN'],
  emptyStateMessage: 'No churn movements matched this bucket.',
}

export function ChurnRateLineChart({ data, height = 350, drilldownScope }: ChurnRateLineChartProps) {
  const [granularity, setGranularity] = useState<TimeGranularity>('months')
  const [selectedBucket, setSelectedBucket] = useState<MovementCountDrilldownBucket | null>(null)
  const chartContainerRef = useRef<HTMLDivElement | null>(null)
  const selection = useChartSelection<AggregatedData>({
    getKey: (value) => `${value.bucketStart}:${value.bucketEnd}:${value.periodLabel}`,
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
              tickFormatter={(value) => `${value.toFixed(1)}%`}
              tick={{ fill: '#71717a', fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={55}
            />
            <Tooltip content={<CustomTooltip />} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
            <Line
              type="monotone"
              dataKey="cumulativeMrrChurnRate"
              stroke="#f97316"
              strokeWidth={2.5}
              dot={{ fill: '#f97316', r: 3 }}
              activeDot={{ r: 5, fill: '#f97316' }}
            />
          </LineChart>
        </ResponsiveContainer>

        {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={selection.pinnedData.periodLabel}
            subtitle="Open the churn rows for this bucket while keeping the point's rate cumulative from the selected-range start."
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
        Hover to preview. Click a point to pin it and inspect cumulative churn from the start of the selected range through that point.
      </p>

      <MovementCountDrilldownDialog
        open={Boolean(selectedBucket && drilldownScope)}
        onClose={() => setSelectedBucket(null)}
        scope={drilldownScope || { scope: 'portfolio' }}
        bucket={selectedBucket}
        focus={CHURN_RATE_FOCUS}
      />
    </div>
  )
}
