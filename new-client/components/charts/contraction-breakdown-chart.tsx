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

interface ContractionBreakdownChartProps {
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
  contractionMrr: number
  contractionToMrr: number
  contractionFromMrr: number
  previousContractionMrr?: number
  previousContractionToMrr?: number
  previousContractionFromMrr?: number
  contractionSubscriptions: number
  contractionToSubscriptions: number
  contractionFromSubscriptions: number
  displayContractionMrr: number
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

    const contractionMrr = snapshots.reduce((sum, s) => sum + (s.contractionMrr || 0), 0)
    const contractionToMrr = snapshots.reduce((sum, s) => sum + (s.contractionToMrr || 0), 0)
    const contractionFromMrr = snapshots.reduce((sum, s) => sum + (s.contractionFromMrr || 0), 0)
    const contractionSubscriptions = snapshots.reduce((sum, s) => sum + (s.contractionSubscriptions || 0), 0)
    const contractionToSubscriptions = snapshots.reduce((sum, s) => sum + (s.contractionToSubscriptions || 0), 0)
    const contractionFromSubscriptions = snapshots.reduce((sum, s) => sum + (s.contractionFromSubscriptions || 0), 0)

    result.push({
      month: formatMonth(dateStr),
      date: dateStr,
      rangeStart: snapshots[0].date,
      rangeEnd: snapshots[snapshots.length - 1].date,
      contractionMrr,
      contractionToMrr,
      contractionFromMrr,
      previousContractionMrr: previousSnapshots.reduce((sum, s) => sum + (s.contractionMrr || 0), 0),
      previousContractionToMrr: previousSnapshots.reduce((sum, s) => sum + (s.contractionToMrr || 0), 0),
      previousContractionFromMrr: previousSnapshots.reduce((sum, s) => sum + (s.contractionFromMrr || 0), 0),
      contractionSubscriptions,
      contractionToSubscriptions,
      contractionFromSubscriptions,
      displayContractionMrr: contractionMrr,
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
              <div className="w-3 h-3 rounded bg-blue-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Downgraded to this plan</span>
            </div>
            <span className="text-sm font-semibold text-blue-600">
              {formatFullCurrency(resolvedData.contractionToMrr)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-red-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Downgraded from this plan</span>
            </div>
            <span className="text-sm font-semibold text-red-600">
              {formatFullCurrency(resolvedData.contractionFromMrr)}
            </span>
          </div>
          <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 mt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500">To Subscriptions</span>
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {resolvedData.contractionToSubscriptions}
              </span>
            </div>
            <div className="flex items-center justify-between mt-1">
              <span className="text-xs text-zinc-500">From Subscriptions</span>
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {resolvedData.contractionFromSubscriptions}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-orange-500" />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">Contraction MRR</span>
            </div>
            <span className="text-sm font-semibold text-orange-600">
              {formatFullCurrency(resolvedData.contractionMrr)}
            </span>
          </div>
          <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 mt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500">Contraction Subscriptions</span>
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {resolvedData.contractionSubscriptions}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function createBucketFromMonthly(data: MonthlyData, metric: 'contraction' | 'contractionTo' | 'contractionFrom'): MetricsDrilldownBucket {
  const value =
    metric === 'contraction'
      ? data.contractionMrr
      : metric === 'contractionTo'
        ? data.contractionToMrr
        : data.contractionFromMrr
  const previousValue =
    metric === 'contraction'
      ? data.previousContractionMrr
      : metric === 'contractionTo'
        ? data.previousContractionToMrr
        : data.previousContractionFromMrr

  return {
    label: formatFullMonth(data.date),
    rangeStart: data.rangeStart,
    rangeEnd: data.rangeEnd,
    primaryValue: value,
    primaryLabel:
      metric === 'contraction'
        ? 'Contraction MRR'
        : metric === 'contractionTo'
          ? 'Downgraded to this plan'
          : 'Downgraded from this plan',
    previousValue,
    previousLabel: 'Previous month',
    newMrr: 0,
    expansionMrr: 0,
    expansionToMrr: 0,
    expansionFromMrr: 0,
    contractionMrr: metric === 'contraction' ? value : 0,
    contractionToMrr: metric === 'contractionTo' ? value : 0,
    contractionFromMrr: metric === 'contractionFrom' ? value : 0,
    churnedMrr: 0,
    reactivationMrr: 0,
    billingSuspendedMrr: 0,
    billingResumedMrr: 0,
    fxAdjustmentMrr: 0,
  }
}

const CONTRACTION_BREAKDOWN_FOCUS: MetricsDrilldownFocus = {
  title: 'Contraction Drilldown',
  subtitle: 'Downgrade revenue loss in the selected month.',
  movementTypes: ['CONTRACTION'],
  emptyStateMessage: 'No contraction movements matched this month.',
}

function buildPlanContractionFocus(planId: string, direction: 'to' | 'from'): MetricsDrilldownFocus {
  return {
    title: direction === 'to' ? 'Downgrade-in Drilldown' : 'Downgrade-out Drilldown',
    subtitle:
      direction === 'to'
        ? 'Customers who downgraded into this plan in the selected month.'
        : 'Customers who downgraded away from this plan in the selected month.',
    movementTypes: ['CONTRACTION'],
    planId,
    planDirection: direction,
    emptyStateMessage:
      direction === 'to'
        ? 'No downgrades into this plan matched this month.'
        : 'No downgrades away from this plan matched this month.',
  }
}

export function ContractionBreakdownChart({
  history,
  isPlanScope = false,
  height = 400,
  drilldownScope,
  planId,
}: ContractionBreakdownChartProps) {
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
        No contraction data available
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          {isPlanScope ? 'Monthly contraction to & from this plan' : 'Monthly breakdown of contraction MRR'}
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
              <Bar dataKey="contractionToMrr" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={30} />
              <Bar dataKey="contractionFromMrr" fill="#ef4444" radius={[4, 4, 0, 0]} maxBarSize={30} />
            </>
          ) : (
            <Bar dataKey="contractionMrr" fill="#f97316" radius={[4, 4, 0, 0]} maxBarSize={60}>
              <LabelList
                dataKey="displayContractionMrr"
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
                ? 'Choose whether to inspect downgrades into this plan or away from it.'
                : 'Open the exact downgrade movements behind this month.'
            }
            details={<CustomTooltip data={selection.pinnedData} isPlanScope={isPlanScope} embedded />}
            actions={
              isPlanScope && planId
                ? [
                    {
                      label: 'Drill down: To this plan',
                      onClick: () => {
                        setSelectedFocus(buildPlanContractionFocus(planId, 'to'))
                        setSelectedBucket(createBucketFromMonthly(selection.pinnedData!, 'contractionTo'))
                      },
                    },
                    {
                      label: 'Drill down: From this plan',
                      onClick: () => {
                        setSelectedFocus(buildPlanContractionFocus(planId, 'from'))
                        setSelectedBucket(createBucketFromMonthly(selection.pinnedData!, 'contractionFrom'))
                      },
                      variant: 'secondary',
                    },
                  ]
                : [
                    {
                      label: 'Drill down',
                      onClick: () => {
                        setSelectedFocus(CONTRACTION_BREAKDOWN_FOCUS)
                        setSelectedBucket(createBucketFromMonthly(selection.pinnedData!, 'contraction'))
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
              <div className="w-3 h-3 rounded bg-blue-500" />
              <span className="text-muted-foreground">Downgraded to this plan</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-red-500" />
              <span className="text-muted-foreground">Downgraded from this plan</span>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded bg-orange-500" />
            <span className="text-muted-foreground">Contraction MRR</span>
          </div>
        )}
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Hover to preview. Click a month to pin it and inspect the downgrade movements behind that bucket.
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
