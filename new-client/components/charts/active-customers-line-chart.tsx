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
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'
import {
  CustomerPopulationDrilldownDialog,
  type CustomerPopulationBucket,
} from '@/components/dashboard/customer-population-drilldown-dialog'

interface ActiveCustomersLineChartProps {
  data: DailySnapshot[]
  height?: number
  drilldownScope?: MetricsScopeParams
}

interface AggregatedData {
  date: string
  rangeStart: string
  rangeEnd: string
  activeCustomers: number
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
      activeCustomers: snapshot.activeCustomers || 0,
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
    .map(([key, snapshots]) => {
      const lastSnapshot = snapshots[snapshots.length - 1]
      return {
        date: key,
        rangeStart: snapshots[0].date,
        rangeEnd: lastSnapshot.date,
        activeCustomers: lastSnapshot.activeCustomers || 0,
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
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm bg-blue-500" />
          <span className="text-sm text-zinc-600 dark:text-zinc-400">Active Customers</span>
        </div>
        <span className="text-sm font-semibold text-blue-600">{resolvedData.activeCustomers.toLocaleString()}</span>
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

function createBucket(data: AggregatedData): CustomerPopulationBucket {
  return {
    label: data.periodLabel,
    rangeStart: data.rangeStart,
    rangeEnd: data.rangeEnd,
    primaryLabel: 'Active Customers',
    primaryValue: data.activeCustomers,
    primaryFormat: 'count',
  }
}

export function ActiveCustomersLineChart({ data, height = 350, drilldownScope }: ActiveCustomersLineChartProps) {
  const [granularity, setGranularity] = useState<TimeGranularity>('months')
  const [selectedBucket, setSelectedBucket] = useState<CustomerPopulationBucket | null>(null)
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
              tickFormatter={(value) => value.toLocaleString()}
              tick={{ fill: '#71717a', fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={55}
            />
            <Tooltip content={<CustomTooltip />} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
            <Line
              type="monotone"
              dataKey="activeCustomers"
              stroke="#3b82f6"
              strokeWidth={2.5}
              dot={{ fill: '#3b82f6', r: 3 }}
              activeDot={{ r: 5, fill: '#3b82f6' }}
            />
          </LineChart>
        </ResponsiveContainer>

        {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={selection.pinnedData.periodLabel}
            subtitle="Open the actual active customers behind this point."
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
        Hover to preview. Click a point to pin it and inspect the customers active at that time.
      </p>

      <CustomerPopulationDrilldownDialog
        open={Boolean(selectedBucket && drilldownScope)}
        onClose={() => setSelectedBucket(null)}
        scope={drilldownScope || { scope: 'portfolio' }}
        bucket={selectedBucket}
        metric="active_customers"
        title="Active Customers Drilldown"
        subtitle="Customers that were active at the end of this bucket."
      />
    </div>
  )
}
