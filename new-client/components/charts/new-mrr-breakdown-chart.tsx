'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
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
import type { DailySnapshot, MetricsScopeParams } from '@/lib/api'
import { getMonthKey, formatMonth, formatFullMonth } from '@/lib/chart-utils'
import { formatMinorCurrencyAuto, formatMinorCurrencyCompactAuto } from '@/lib/format-money'
import {
  MetricsDrilldownDialog,
  type MetricsDrilldownBucket,
  type MetricsDrilldownFocus,
} from '@/components/dashboard/metrics-drilldown-dialog'
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'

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

interface NewMrrBreakdownChartProps {
  history: DailySnapshot[]
  height?: number
  drilldownScope?: MetricsScopeParams
}

function formatCurrency(value: number): string {
  return formatMinorCurrencyCompactAuto(value)
}

function formatFullCurrency(value: number): string {
  return formatMinorCurrencyAuto(Math.abs(value))
}

interface MonthlyData {
  month: string
  date: string
  rangeStart: string
  rangeEnd: string
  newMrr: number
  previousNewMrr?: number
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

  sortedMonths.forEach((monthKey, index) => {
    const snapshots = monthMap.get(monthKey)!
    const previousSnapshots = index > 0 ? monthMap.get(sortedMonths[index - 1]) || [] : []

    // Use first day of month for consistency with dual chart
    const dateStr = `${monthKey}-01`

    // Sum new MRR for the month
    const newMrr = snapshots.reduce((sum, s) => sum + (s.newMrr || 0), 0)
    const newSubscriptions = snapshots.reduce((sum, s) => sum + (s.newSubscriptions || 0), 0)

    result.push({
      month: formatMonth(dateStr),
      date: dateStr,
      rangeStart: snapshots[0].date,
      rangeEnd: snapshots[snapshots.length - 1].date,
      newMrr,
      previousNewMrr: previousSnapshots.reduce((sum, s) => sum + (s.newMrr || 0), 0),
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
  data?: MonthlyData
  embedded?: boolean
}

function CustomTooltip({ active, payload, label, data, embedded = false }: CustomTooltipProps) {
  const resolvedData = data || payload?.[0]?.payload
  const resolvedLabel = label || data?.date

  if ((!active && !data) || !resolvedData || !resolvedLabel) {
    return null
  }

  return (
    <div className={embedded ? 'space-y-2' : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[220px]'}>
      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
        {formatFullMonth(resolvedData.date)}
      </p>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded bg-emerald-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">New MRR</span>
          </div>
          <span className="text-sm font-semibold text-emerald-600">
            {formatFullCurrency(resolvedData.newMrr)}
          </span>
        </div>

        <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 mt-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">New Subscriptions</span>
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {resolvedData.newSubscriptions}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function createBucketFromMonthly(data: MonthlyData): MetricsDrilldownBucket {
  return {
    label: formatFullMonth(data.date),
    rangeStart: data.rangeStart,
    rangeEnd: data.rangeEnd,
    primaryValue: data.newMrr,
    primaryLabel: 'New MRR',
    previousValue: data.previousNewMrr,
    previousLabel: 'Previous month',
    newMrr: data.newMrr,
    expansionMrr: 0,
    contractionMrr: 0,
    churnedMrr: 0,
    reactivationMrr: 0,
    billingSuspendedMrr: 0,
    billingResumedMrr: 0,
    fxAdjustmentMrr: 0,
  }
}

const NEW_BREAKDOWN_FOCUS: MetricsDrilldownFocus = {
  title: 'New MRR Drilldown',
  subtitle: 'New-customer revenue in the selected month.',
  movementTypes: ['NEW'],
  emptyStateMessage: 'No new-customer movements matched this month.',
}

export function NewMrrBreakdownChart({
  history,
  height = 400,
  drilldownScope,
}: NewMrrBreakdownChartProps) {
  const isDark = useIsDarkMode()
  const [selectedBucket, setSelectedBucket] = useState<MetricsDrilldownBucket | null>(null)
  const chartContainerRef = useRef<HTMLDivElement | null>(null)
  const selection = useChartSelection<MonthlyData>({
    getKey: (value) => `${value.rangeStart}:${value.rangeEnd}:${value.date}`,
  })

  // Aggregate data into monthly buckets
  const filteredData = useMemo(() => aggregateMonthly(history || []), [history])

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

  return (
    <div className="space-y-4">
      <div className="text-sm text-muted-foreground">
        Monthly breakdown of new MRR
      </div>

      <div ref={chartContainerRef} className="relative">
        <ResponsiveContainer width="100%" height={height}>
          <ComposedChart
            data={filteredData}
            margin={{ top: 20, right: 10, left: 0, bottom: 0 }}
            onClick={(state) => selection.handleChartClick(state, filteredData)}
            onMouseMove={(state) => selection.handleChartMouseMove(state, filteredData)}
            onMouseLeave={selection.handleMouseLeave}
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
            <Tooltip
              content={<CustomTooltip />}
              wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
              cursor={{ fill: 'transparent' }}
            />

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

        {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={formatFullMonth(selection.pinnedData.date)}
            subtitle="Open the exact customers and plans behind this month's new MRR."
            details={<CustomTooltip data={selection.pinnedData} embedded />}
            actions={[
              {
                label: 'Drill down',
                onClick: () => setSelectedBucket(createBucketFromMonthly(selection.pinnedData!)),
              },
            ]}
            onClose={selection.clearPinned}
          />
        ) : null}
      </div>

      {/* Legend */}
      <div className="flex items-center justify-center gap-6 text-sm">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-emerald-500" />
          <span className="text-muted-foreground">New MRR</span>
        </div>
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Hover to preview. Click a month to pin it and inspect the customers and plans behind that new MRR.
      </p>

      <MetricsDrilldownDialog
        open={Boolean(selectedBucket && drilldownScope)}
        onClose={() => setSelectedBucket(null)}
        scope={drilldownScope || { scope: 'portfolio' }}
        bucket={selectedBucket}
        metric="mrr"
        focus={NEW_BREAKDOWN_FOCUS}
      />
    </div>
  )
}
