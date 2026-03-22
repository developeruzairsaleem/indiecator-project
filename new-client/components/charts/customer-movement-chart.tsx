'use client'

import { useMemo, useRef, useState } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts'
import type { DailySnapshot, MetricsScopeParams, CustomerPopulationMetric } from '@/lib/api'
import { cn } from '@/lib/utils'
import { type TimeGranularity, getWeekStart, getMonthStart, formatDate, formatFullDate } from '@/lib/chart-utils'
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'
import {
  CustomerPopulationDrilldownDialog,
  type CustomerPopulationBucket,
} from '@/components/dashboard/customer-population-drilldown-dialog'

interface CustomerMovementChartProps {
  data: DailySnapshot[]
  height?: number
  drilldownScope?: MetricsScopeParams
}

interface AggregatedData {
  date: string
  rangeStart: string
  rangeEnd: string
  newCustomers: number
  churnedCustomers: number
  displayChurnedCustomers: number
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
      newCustomers: snapshot.newCustomers || 0,
      churnedCustomers: -(snapshot.churnedCustomers || 0),
      displayChurnedCustomers: snapshot.churnedCustomers || 0,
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
    .map(([key, snapshots]) => ({
      date: key,
      rangeStart: snapshots[0].date,
      rangeEnd: snapshots[snapshots.length - 1].date,
      newCustomers: snapshots.reduce((sum, snapshot) => sum + (snapshot.newCustomers || 0), 0),
      churnedCustomers: -snapshots.reduce((sum, snapshot) => sum + (snapshot.churnedCustomers || 0), 0),
      displayChurnedCustomers: snapshots.reduce((sum, snapshot) => sum + (snapshot.churnedCustomers || 0), 0),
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
  data?: AggregatedData
  embedded?: boolean
}

function CustomTooltip({ active, payload, label, data, embedded = false }: CustomTooltipProps) {
  const resolvedData = data || payload?.[0]?.payload
  const resolvedLabel = label || data?.periodLabel

  if ((!active && !data) || !resolvedData || !resolvedLabel) {
    return null
  }

  const content = (
    <>
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">{resolvedLabel}</p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-green-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">New</span>
          </div>
          <span className="text-sm font-semibold text-green-600">+{resolvedData.newCustomers}</span>
        </div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-red-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Churned</span>
          </div>
          <span className="text-sm font-semibold text-red-600">-{resolvedData.displayChurnedCustomers}</span>
        </div>
        <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-700">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Net</span>
          <span className={cn(
            'text-sm font-bold',
            resolvedData.newCustomers >= resolvedData.displayChurnedCustomers ? 'text-green-600' : 'text-red-600'
          )}>
            {resolvedData.newCustomers - resolvedData.displayChurnedCustomers >= 0 ? '+' : ''}
            {resolvedData.newCustomers - resolvedData.displayChurnedCustomers}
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

function createBucket(data: AggregatedData, metric: CustomerPopulationMetric): CustomerPopulationBucket {
  return {
    label: `${data.periodLabel} · ${metric === 'new_customers' ? 'New Customers' : 'Churned Customers'}`,
    rangeStart: data.rangeStart,
    rangeEnd: data.rangeEnd,
    primaryLabel: metric === 'new_customers' ? 'New Customers' : 'Churned Customers',
    primaryValue: metric === 'new_customers' ? data.newCustomers : data.displayChurnedCustomers,
    primaryFormat: 'count',
  }
}

export function CustomerMovementChart({ data, height = 350, drilldownScope }: CustomerMovementChartProps) {
  const [granularity, setGranularity] = useState<TimeGranularity>('months')
  const [selectedDialog, setSelectedDialog] = useState<{
    metric: CustomerPopulationMetric
    bucket: CustomerPopulationBucket
    title: string
    subtitle: string
  } | null>(null)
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

  const pinnedData = selection.pinnedData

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
          <BarChart
            data={chartData}
            margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
            stackOffset="sign"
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
              tick={{ fill: '#71717a', fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={40}
            />
            <Tooltip content={<CustomTooltip />} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
            <ReferenceLine y={0} stroke="#d4d4d8" strokeWidth={1} />
            <Bar dataKey="newCustomers" stackId="stack" fill="#22c55e" radius={[4, 4, 0, 0]} />
            <Bar dataKey="churnedCustomers" stackId="stack" fill="#ef4444" radius={[0, 0, 4, 4]} />
          </BarChart>
        </ResponsiveContainer>

        {pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={pinnedData.periodLabel}
            subtitle="Open the exact customers gained or lost in this bucket."
            details={<CustomTooltip data={pinnedData} embedded />}
            actions={[
              ...(pinnedData.newCustomers > 0 ? [{
                label: 'New customers',
                onClick: () => setSelectedDialog({
                  metric: 'new_customers',
                  bucket: createBucket(pinnedData, 'new_customers'),
                  title: 'New Customers Drilldown',
                  subtitle: 'Customers first gained in this selected bucket.',
                }),
              }] : []),
              ...(pinnedData.displayChurnedCustomers > 0 ? [{
                label: 'Churned customers',
                onClick: () => setSelectedDialog({
                  metric: 'churned_customers',
                  bucket: createBucket(pinnedData, 'churned_customers'),
                  title: 'Churned Customers Drilldown',
                  subtitle: 'Customers lost to churn in this selected bucket.',
                }),
                variant: 'secondary' as const,
              }] : []),
            ]}
            onClose={selection.clearPinned}
          />
        ) : null}
      </div>

      <p className="mt-2 text-center text-xs text-muted-foreground">
        Hover to preview. Click a bucket to pin it and inspect the customers gained or lost.
      </p>

      {selectedDialog && drilldownScope ? (
        <CustomerPopulationDrilldownDialog
          open
          onClose={() => setSelectedDialog(null)}
          scope={drilldownScope}
          bucket={selectedDialog.bucket}
          metric={selectedDialog.metric}
          title={selectedDialog.title}
          subtitle={selectedDialog.subtitle}
        />
      ) : null}
    </div>
  )
}
