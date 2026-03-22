'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ComposedChart,
  Bar,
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

interface ExpansionBreakdownChartProps {
  history: DailySnapshot[]
  isPlanScope?: boolean
  height?: number
  drilldownScope?: MetricsScopeParams
  planId?: string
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
  expansionMrr: number
  expansionToMrr: number
  expansionFromMrr: number
  previousExpansionMrr?: number
  previousExpansionToMrr?: number
  previousExpansionFromMrr?: number
  expansionSubscriptions: number
  expansionToSubscriptions: number
  expansionFromSubscriptions: number
  displayExpansionMrr: number
}

function aggregateMonthly(data: DailySnapshot[]): MonthlyData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  )

  const monthMap = new Map<string, DailySnapshot[]>()

  sorted.forEach(snapshot => {
    const date = new Date(snapshot.date)
    const key = getMonthKey(date)
    if (!monthMap.has(key)) monthMap.set(key, [])
    monthMap.get(key)!.push(snapshot)
  })

  const result: MonthlyData[] = []
  const sortedMonths = Array.from(monthMap.keys()).sort()

  sortedMonths.forEach((monthKey, index) => {
    const snapshots = monthMap.get(monthKey)!
    const previousSnapshots = index > 0 ? monthMap.get(sortedMonths[index - 1]) || [] : []
    const dateStr = `${monthKey}-01`

    const expansionMrr = snapshots.reduce((sum, s) => sum + (s.expansionMrr || 0), 0)
    const expansionToMrr = snapshots.reduce((sum, s) => sum + (s.expansionToMrr || 0), 0)
    const expansionFromMrr = snapshots.reduce((sum, s) => sum + (s.expansionFromMrr || 0), 0)
    const expansionSubscriptions = snapshots.reduce((sum, s) => sum + (s.expansionSubscriptions || 0), 0)
    const expansionToSubscriptions = snapshots.reduce((sum, s) => sum + (s.expansionToSubscriptions || 0), 0)
    const expansionFromSubscriptions = snapshots.reduce((sum, s) => sum + (s.expansionFromSubscriptions || 0), 0)

    result.push({
      month: formatMonth(dateStr),
      date: dateStr,
      rangeStart: snapshots[0].date,
      rangeEnd: snapshots[snapshots.length - 1].date,
      expansionMrr,
      expansionToMrr,
      expansionFromMrr,
      previousExpansionMrr: previousSnapshots.reduce((sum, s) => sum + (s.expansionMrr || 0), 0),
      previousExpansionToMrr: previousSnapshots.reduce((sum, s) => sum + (s.expansionToMrr || 0), 0),
      previousExpansionFromMrr: previousSnapshots.reduce((sum, s) => sum + (s.expansionFromMrr || 0), 0),
      expansionSubscriptions,
      expansionToSubscriptions,
      expansionFromSubscriptions,
      displayExpansionMrr: expansionMrr,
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
  isPlanScope?: boolean
  data?: MonthlyData
  embedded?: boolean
}

function CustomTooltip({ active, payload, label, isPlanScope, data, embedded = false }: CustomTooltipProps) {
  const resolvedData = data || payload?.[0]?.payload
  const resolvedLabel = label || data?.date
  if ((!active && !data) || !resolvedData || !resolvedLabel) return null

  return (
    <div className={embedded ? 'space-y-2' : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[220px]'}>
      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
        {formatFullMonth(resolvedData.date)}
      </p>

      {isPlanScope ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-emerald-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Upgraded to this plan</span>
            </div>
            <span className="text-sm font-semibold text-emerald-600">
              {formatFullCurrency(resolvedData.expansionToMrr)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-orange-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Upgraded from this plan</span>
            </div>
            <span className="text-sm font-semibold text-orange-600">
              {formatFullCurrency(resolvedData.expansionFromMrr)}
            </span>
          </div>
          <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 mt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500">To Subscriptions</span>
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {resolvedData.expansionToSubscriptions}
              </span>
            </div>
            <div className="flex items-center justify-between mt-1">
              <span className="text-xs text-zinc-500">From Subscriptions</span>
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {resolvedData.expansionFromSubscriptions}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-emerald-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Expansion MRR</span>
            </div>
            <span className="text-sm font-semibold text-emerald-600">
              {formatFullCurrency(resolvedData.expansionMrr)}
            </span>
          </div>
          <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 mt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500">Expansion Subscriptions</span>
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {resolvedData.expansionSubscriptions}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function createBucketFromMonthly(data: MonthlyData, metric: 'expansion' | 'expansionTo' | 'expansionFrom'): MetricsDrilldownBucket {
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
    label: formatFullMonth(data.date),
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
    previousLabel: 'Previous month',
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

const EXPANSION_BREAKDOWN_FOCUS: MetricsDrilldownFocus = {
  title: 'Expansion Drilldown',
  subtitle: 'Net upgrade revenue in the selected month.',
  movementTypes: ['EXPANSION'],
  emptyStateMessage: 'No expansion movements matched this month.',
}

function buildPlanExpansionFocus(planId: string, direction: 'to' | 'from'): MetricsDrilldownFocus {
  return {
    title: direction === 'to' ? 'Upgrade-in Drilldown' : 'Upgrade-out Drilldown',
    subtitle:
      direction === 'to'
        ? 'Customers who upgraded into this plan in the selected month.'
        : 'Customers who upgraded away from this plan in the selected month.',
    movementTypes: ['EXPANSION'],
    planId,
    planDirection: direction,
    emptyStateMessage:
      direction === 'to'
        ? 'No upgrades into this plan matched this month.'
        : 'No upgrades away from this plan matched this month.',
  }
}

export function ExpansionBreakdownChart({
  history,
  isPlanScope = false,
  height = 400,
  drilldownScope,
  planId,
}: ExpansionBreakdownChartProps) {
  const isDark = useIsDarkMode()
  const [selectedBucket, setSelectedBucket] = useState<MetricsDrilldownBucket | null>(null)
  const [selectedFocus, setSelectedFocus] = useState<MetricsDrilldownFocus | null>(null)
  const chartContainerRef = useRef<HTMLDivElement | null>(null)
  const selection = useChartSelection<MonthlyData>({
    getKey: (value) => `${value.rangeStart}:${value.rangeEnd}:${value.date}`,
  })

  const monthlyData = useMemo(() => {
    return aggregateMonthly(history || [])
  }, [history])

  if (monthlyData.length === 0) {
    return (
      <div className="flex items-center justify-center text-zinc-500 dark:text-zinc-400" style={{ height }}>
        No expansion data available
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          {isPlanScope ? 'Monthly expansion to & from this plan' : 'Monthly breakdown of expansion MRR'}
        </div>
      </div>

      <div ref={chartContainerRef} className="relative">
        <ResponsiveContainer width="100%" height={height}>
          <ComposedChart
            data={monthlyData}
            margin={{ top: 20, right: 10, left: 0, bottom: 0 }}
            onClick={(state) => selection.handleChartClick(state, monthlyData)}
            onMouseMove={(state) => selection.handleChartMouseMove(state, monthlyData)}
            onMouseLeave={selection.handleMouseLeave}
          >
          <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#3f3f46' : '#e4e4e7'} vertical={false} />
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
            content={<CustomTooltip isPlanScope={isPlanScope} />}
            wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
            cursor={{ fill: 'transparent' }}
          />

          {isPlanScope ? (
            <>
              <Bar dataKey="expansionToMrr" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={30} />
              <Bar dataKey="expansionFromMrr" fill="#f97316" radius={[4, 4, 0, 0]} maxBarSize={30} />
            </>
          ) : (
            <Bar dataKey="expansionMrr" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={60}>
              <LabelList
                dataKey="displayExpansionMrr"
                position="top"
                formatter={(value: unknown) => formatCurrency(value as number)}
                style={{
                  fill: isDark ? '#a1a1aa' : '#71717a',
                  fontSize: 11,
                  fontWeight: 500,
                }}
              />
            </Bar>
          )}
          </ComposedChart>
        </ResponsiveContainer>

        {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={formatFullMonth(selection.pinnedData.date)}
            subtitle={
              isPlanScope && planId
                ? 'Choose whether to inspect upgrades into this plan or away from it.'
                : 'Open the exact upgrade movements behind this month.'
            }
            details={<CustomTooltip data={selection.pinnedData} isPlanScope={isPlanScope} embedded />}
            actions={
              isPlanScope && planId
                ? [
                    {
                      label: 'Drill down: To this plan',
                      onClick: () => {
                        setSelectedFocus(buildPlanExpansionFocus(planId, 'to'))
                        setSelectedBucket(createBucketFromMonthly(selection.pinnedData!, 'expansionTo'))
                      },
                    },
                    {
                      label: 'Drill down: From this plan',
                      onClick: () => {
                        setSelectedFocus(buildPlanExpansionFocus(planId, 'from'))
                        setSelectedBucket(createBucketFromMonthly(selection.pinnedData!, 'expansionFrom'))
                      },
                      variant: 'secondary',
                    },
                  ]
                : [
                    {
                      label: 'Drill down',
                      onClick: () => {
                        setSelectedFocus(EXPANSION_BREAKDOWN_FOCUS)
                        setSelectedBucket(createBucketFromMonthly(selection.pinnedData!, 'expansion'))
                      },
                    },
                  ]
            }
            onClose={selection.clearPinned}
          />
        ) : null}
      </div>

      <div className="flex items-center justify-center gap-6 text-sm">
        {isPlanScope ? (
          <>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-emerald-500" />
              <span className="text-muted-foreground">Upgraded to this plan</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-orange-500" />
              <span className="text-muted-foreground">Upgraded from this plan</span>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded bg-emerald-500" />
            <span className="text-muted-foreground">Expansion MRR</span>
          </div>
        )}
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Hover to preview. Click a month to pin it and inspect the upgrade movements behind that bucket.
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
