'use client'

import { useMemo, useState, useCallback, useRef } from 'react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import type { DotItemDotProps } from 'recharts/types/util/types'
import type { DailySnapshot, MetricsScopeParams } from '@/lib/api'
import { cn } from '@/lib/utils'
import { type TimeGranularity, getWeekStart, getMonthStart, formatDate, formatFullDate } from '@/lib/chart-utils'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import {
  MetricsDrilldownDialog,
  type MetricsDrilldownBucket,
} from '@/components/dashboard/metrics-drilldown-dialog'
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'
type MetricType = 'mrr' | 'arr'

interface MrrLineChartProps {
  data: DailySnapshot[]
  metric?: MetricType
  showArr?: boolean
  height?: number
  defaultGranularity?: TimeGranularity
  onGranularityChange?: (granularity: TimeGranularity) => void
  drilldownScope?: MetricsScopeParams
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
  mrr: number
  arr: number
  newMrr: number
  expansionMrr: number
  expansionToMrr: number
  expansionFromMrr: number
  contractionMrr: number
  contractionToMrr: number
  contractionFromMrr: number
  churnedMrr: number
  reactivationMrr: number
  billingSuspendedMrr: number
  billingResumedMrr: number
  fxAdjustmentMrr: number
  periodLabel: string
  previousMrr?: number
  previousArr?: number
  changePercent?: number
  changePercentArr?: number
}

// Aggregate data based on granularity
function aggregateData(data: DailySnapshot[], granularity: TimeGranularity): AggregatedData[] {
  if (!data || data.length === 0) return []

  const sorted = [...data].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

  if (granularity === 'days') {
    return sorted.map((snapshot, index) => {
      const previousMrr = index > 0 ? sorted[index - 1].mrr : snapshot.mrr
      const previousArr = index > 0 ? sorted[index - 1].arr : snapshot.arr
      const changePercent = previousMrr > 0 ? ((snapshot.mrr - previousMrr) / previousMrr) * 100 : 0
      const changePercentArr = previousArr > 0 ? ((snapshot.arr - previousArr) / previousArr) * 100 : 0
      return {
        date: snapshot.date,
        rangeStart: snapshot.date,
        rangeEnd: snapshot.date,
        mrr: snapshot.mrr,
        arr: snapshot.arr,
        newMrr: snapshot.newMrr || 0,
        expansionMrr: snapshot.expansionMrr || 0,
        expansionToMrr: snapshot.expansionToMrr || 0,
        expansionFromMrr: snapshot.expansionFromMrr || 0,
        contractionMrr: snapshot.contractionMrr || 0,
        contractionToMrr: snapshot.contractionToMrr || 0,
        contractionFromMrr: snapshot.contractionFromMrr || 0,
        churnedMrr: snapshot.churnedMrr || 0,
        reactivationMrr: snapshot.reactivationMrr || 0,
        billingSuspendedMrr: snapshot.billingSuspendedMrr || 0,
        billingResumedMrr: snapshot.billingResumedMrr || 0,
        fxAdjustmentMrr: snapshot.fxAdjustmentMrr || 0,
        periodLabel: formatFullDate(snapshot.date, 'days'),
        previousMrr,
        previousArr,
        changePercent,
        changePercentArr,
      }
    })
  }

  // Group by week or month
  const groups: { [key: string]: DailySnapshot[] } = {}
  
  for (const snapshot of sorted) {
    const date = new Date(snapshot.date)
    let key: string
    
    if (granularity === 'weeks') {
      key = getWeekStart(date)
    } else {
      key = getMonthStart(date)
    }
    
    if (!groups[key]) {
      groups[key] = []
    }
    groups[key].push(snapshot)
  }

  // Aggregate each group - take the last day's MRR (end of period) and sum movements
  const result: AggregatedData[] = Object.entries(groups)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, snapshots], index, arr) => {
      const lastSnapshot = snapshots[snapshots.length - 1]
      const previousGroup = index > 0 ? arr[index - 1][1] : null
      const previousMrr = previousGroup ? previousGroup[previousGroup.length - 1].mrr : lastSnapshot.mrr
      const previousArr = previousGroup ? previousGroup[previousGroup.length - 1].arr : lastSnapshot.arr
      const changePercent = previousMrr > 0 ? ((lastSnapshot.mrr - previousMrr) / previousMrr) * 100 : 0
      const changePercentArr = previousArr > 0 ? ((lastSnapshot.arr - previousArr) / previousArr) * 100 : 0
      
      return {
        date: key,
        rangeStart: snapshots[0].date,
        rangeEnd: lastSnapshot.date,
        mrr: lastSnapshot.mrr,
        arr: lastSnapshot.arr,
        newMrr: snapshots.reduce((sum, s) => sum + (s.newMrr || 0), 0),
        expansionMrr: snapshots.reduce((sum, s) => sum + (s.expansionMrr || 0), 0),
        expansionToMrr: snapshots.reduce((sum, s) => sum + (s.expansionToMrr || 0), 0),
        expansionFromMrr: snapshots.reduce((sum, s) => sum + (s.expansionFromMrr || 0), 0),
        contractionMrr: snapshots.reduce((sum, s) => sum + (s.contractionMrr || 0), 0),
        contractionToMrr: snapshots.reduce((sum, s) => sum + (s.contractionToMrr || 0), 0),
        contractionFromMrr: snapshots.reduce((sum, s) => sum + (s.contractionFromMrr || 0), 0),
        churnedMrr: snapshots.reduce((sum, s) => sum + (s.churnedMrr || 0), 0),
        reactivationMrr: snapshots.reduce((sum, s) => sum + (s.reactivationMrr || 0), 0),
        billingSuspendedMrr: snapshots.reduce((sum, s) => sum + (s.billingSuspendedMrr || 0), 0),
        billingResumedMrr: snapshots.reduce((sum, s) => sum + (s.billingResumedMrr || 0), 0),
        fxAdjustmentMrr: snapshots.reduce((sum, s) => sum + (s.fxAdjustmentMrr || 0), 0),
        periodLabel: formatFullDate(key, granularity),
        previousMrr,
        previousArr,
        changePercent,
        changePercentArr,
      }
    })

  return result
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    value: number
    dataKey: string
    color: string
    payload: AggregatedData
  }>
  data?: AggregatedData
  granularity: TimeGranularity
  metric: MetricType
  embedded?: boolean
  isPlanScope?: boolean
}

