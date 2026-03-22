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

interface ExpansionSubscriptionsChartProps {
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
  expansionSubscriptions: number
  expansionToSubscriptions: number
  expansionFromSubscriptions: number
  expansionMrr: number
  expansionToMrr: number
  expansionFromMrr: number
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
      expansionSubscriptions: snapshot.expansionSubscriptions || 0,
      expansionToSubscriptions: snapshot.expansionToSubscriptions || 0,
      expansionFromSubscriptions: snapshot.expansionFromSubscriptions || 0,
      expansionMrr: snapshot.expansionMrr || 0,
      expansionToMrr: snapshot.expansionToMrr || 0,
      expansionFromMrr: snapshot.expansionFromMrr || 0,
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
      expansionSubscriptions: snapshots.reduce((sum, snapshot) => sum + (snapshot.expansionSubscriptions || 0), 0),
      expansionToSubscriptions: snapshots.reduce((sum, snapshot) => sum + (snapshot.expansionToSubscriptions || 0), 0),
      expansionFromSubscriptions: snapshots.reduce((sum, snapshot) => sum + (snapshot.expansionFromSubscriptions || 0), 0),
      expansionMrr: snapshots.reduce((sum, snapshot) => sum + (snapshot.expansionMrr || 0), 0),
      expansionToMrr: snapshots.reduce((sum, snapshot) => sum + (snapshot.expansionToMrr || 0), 0),
      expansionFromMrr: snapshots.reduce((sum, snapshot) => sum + (snapshot.expansionFromMrr || 0), 0),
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
              <div className="w-3 h-3 rounded-sm bg-emerald-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Upgraded to this plan</span>
            </div>
            <span className="text-sm font-semibold text-emerald-600">{resolvedData.expansionToSubscriptions}</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm bg-orange-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Upgraded from this plan</span>
            </div>
            <span className="text-sm font-semibold text-orange-600">{resolvedData.expansionFromSubscriptions}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-zinc-200 pt-2 dark:border-zinc-700">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">MRR In</div>
              <div className="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">{formatMinorCurrency(resolvedData.expansionToMrr, reportingCurrency)}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">MRR Out</div>
              <div className="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">{formatMinorCurrency(resolvedData.expansionFromMrr, reportingCurrency)}</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm bg-blue-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Expansion Subscriptions</span>
            </div>
            <span className="text-sm font-semibold text-blue-600">{resolvedData.expansionSubscriptions}</span>
          </div>
          <div className="flex items-center justify-between border-t border-zinc-200 pt-2 dark:border-zinc-700">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">Expansion MRR</span>
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">{formatMinorCurrency(resolvedData.expansionMrr, reportingCurrency)}</span>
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

const EXPANSION_FOCUS: MetricsDrilldownFocus = {
  title: 'Expansion Subscription Drilldown',
  subtitle: 'Actual expansion movements inside this bucket.',
  movementTypes: ['EXPANSION'],
  emptyStateMessage: 'No expansion movements matched this bucket.',
}

const EXPANSION_TO_PLAN_TITLE = 'Upgrades Into This Plan'
const EXPANSION_FROM_PLAN_TITLE = 'Upgrades Out Of This Plan'

export function ExpansionSubscriptionsChart({
  data,
  height = 350,
  isPlanScope = false,
  drilldownScope,
  planId,
}: ExpansionSubscriptionsChartProps) {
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
        label: `${pinnedData.periodLabel} · ${direction === 'to' ? 'Upgrades In' : 'Upgrades Out'}`,
        rangeStart: pinnedData.rangeStart,
        rangeEnd: pinnedData.rangeEnd,
        stats: [
          {
            label: direction === 'to' ? 'Upgrades In' : 'Upgrades Out',
            value: direction === 'to' ? pinnedData.expansionToSubscriptions : pinnedData.expansionFromSubscriptions,
            format: 'count',
            tone: direction === 'to' ? 'text-emerald-600' : 'text-orange-600',
          },
          {
            label: direction === 'to' ? 'MRR In' : 'MRR Out',
            value: direction === 'to' ? pinnedData.expansionToMrr : pinnedData.expansionFromMrr,
            format: 'currency',
            tone: direction === 'to' ? 'text-emerald-600' : 'text-orange-600',
          },
        ],
      },
      focus: {
        title: direction === 'to' ? EXPANSION_TO_PLAN_TITLE : EXPANSION_FROM_PLAN_TITLE,
        subtitle: direction === 'to'
          ? 'Customers who upgraded into this plan in the selected bucket.'
          : 'Customers who upgraded away from this plan in the selected bucket.',
        movementTypes: ['EXPANSION'],
        planId,
        planDirection: direction,
        emptyStateMessage: direction === 'to'
          ? 'No upgrades into this plan matched this bucket.'
          : 'No upgrades away from this plan matched this bucket.',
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
                <Line type="monotone" dataKey="expansionToSubscriptions" stroke="#10b981" strokeWidth={2.5} dot={{ fill: '#10b981', r: 3 }} activeDot={{ r: 5, fill: '#10b981' }} name="Upgraded to this plan" />
                <Line type="monotone" dataKey="expansionFromSubscriptions" stroke="#f97316" strokeWidth={2.5} dot={{ fill: '#f97316', r: 3 }} activeDot={{ r: 5, fill: '#f97316' }} name="Upgraded from this plan" />
                <Legend />
              </>
            ) : (
              <Line type="monotone" dataKey="expansionSubscriptions" stroke="#3b82f6" strokeWidth={2.5} dot={{ fill: '#3b82f6', r: 3 }} activeDot={{ r: 5, fill: '#3b82f6' }} />
            )}
          </LineChart>
        </ResponsiveContainer>

        {pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={pinnedData.periodLabel}
            subtitle={isPlanScope ? 'Inspect which customers upgraded into or away from this plan.' : 'Inspect which customers upgraded in this bucket.'}
            details={<CustomTooltip data={pinnedData} embedded isPlanScope={isPlanScope} />}
            actions={isPlanScope && planId ? [
              ...(pinnedData.expansionToSubscriptions > 0 ? [{ label: 'Upgraded to this plan', onClick: () => openDirectionalDialog('to') }] : []),
              ...(pinnedData.expansionFromSubscriptions > 0 ? [{ label: 'Upgraded from this plan', onClick: () => openDirectionalDialog('from'), variant: 'secondary' as const }] : []),
            ] : [
              {
                label: 'Drill down',
                onClick: () => setSelectedDialog({
                  bucket: {
                    label: pinnedData.periodLabel,
                    rangeStart: pinnedData.rangeStart,
                    rangeEnd: pinnedData.rangeEnd,
                    stats: [
                      { label: 'Expansion Subscriptions', value: pinnedData.expansionSubscriptions, format: 'count', tone: 'text-blue-600' },
                      { label: 'Expansion MRR', value: pinnedData.expansionMrr, format: 'currency', tone: 'text-blue-600' },
                    ],
                  },
                  focus: EXPANSION_FOCUS,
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
