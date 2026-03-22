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
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'
import {
  MovementCountDrilldownDialog,
  type MovementCountDrilldownBucket,
} from '@/components/dashboard/movement-count-drilldown-dialog'
import type { MetricsDrilldownFocus } from '@/components/dashboard/metrics-drilldown-dialog'

interface ContractionSubscriptionsChartProps {
  data: DailySnapshot[]
  height?: number
  isPlanScope?: boolean
  drilldownScope?: MetricsScopeParams
  planId?: string
}

function formatNumber(value: number): string {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
  return value.toString()
}

interface AggregatedData {
  date: string
  rangeStart: string
  rangeEnd: string
  contractionSubscriptions: number
  contractionToSubscriptions: number
  contractionFromSubscriptions: number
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
      rangeStart: snapshot.date,
      rangeEnd: snapshot.date,
      contractionSubscriptions: snapshot.contractionSubscriptions || 0,
      contractionToSubscriptions: snapshot.contractionToSubscriptions || 0,
      contractionFromSubscriptions: snapshot.contractionFromSubscriptions || 0,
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

  return Object.entries(groups)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, snapshots]) => ({
      date: key,
      rangeStart: snapshots[0].date,
      rangeEnd: snapshots[snapshots.length - 1].date,
      contractionSubscriptions: snapshots.reduce((sum, snapshot) => sum + (snapshot.contractionSubscriptions || 0), 0),
      contractionToSubscriptions: snapshots.reduce((sum, snapshot) => sum + (snapshot.contractionToSubscriptions || 0), 0),
      contractionFromSubscriptions: snapshots.reduce((sum, snapshot) => sum + (snapshot.contractionFromSubscriptions || 0), 0),
      contractionMrr: snapshots.reduce((sum, snapshot) => sum + (snapshot.contractionMrr || 0), 0),
      contractionToMrr: snapshots.reduce((sum, snapshot) => sum + (snapshot.contractionToMrr || 0), 0),
      contractionFromMrr: snapshots.reduce((sum, snapshot) => sum + (snapshot.contractionFromMrr || 0), 0),
      periodLabel: formatFullDate(key, granularity),
    }))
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

  const content = (
    <>
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
          {resolvedData.periodLabel}
        </p>
      </div>

      {isPlanScope ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm bg-blue-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Downgraded to this plan</span>
            </div>
            <span className="text-sm font-semibold text-blue-600">{resolvedData.contractionToSubscriptions}</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm bg-red-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Downgraded from this plan</span>
            </div>
            <span className="text-sm font-semibold text-red-600">{resolvedData.contractionFromSubscriptions}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-zinc-200 pt-2 dark:border-zinc-700">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">MRR In</div>
              <div className="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">{formatMinorCurrency(resolvedData.contractionToMrr, reportingCurrency)}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">MRR Out</div>
              <div className="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">{formatMinorCurrency(resolvedData.contractionFromMrr, reportingCurrency)}</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm bg-orange-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Contraction Subscriptions</span>
            </div>
            <span className="text-sm font-semibold text-orange-600">{resolvedData.contractionSubscriptions}</span>
          </div>
          <div className="flex items-center justify-between border-t border-zinc-200 pt-2 dark:border-zinc-700">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">Contraction MRR</span>
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">{formatMinorCurrency(resolvedData.contractionMrr, reportingCurrency)}</span>
          </div>
        </div>
      )}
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

const CONTRACTION_FOCUS: MetricsDrilldownFocus = {
  title: 'Contraction Subscription Drilldown',
  subtitle: 'Actual contraction movements inside this bucket.',
  movementTypes: ['CONTRACTION'],
  emptyStateMessage: 'No contraction movements matched this bucket.',
}

