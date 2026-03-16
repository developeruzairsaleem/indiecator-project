'use client'

import { useMemo, useState, useCallback } from 'react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import type { MouseHandlerDataParam } from 'recharts/types/synchronisation/types'
import type { DotItemDotProps } from 'recharts/types/util/types'
import { X } from 'lucide-react'
import type { DailySnapshot } from '@/lib/api'
import { cn } from '@/lib/utils'
import { type TimeGranularity, getWeekStart, getMonthStart, formatDate, formatFullDate } from '@/lib/chart-utils'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
type MetricType = 'mrr' | 'arr'

interface MrrLineChartProps {
  data: DailySnapshot[]
  metric?: MetricType
  showArr?: boolean
  height?: number
  defaultGranularity?: TimeGranularity
  onGranularityChange?: (granularity: TimeGranularity) => void
}

function formatCurrency(value: number, currency: string): string {
  return formatMinorCurrencyCompact(value, currency)
}

function formatFullCurrency(value: number, currency: string): string {
  return formatMinorCurrency(value, currency)
}

interface AggregatedData {
  date: string
  mrr: number
  arr: number
  newMrr: number
  expansionMrr: number
  contractionMrr: number
  churnedMrr: number
  reactivationMrr: number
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
        mrr: snapshot.mrr,
        arr: snapshot.arr,
        newMrr: snapshot.newMrr || 0,
        expansionMrr: snapshot.expansionMrr || 0,
        contractionMrr: snapshot.contractionMrr || 0,
        churnedMrr: snapshot.churnedMrr || 0,
        reactivationMrr: snapshot.reactivationMrr || 0,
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
        mrr: lastSnapshot.mrr,
        arr: lastSnapshot.arr,
        newMrr: snapshots.reduce((sum, s) => sum + (s.newMrr || 0), 0),
        expansionMrr: snapshots.reduce((sum, s) => sum + (s.expansionMrr || 0), 0),
        contractionMrr: snapshots.reduce((sum, s) => sum + (s.contractionMrr || 0), 0),
        churnedMrr: snapshots.reduce((sum, s) => sum + (s.churnedMrr || 0), 0),
        reactivationMrr: snapshots.reduce((sum, s) => sum + (s.reactivationMrr || 0), 0),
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
  label?: string
  granularity: TimeGranularity
  metric: MetricType
}

