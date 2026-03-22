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
  Legend,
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

interface ExpansionMrrLineChartProps {
  data: DailySnapshot[]
  height?: number
  isPlanScope?: boolean
  drilldownScope?: MetricsScopeParams
  planId?: string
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
  expansionMrr: number
  expansionToMrr: number
  expansionFromMrr: number
  previousExpansionMrr?: number
  previousExpansionToMrr?: number
  previousExpansionFromMrr?: number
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
      expansionMrr: snapshot.expansionMrr || 0,
      expansionToMrr: snapshot.expansionToMrr || 0,
      expansionFromMrr: snapshot.expansionFromMrr || 0,
      previousExpansionMrr: index > 0 ? sorted[index - 1].expansionMrr || 0 : 0,
      previousExpansionToMrr: index > 0 ? sorted[index - 1].expansionToMrr || 0 : 0,
      previousExpansionFromMrr: index > 0 ? sorted[index - 1].expansionFromMrr || 0 : 0,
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

  return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b)).map(([key, snapshots], index, arr) => {
    const previousSnapshots = index > 0 ? arr[index - 1][1] : []
    return {
      date: key,
      rangeStart: snapshots[0].date,
      rangeEnd: snapshots[snapshots.length - 1].date,
      expansionMrr: snapshots.reduce((sum, s) => sum + (s.expansionMrr || 0), 0),
      expansionToMrr: snapshots.reduce((sum, s) => sum + (s.expansionToMrr || 0), 0),
      expansionFromMrr: snapshots.reduce((sum, s) => sum + (s.expansionFromMrr || 0), 0),
      previousExpansionMrr: previousSnapshots.reduce((sum, s) => sum + (s.expansionMrr || 0), 0),
      previousExpansionToMrr: previousSnapshots.reduce((sum, s) => sum + (s.expansionToMrr || 0), 0),
      previousExpansionFromMrr: previousSnapshots.reduce((sum, s) => sum + (s.expansionFromMrr || 0), 0),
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
  isPlanScope?: boolean
  data?: AggregatedData
  embedded?: boolean
}

function CustomTooltip({ active, payload, label, isPlanScope, data, embedded = false }: CustomTooltipProps) {
  const reportingCurrency = useReportingCurrency()
  const resolvedData = data || payload?.[0]?.payload
  const resolvedLabel = label || data?.periodLabel
  if ((!active && !data) || !resolvedData || !resolvedLabel) return null

  return (
    <div className={embedded ? 'space-y-2' : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[200px]'}>
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
          {resolvedLabel}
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
              {formatFullCurrency(resolvedData.expansionToMrr, reportingCurrency)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm bg-orange-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Upgraded from this plan</span>
            </div>
            <span className="text-sm font-semibold text-orange-600">
              {formatFullCurrency(resolvedData.expansionFromMrr, reportingCurrency)}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-emerald-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Expansion MRR</span>
          </div>
          <span className="text-sm font-semibold text-emerald-600">
              {formatFullCurrency(resolvedData.expansionMrr, reportingCurrency)}
          </span>
        </div>
      )}
    </div>
  )
}

function createBucketFromAggregate(data: AggregatedData, metric: 'expansion' | 'expansionTo' | 'expansionFrom'): MetricsDrilldownBucket {
  const value =
    metric === 'expansion'
      ? data.expansionMrr
      : metric === 'expansionTo'
        ? data.expansionToMrr
        : data.expansionFromMrr
  const previousValue =
    metric === 'expansion'
      ? data.previousExpansionMrr
      : metric === 'expansionTo'
        ? data.previousExpansionToMrr
        : data.previousExpansionFromMrr

  return {
    label: data.periodLabel,
    rangeStart: data.rangeStart,
    rangeEnd: data.rangeEnd,
    primaryValue: value,
    primaryLabel:
      metric === 'expansion'
        ? 'Expansion MRR'
        : metric === 'expansionTo'
          ? 'Upgraded to this plan'
          : 'Upgraded from this plan',
    previousValue,
    previousLabel: 'Previous bucket',
    newMrr: 0,
    expansionMrr: metric === 'expansion' ? value : 0,
    expansionToMrr: metric === 'expansionTo' ? value : 0,
    expansionFromMrr: metric === 'expansionFrom' ? value : 0,
    contractionMrr: 0,
    contractionToMrr: 0,
    contractionFromMrr: 0,
    churnedMrr: 0,
    reactivationMrr: 0,
    billingSuspendedMrr: 0,
    billingResumedMrr: 0,
    fxAdjustmentMrr: 0,
  }
}

const EXPANSION_FOCUS: MetricsDrilldownFocus = {
  title: 'Expansion Drilldown',
  subtitle: 'Net upgrade revenue in the selected bucket.',
  movementTypes: ['EXPANSION'],
  emptyStateMessage: 'No expansion movements matched this bucket.',
}

function buildPlanExpansionFocus(planId: string, direction: 'to' | 'from'): MetricsDrilldownFocus {
  return {
    title: direction === 'to' ? 'Upgrade-in Drilldown' : 'Upgrade-out Drilldown',
    subtitle:
      direction === 'to'
        ? 'Customers who upgraded into this plan in the selected bucket.'
        : 'Customers who upgraded away from this plan in the selected bucket.',
    movementTypes: ['EXPANSION'],
    planId,
    planDirection: direction,
    emptyStateMessage:
      direction === 'to'
        ? 'No upgrades into this plan matched this bucket.'
        : 'No upgrades away from this plan matched this bucket.',
  }
}

export function ExpansionMrrLineChart({
  data,
  height = 350,
  isPlanScope = false,
  drilldownScope,
  planId,
}: ExpansionMrrLineChartProps) {
  const reportingCurrency = useReportingCurrency()
  const [granularity, setGranularity] = useState<TimeGranularity>('months')
  const [selectedBucket, setSelectedBucket] = useState<MetricsDrilldownBucket | null>(null)
  const [selectedFocus, setSelectedFocus] = useState<MetricsDrilldownFocus | null>(null)
  const chartContainerRef = useRef<HTMLDivElement | null>(null)
  const selection = useChartSelection<AggregatedData>({
    getKey: (value) => `${value.rangeStart}:${value.rangeEnd}:${value.periodLabel}`,
  })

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

      <div ref={chartContainerRef} className="relative">
        <ResponsiveContainer width="100%" height={height}>
          <LineChart
            data={chartData}
            margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
            onClick={(state) => selection.handleChartClick(state, chartData)}
            onMouseMove={(state) => selection.handleChartMouseMove(state, chartData)}
            onMouseLeave={selection.handleMouseLeave}
          >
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
            <Tooltip
              content={<CustomTooltip isPlanScope={isPlanScope} />}
              wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
            />
            {isPlanScope ? (
              <>
                <Line type="monotone" dataKey="expansionToMrr" stroke="#10b981" strokeWidth={2.5} dot={{ fill: '#10b981', r: 3 }} activeDot={{ r: 5, fill: '#10b981' }} name="Upgraded to this plan" />
                <Line type="monotone" dataKey="expansionFromMrr" stroke="#f97316" strokeWidth={2.5} dot={{ fill: '#f97316', r: 3 }} activeDot={{ r: 5, fill: '#f97316' }} name="Upgraded from this plan" />
                <Legend />
              </>
            ) : (
              <Line type="monotone" dataKey="expansionMrr" stroke="#10b981" strokeWidth={2.5} dot={{ fill: '#10b981', r: 3 }} activeDot={{ r: 5, fill: '#10b981' }} />
            )}
          </LineChart>
        </ResponsiveContainer>

        {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={selection.pinnedData.periodLabel}
            subtitle={
              isPlanScope && planId
                ? 'Choose whether to inspect upgrades into this plan or away from it.'
                : 'Open the exact upgrade movements behind this bucket.'
            }
            details={<CustomTooltip data={selection.pinnedData} isPlanScope={isPlanScope} embedded />}
            actions={
              isPlanScope && planId
                ? [
                    {
                      label: 'Drill down: To this plan',
                      onClick: () => {
                        setSelectedFocus(buildPlanExpansionFocus(planId, 'to'))
                        setSelectedBucket(createBucketFromAggregate(selection.pinnedData!, 'expansionTo'))
                      },
                    },
                    {
                      label: 'Drill down: From this plan',
                      onClick: () => {
                        setSelectedFocus(buildPlanExpansionFocus(planId, 'from'))
                        setSelectedBucket(createBucketFromAggregate(selection.pinnedData!, 'expansionFrom'))
                      },
                      variant: 'secondary',
                    },
                  ]
                : [
                    {
                      label: 'Drill down',
                      onClick: () => {
                        setSelectedFocus(EXPANSION_FOCUS)
                        setSelectedBucket(createBucketFromAggregate(selection.pinnedData!, 'expansion'))
                      },
                    },
                  ]
            }
            onClose={selection.clearPinned}
          />
        ) : null}
      </div>

      <p className="mt-2 text-center text-xs text-muted-foreground">
        Hover to preview. Click a point to pin it and inspect the upgrade movements behind that expansion bucket.
      </p>

      <MetricsDrilldownDialog
        open={Boolean(selectedBucket && drilldownScope)}
        onClose={() => {
          setSelectedBucket(null)
          setSelectedFocus(null)
        }}
        scope={drilldownScope || { scope: 'portfolio' }}
        bucket={selectedBucket}
        metric="mrr"
        focus={selectedFocus}
      />
    </div>
  )
}