export function ContractionSubscriptionsChart({
  data,
  height = 350,
  isPlanScope = false,
  drilldownScope,
  planId,
}: ContractionSubscriptionsChartProps) {
  const [granularity, setGranularity] = useState<TimeGranularity>('months')
  const [selectedDialog, setSelectedDialog] = useState<{
    bucket: MovementCountDrilldownBucket
    focus: MetricsDrilldownFocus
  } | null>(null)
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

  const pinnedData = selection.pinnedData

  const openDirectionalDialog = (direction: 'to' | 'from') => {
    if (!pinnedData || !planId) return
    setSelectedDialog({
      bucket: {
        label: `${pinnedData.periodLabel} · ${direction === 'to' ? 'Downgrades In' : 'Downgrades Out'}`,
        rangeStart: pinnedData.rangeStart,
        rangeEnd: pinnedData.rangeEnd,
        stats: [
          {
            label: direction === 'to' ? 'Downgrades In' : 'Downgrades Out',
            value: direction === 'to' ? pinnedData.contractionToSubscriptions : pinnedData.contractionFromSubscriptions,
            format: 'count',
            tone: direction === 'to' ? 'text-blue-600' : 'text-red-600',
          },
          {
            label: direction === 'to' ? 'MRR In' : 'MRR Out',
            value: direction === 'to' ? pinnedData.contractionToMrr : pinnedData.contractionFromMrr,
            format: 'currency',
            tone: direction === 'to' ? 'text-blue-600' : 'text-red-600',
          },
        ],
      },
      focus: {
        title: direction === 'to' ? 'Downgrades Into This Plan' : 'Downgrades Out Of This Plan',
        subtitle: direction === 'to'
          ? 'Customers who downgraded into this plan in the selected bucket.'
          : 'Customers who downgraded away from this plan in the selected bucket.',
        movementTypes: ['CONTRACTION'],
        planId,
        planDirection: direction,
        emptyStateMessage: direction === 'to'
          ? 'No downgrades into this plan matched this bucket.'
          : 'No downgrades away from this plan matched this bucket.',
      },
    })
  }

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
            <Tooltip content={<CustomTooltip isPlanScope={isPlanScope} />} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
            {isPlanScope ? (
              <>
                <Line type="monotone" dataKey="contractionToSubscriptions" stroke="#3b82f6" strokeWidth={2.5} dot={{ fill: '#3b82f6', r: 3 }} activeDot={{ r: 5, fill: '#3b82f6' }} name="Downgraded to this plan" />
                <Line type="monotone" dataKey="contractionFromSubscriptions" stroke="#ef4444" strokeWidth={2.5} dot={{ fill: '#ef4444', r: 3 }} activeDot={{ r: 5, fill: '#ef4444' }} name="Downgraded from this plan" />
                <Legend />
              </>
            ) : (
              <Line type="monotone" dataKey="contractionSubscriptions" stroke="#f97316" strokeWidth={2.5} dot={{ fill: '#f97316', r: 3 }} activeDot={{ r: 5, fill: '#f97316' }} />
            )}
          </LineChart>
        </ResponsiveContainer>

        {pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={pinnedData.periodLabel}
            subtitle={isPlanScope ? 'Inspect which customers downgraded into or away from this plan.' : 'Inspect which customers downgraded in this bucket.'}
            details={<CustomTooltip data={pinnedData} embedded isPlanScope={isPlanScope} />}
            actions={isPlanScope && planId ? [
              ...(pinnedData.contractionToSubscriptions > 0 ? [{ label: 'Downgraded to this plan', onClick: () => openDirectionalDialog('to') }] : []),
              ...(pinnedData.contractionFromSubscriptions > 0 ? [{ label: 'Downgraded from this plan', onClick: () => openDirectionalDialog('from'), variant: 'secondary' as const }] : []),
            ] : [
              {
                label: 'Drill down',
                onClick: () => setSelectedDialog({
                  bucket: {
                    label: pinnedData.periodLabel,
                    rangeStart: pinnedData.rangeStart,
                    rangeEnd: pinnedData.rangeEnd,
                    stats: [
                      { label: 'Contraction Subscriptions', value: pinnedData.contractionSubscriptions, format: 'count', tone: 'text-orange-600' },
                      { label: 'Contraction MRR', value: pinnedData.contractionMrr, format: 'currency', tone: 'text-orange-600' },
                    ],
                  },
                  focus: CONTRACTION_FOCUS,
                }),
              },
            ]}
            onClose={selection.clearPinned}
          />
        ) : null}
      </div>

      {selectedDialog && drilldownScope ? (
        <MovementCountDrilldownDialog
          open
          onClose={() => setSelectedDialog(null)}
          scope={drilldownScope}
          bucket={selectedDialog.bucket}
          focus={selectedDialog.focus}
        />
      ) : null}
    </div>
  )
}