function createBucketFromAggregate(data: AggregatedData, metric: MetricType): MetricsDrilldownBucket {
  return {
    label: data.periodLabel,
    rangeStart: data.rangeStart,
    rangeEnd: data.rangeEnd,
    primaryValue: metric === 'arr' ? data.arr : data.mrr,
    previousValue: metric === 'arr' ? data.previousArr : data.previousMrr,
    newMrr: data.newMrr,
    expansionMrr: data.expansionMrr,
    expansionToMrr: data.expansionToMrr,
    expansionFromMrr: data.expansionFromMrr,
    contractionMrr: data.contractionMrr,
    contractionToMrr: data.contractionToMrr,
    contractionFromMrr: data.contractionFromMrr,
    churnedMrr: data.churnedMrr,
    reactivationMrr: data.reactivationMrr,
    billingSuspendedMrr: data.billingSuspendedMrr,
    billingResumedMrr: data.billingResumedMrr,
    fxAdjustmentMrr: data.fxAdjustmentMrr,
  }
}

function CustomTooltip({ active, payload, data, granularity, metric, embedded = false, isPlanScope = false }: CustomTooltipProps) {
  const reportingCurrency = useReportingCurrency()
  if (!data && (!active || !payload?.length)) {
    return null
  }
  const resolvedData = data || payload?.[0]?.payload
  if (!resolvedData) {
    return null
  }
  const isArr = metric === 'arr'
  const multiplier = isArr ? 12 : 1
  const metricLabel = isArr ? 'ARR' : 'MRR'
  
  const primaryValue = isArr ? resolvedData.arr : resolvedData.mrr
  const previousValue = isArr ? resolvedData.previousArr : resolvedData.previousMrr
  const changePercent = isArr ? resolvedData.changePercentArr : resolvedData.changePercent
  
  const netChange =
    (
      resolvedData.newMrr +
      resolvedData.reactivationMrr +
      (isPlanScope ? resolvedData.expansionToMrr : resolvedData.expansionMrr) +
      (isPlanScope ? resolvedData.contractionToMrr : 0) +
      resolvedData.billingResumedMrr -
      (isPlanScope ? resolvedData.expansionFromMrr : 0) -
      (isPlanScope ? resolvedData.contractionFromMrr : resolvedData.contractionMrr) -
      resolvedData.churnedMrr -
      resolvedData.billingSuspendedMrr +
      resolvedData.fxAdjustmentMrr
    ) * multiplier
  const hasMovements =
    resolvedData.newMrr > 0 ||
    resolvedData.expansionMrr > 0 ||
    resolvedData.expansionToMrr > 0 ||
    resolvedData.expansionFromMrr > 0 ||
    resolvedData.reactivationMrr > 0 ||
    resolvedData.billingResumedMrr > 0 ||
    resolvedData.contractionMrr > 0 ||
    resolvedData.contractionToMrr > 0 ||
    resolvedData.contractionFromMrr > 0 ||
    resolvedData.churnedMrr > 0 ||
    resolvedData.billingSuspendedMrr > 0 ||
    resolvedData.fxAdjustmentMrr !== 0

  return (
    <div className={embedded ? 'space-y-3' : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[240px]'}>
      {/* Header */}
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
          {resolvedData.periodLabel}
        </p>
        <p className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
          {formatFullCurrency(primaryValue, reportingCurrency)}
        </p>
        {changePercent !== undefined && previousValue !== undefined && (
          <p className={cn(
            "text-sm font-medium",
            changePercent > 0 ? "text-emerald-600" : changePercent < 0 ? "text-red-600" : "text-zinc-500"
          )}>
            {changePercent > 0 ? '↑' : changePercent < 0 ? '↓' : ''} {Math.abs(changePercent).toFixed(1)}% from {formatFullCurrency(previousValue, reportingCurrency)}
          </p>
        )}
      </div>

      {/* Movements breakdown */}
      {hasMovements && (
        <div className="space-y-1.5 pt-3 border-t border-zinc-200 dark:border-zinc-700">
          <div className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-2">
            {metricLabel} Movements
          </div>
          
          {resolvedData.newMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="text-zinc-600 dark:text-zinc-400">New</span>
              </div>
              <span className="font-medium text-emerald-600">+{formatFullCurrency(resolvedData.newMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {isPlanScope ? (
            <>
              {resolvedData.expansionToMrr > 0 && (
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-emerald-600" />
                    <span className="text-zinc-600 dark:text-zinc-400">Upgrades In</span>
                  </div>
                  <span className="font-medium text-emerald-700">+{formatFullCurrency(resolvedData.expansionToMrr * multiplier, reportingCurrency)}</span>
                </div>
              )}
              {resolvedData.contractionToMrr > 0 && (
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    <span className="text-zinc-600 dark:text-zinc-400">Downgrades In</span>
                  </div>
                  <span className="font-medium text-blue-600">+{formatFullCurrency(resolvedData.contractionToMrr * multiplier, reportingCurrency)}</span>
                </div>
              )}
            </>
          ) : resolvedData.expansionMrr > 0 ? (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-blue-500" />
                <span className="text-zinc-600 dark:text-zinc-400">Expansion</span>
              </div>
              <span className="font-medium text-blue-600">+{formatFullCurrency(resolvedData.expansionMrr * multiplier, reportingCurrency)}</span>
            </div>
          ) : null}
          {resolvedData.reactivationMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-violet-500" />
                <span className="text-zinc-600 dark:text-zinc-400">Reactivation</span>
              </div>
              <span className="font-medium text-violet-600">+{formatFullCurrency(resolvedData.reactivationMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {resolvedData.billingResumedMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-sky-500" />
                <span className="text-zinc-600 dark:text-zinc-400">Billing Resumed</span>
              </div>
              <span className="font-medium text-sky-600">+{formatFullCurrency(resolvedData.billingResumedMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {isPlanScope ? (
            <>
              {resolvedData.expansionFromMrr > 0 && (
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-orange-500" />
                    <span className="text-zinc-600 dark:text-zinc-400">Upgrades Out</span>
                  </div>
                  <span className="font-medium text-orange-600">-{formatFullCurrency(resolvedData.expansionFromMrr * multiplier, reportingCurrency)}</span>
                </div>
              )}
              {resolvedData.contractionFromMrr > 0 && (
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-red-500" />
                    <span className="text-zinc-600 dark:text-zinc-400">Downgrades Out</span>
                  </div>
                  <span className="font-medium text-red-600">-{formatFullCurrency(resolvedData.contractionFromMrr * multiplier, reportingCurrency)}</span>
                </div>
              )}
            </>
          ) : resolvedData.contractionMrr > 0 ? (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-amber-500" />
                <span className="text-zinc-600 dark:text-zinc-400">Contraction</span>
              </div>
              <span className="font-medium text-amber-600">-{formatFullCurrency(resolvedData.contractionMrr * multiplier, reportingCurrency)}</span>
            </div>
          ) : null}
          {resolvedData.churnedMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-red-500" />
                <span className="text-zinc-600 dark:text-zinc-400">Churn</span>
              </div>
              <span className="font-medium text-red-600">-{formatFullCurrency(resolvedData.churnedMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {resolvedData.billingSuspendedMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-sky-700" />
                <span className="text-zinc-600 dark:text-zinc-400">Billing Suspended</span>
              </div>
              <span className="font-medium text-sky-700">-{formatFullCurrency(resolvedData.billingSuspendedMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {resolvedData.fxAdjustmentMrr !== 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-fuchsia-500" />
                <span className="text-zinc-600 dark:text-zinc-400">FX Revaluation</span>
              </div>
              <span className={cn(
                "font-medium",
                resolvedData.fxAdjustmentMrr >= 0 ? "text-fuchsia-600" : "text-red-600"
              )}>
                {resolvedData.fxAdjustmentMrr >= 0 ? '+' : '-'}{formatFullCurrency(resolvedData.fxAdjustmentMrr * multiplier, reportingCurrency)}
              </span>
            </div>
          )}
          
          {/* Net change */}
          <div className="flex items-center justify-between text-sm pt-2 mt-2 border-t border-zinc-100 dark:border-zinc-700">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">Net Change</span>
            <span className={cn(
              "font-bold",
              netChange > 0 ? "text-emerald-600" : netChange < 0 ? "text-red-600" : "text-zinc-500"
            )}>
              {netChange > 0 ? '+' : ''}{formatFullCurrency(netChange, reportingCurrency)}
            </span>
          </div>
        </div>
      )}

      {/* No movements message */}
      {!hasMovements && (
        <div className="pt-3 border-t border-zinc-200 dark:border-zinc-700">
          <p className="text-xs text-zinc-500 dark:text-zinc-400 italic">
            No {metricLabel} movements this {granularity.slice(0, -1)}
          </p>
        </div>
      )}

    </div>
  )
}

export function MrrLineChart({ 
  data, 
  metric = 'mrr',
  showArr = false, 
  height = 300,
  defaultGranularity = 'months',
  onGranularityChange,
  drilldownScope,
}: MrrLineChartProps) {
  const reportingCurrency = useReportingCurrency()
  const [granularity, setGranularity] = useState<TimeGranularity>(defaultGranularity)
  const [selectedBucket, setSelectedBucket] = useState<MetricsDrilldownBucket | null>(null)
  const chartContainerRef = useRef<HTMLDivElement | null>(null)
  const selection = useChartSelection<AggregatedData>({
    getKey: (value) => `${value.rangeStart}:${value.rangeEnd}:${value.periodLabel}`,
  })

  const chartData = useMemo(() => {
    return aggregateData(data, granularity)
  }, [data, granularity])

  const handleGranularityChange = useCallback((newGranularity: TimeGranularity) => {
    setGranularity(newGranularity)
    setSelectedBucket(null)
    selection.clearPinned()
    selection.handleMouseLeave()
    onGranularityChange?.(newGranularity)
  }, [onGranularityChange, selection])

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

  const isArr = metric === 'arr'
  const isPlanScope = drilldownScope?.scope === 'plan'
  const primaryDataKey = isArr ? 'arr' : 'mrr'
  const primaryColor = isArr ? '#10b981' : '#3b82f6' // Green for ARR, Blue for MRR
  const metricLabel = isArr ? 'ARR' : 'MRR'

  return (
    <div className="relative">
      {/* Granularity Selector */}
      <div className="flex items-center justify-end mb-4">
        <div className="flex items-center gap-1 bg-muted rounded-lg p-1">
          {granularityOptions.map((option) => (
            <button
              key={option.value}
              onClick={() => handleGranularityChange(option.value)}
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

      {/* Chart */}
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
            tickFormatter={(value) => formatCurrency(value, reportingCurrency)}
              tick={{ fill: '#71717a', fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={70}
            />
            <Tooltip
              content={
                <CustomTooltip
                  granularity={granularity}
                  metric={metric}
                  isPlanScope={isPlanScope}
                />
              }
              wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
              allowEscapeViewBox={{ x: true, y: true }}
              cursor={{ stroke: primaryColor, strokeWidth: 1, strokeDasharray: '4 4' }}
            />
            <Line
              type="monotone"
              dataKey={primaryDataKey}
              stroke={primaryColor}
              strokeWidth={2.5}
              dot={(props: DotItemDotProps) => {
                // Show dots only on hover or for fewer data points
                if (chartData.length <= 12) {
                  return (
                    <circle
                      key={props.key}
                      cx={props.cx}
                      cy={props.cy}
                      r={4}
                      fill={primaryColor}
                      stroke="#fff"
                      strokeWidth={2}
                      style={{ cursor: 'pointer' }}
                    />
                  )
                }
                return <circle key={props.key} r={0} />
              }}
              activeDot={{ 
                r: 6, 
                fill: primaryColor, 
                stroke: '#fff', 
                strokeWidth: 2,
                style: { cursor: 'pointer' }
              }}
              name={metricLabel}
            />
            {showArr && !isArr && (
              <Line
                type="monotone"
                dataKey="arr"
                stroke="#10b981"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, fill: '#10b981' }}
                name="ARR"
              />
            )}
          </LineChart>
        </ResponsiveContainer>

        {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={selection.pinnedData.periodLabel}
            subtitle={
              isPlanScope
                ? `Open the exact plan flow, customers, plans, and FX behind this ${metricLabel} bucket.`
                : `Open the exact customers, plans, movements, and FX behind this ${metricLabel} bucket.`
            }
            details={
              <CustomTooltip
                data={selection.pinnedData}
                granularity={granularity}
                metric={metric}
                embedded
                isPlanScope={isPlanScope}
              />
            }
            actions={[
              {
                label: 'Drill down',
                onClick: () => {
                  setSelectedBucket(createBucketFromAggregate(selection.pinnedData!, metric))
                },
              },
            ]}
            onClose={selection.clearPinned}
          />
        ) : null}
      </div>

      {/* Hint */}
      <p className="text-xs text-center text-muted-foreground mt-2">
        Hover to preview. Click a point to pin it and inspect the customers, plans, movements, and FX behind that bucket.
      </p>

      <MetricsDrilldownDialog
        open={Boolean(selectedBucket && drilldownScope)}
        onClose={() => setSelectedBucket(null)}
        scope={drilldownScope || { scope: 'portfolio' }}
        bucket={selectedBucket}
        metric={metric}
      />
    </div>
  )
}