function CustomTooltip({ active, payload, granularity, metric }: CustomTooltipProps) {
  const reportingCurrency = useReportingCurrency()
  if (!active || !payload || !payload.length) {
    return null
  }

  const data = payload[0].payload
  const isArr = metric === 'arr'
  const multiplier = isArr ? 12 : 1
  const metricLabel = isArr ? 'ARR' : 'MRR'
  
  const primaryValue = isArr ? data.arr : data.mrr
  const previousValue = isArr ? data.previousArr : data.previousMrr
  const changePercent = isArr ? data.changePercentArr : data.changePercent
  
  const netChange = (data.newMrr + data.expansionMrr + data.reactivationMrr - data.contractionMrr - data.churnedMrr) * multiplier
  const hasMovements = data.newMrr > 0 || data.expansionMrr > 0 || data.reactivationMrr > 0 || data.contractionMrr > 0 || data.churnedMrr > 0

  return (
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[240px]">
      {/* Header */}
      <div className="mb-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
          {data.periodLabel}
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
          
          {data.newMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="text-zinc-600 dark:text-zinc-400">New</span>
              </div>
              <span className="font-medium text-emerald-600">+{formatFullCurrency(data.newMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {data.expansionMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-blue-500" />
                <span className="text-zinc-600 dark:text-zinc-400">Expansion</span>
              </div>
              <span className="font-medium text-blue-600">+{formatFullCurrency(data.expansionMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {data.reactivationMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-violet-500" />
                <span className="text-zinc-600 dark:text-zinc-400">Reactivation</span>
              </div>
              <span className="font-medium text-violet-600">+{formatFullCurrency(data.reactivationMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {data.contractionMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-amber-500" />
                <span className="text-zinc-600 dark:text-zinc-400">Contraction</span>
              </div>
              <span className="font-medium text-amber-600">-{formatFullCurrency(data.contractionMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {data.churnedMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-red-500" />
                <span className="text-zinc-600 dark:text-zinc-400">Churn</span>
              </div>
              <span className="font-medium text-red-600">-{formatFullCurrency(data.churnedMrr * multiplier, reportingCurrency)}</span>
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

// Detail popup when clicking on a point
interface DetailPopupProps {
  data: AggregatedData
  position: { x: number; y: number }
  granularity: TimeGranularity
  metric: MetricType
  onClose: () => void
}

function DetailPopup({ data, position, granularity, metric, onClose }: DetailPopupProps) {
  const reportingCurrency = useReportingCurrency()
  const isArr = metric === 'arr'
  const multiplier = isArr ? 12 : 1
  const metricLabel = isArr ? 'ARR' : 'MRR'
  
  const primaryValue = isArr ? data.arr : data.mrr
  const previousValue = isArr ? data.previousArr : data.previousMrr
  const changePercent = isArr ? data.changePercentArr : data.changePercent
  
  const netChange = (data.newMrr + data.expansionMrr + data.reactivationMrr - data.contractionMrr - data.churnedMrr) * multiplier
  
  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40" onClick={onClose} />
      
      {/* Popup */}
      <div 
        className="absolute z-50 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[280px]"
        style={{ 
          left: Math.min(position.x, window.innerWidth - 320),
          top: position.y - 10,
          transform: 'translateY(-100%)'
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between mb-3">
          <div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{data.periodLabel}</p>
            <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
              {formatFullCurrency(primaryValue, reportingCurrency)}
            </p>
            {changePercent !== undefined && previousValue !== undefined && (
              <p className={cn(
                "text-sm font-medium",
                changePercent > 0 ? "text-emerald-600" : changePercent < 0 ? "text-red-600" : "text-zinc-500"
              )}>
                {changePercent > 0 ? '↑' : changePercent < 0 ? '↓' : ''} {Math.abs(changePercent).toFixed(1)}% from previous {granularity.slice(0, -1)}
              </p>
            )}
          </div>
          <button 
            onClick={onClose}
            className="p-1 hover:bg-zinc-100 dark:hover:bg-zinc-700 rounded"
          >
            <X className="h-4 w-4 text-zinc-500" />
          </button>
        </div>

        {/* Movements */}
        <div className="space-y-2 pt-3 border-t border-zinc-200 dark:border-zinc-700">
          <div className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-2">
            {metricLabel} Movements
          </div>
          
          {data.newMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">New</span>
              <span className="font-medium text-emerald-600">+{formatFullCurrency(data.newMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {data.expansionMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">Expansion</span>
              <span className="font-medium text-emerald-600">+{formatFullCurrency(data.expansionMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {data.reactivationMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">Reactivation</span>
              <span className="font-medium text-emerald-600">+{formatFullCurrency(data.reactivationMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {data.contractionMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">Contraction</span>
              <span className="font-medium text-red-600">-{formatFullCurrency(data.contractionMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          {data.churnedMrr > 0 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">Churn</span>
              <span className="font-medium text-red-600">-{formatFullCurrency(data.churnedMrr * multiplier, reportingCurrency)}</span>
            </div>
          )}
          
          {/* Net change */}
          <div className="flex items-center justify-between text-sm pt-2 border-t border-zinc-100 dark:border-zinc-700">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">Net Change</span>
            <span className={cn(
              "font-bold",
              netChange > 0 ? "text-emerald-600" : netChange < 0 ? "text-red-600" : "text-zinc-500"
            )}>
              {netChange > 0 ? '+' : ''}{formatFullCurrency(netChange, reportingCurrency)}
            </span>
          </div>
        </div>
      </div>
    </>
  )
}

export function MrrLineChart({ 
  data, 
  metric = 'mrr',
  showArr = false, 
  height = 300,
  defaultGranularity = 'months',
  onGranularityChange,
}: MrrLineChartProps) {
  const reportingCurrency = useReportingCurrency()
  const [granularity, setGranularity] = useState<TimeGranularity>(defaultGranularity)
  const [selectedPoint, setSelectedPoint] = useState<{ data: AggregatedData; position: { x: number; y: number } } | null>(null)

  const chartData = useMemo(() => {
    return aggregateData(data, granularity)
  }, [data, granularity])

  const handleGranularityChange = useCallback((newGranularity: TimeGranularity) => {
    setGranularity(newGranularity)
    setSelectedPoint(null)
    onGranularityChange?.(newGranularity)
  }, [onGranularityChange])

  const handleChartClick = useCallback((chartEvent: MouseHandlerDataParam) => {
    const activePayload = (
      chartEvent as MouseHandlerDataParam & {
        activePayload?: Array<{ payload: AggregatedData }>
      }
    ).activePayload
    if (activePayload && activePayload.length > 0) {
      const payload = activePayload[0].payload
      const chartX = chartEvent.activeCoordinate?.x || 0
      const chartY = chartEvent.activeCoordinate?.y || 0
      
      setSelectedPoint({
        data: payload,
        position: { x: chartX + 50, y: chartY + 100 }
      })
    }
  }, [])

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
      <div className="relative">
        <ResponsiveContainer width="100%" height={height}>
          <LineChart
            data={chartData}
            margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
            onClick={handleChartClick}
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
              content={<CustomTooltip granularity={granularity} metric={metric} />} 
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

        {/* Detail Popup */}
        {selectedPoint && (
          <DetailPopup
            data={selectedPoint.data}
            position={selectedPoint.position}
            granularity={granularity}
            metric={metric}
            onClose={() => setSelectedPoint(null)}
          />
        )}
      </div>

      {/* Hint */}
      <p className="text-xs text-center text-muted-foreground mt-2">
        Hover over points to see {metricLabel} breakdown. Click to pin details.
      </p>
    </div>
  )
}
