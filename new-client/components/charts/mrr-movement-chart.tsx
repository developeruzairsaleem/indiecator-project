'use client'

import { useMemo, useState, useEffect } from 'react'
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
  LabelList,
} from 'recharts'
import type { Props as RechartsLabelProps } from 'recharts/types/component/Label'
import type { DailySnapshot } from '@/lib/api'
import { getMonthKey, formatMonth, formatFullMonth } from '@/lib/chart-utils'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'

// Hook to detect dark mode
function useIsDarkMode() {
  const [isDark, setIsDark] = useState(false)
  
  useEffect(() => {
    // Check initial state
    const checkDarkMode = () => {
      setIsDark(document.documentElement.classList.contains('dark'))
    }
    checkDarkMode()
    
    // Watch for changes
    const observer = new MutationObserver(checkDarkMode)
    observer.observe(document.documentElement, { 
      attributes: true, 
      attributeFilter: ['class'] 
    })
    
    return () => observer.disconnect()
  }, [])
  
  return isDark
}

type MetricType = 'mrr' | 'arr'

interface MrrMovementChartProps {
  history: DailySnapshot[]
  metric?: MetricType
  height?: number
}

function formatCurrency(value: number, currency: string): string {
  return formatMinorCurrencyCompact(value, currency)
}

function formatFullCurrency(value: number, currency: string): string {
  return formatMinorCurrency(Math.abs(value), currency)
}

interface MonthlyData {
  month: string
  date: string
  newMrr: number
  reactivationMrr: number
  expansionMrr: number
  existingMrr: number
  fxAdjustmentMrr: number
  contractionMrr: number
  churnedMrr: number
  endingMrr: number
  endingArr: number
  // For tooltip display
  displayNew: number
  displayReactivation: number
  displayExpansion: number
  displayExisting: number
  displayFxAdjustment: number
  displayContraction: number
  displayChurn: number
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
  
  sortedMonths.forEach((monthKey) => {
    const snapshots = monthMap.get(monthKey)!
    const lastSnapshot = snapshots[snapshots.length - 1]
    
    // Sum movements for the month
    const newMrr = snapshots.reduce((sum, s) => sum + (s.newMrr || 0), 0)
    const reactivationMrr = snapshots.reduce((sum, s) => sum + (s.reactivationMrr || 0), 0)
    const expansionMrr = snapshots.reduce((sum, s) => sum + (s.expansionMrr || 0), 0)
    const contractionMrr = snapshots.reduce((sum, s) => sum + (s.contractionMrr || 0), 0)
    const churnedMrr = snapshots.reduce((sum, s) => sum + (s.churnedMrr || 0), 0)
    const fxAdjustmentMrr = snapshots.reduce((sum, s) => sum + (s.fxAdjustmentMrr || 0), 0)
    
    // Ending MRR/ARR is the MRR/ARR at the end of the month (last snapshot)
    const endingMrr = lastSnapshot.mrr
    const endingArr = lastSnapshot.arr
    
    // Calculate existing MRR (MRR that didn't change)
    // Existing = Ending MRR - (New + Reactivation + Expansion - Contraction - Churn)
    const netMovement = newMrr + reactivationMrr + expansionMrr - contractionMrr - churnedMrr
    const existingMrr = endingMrr - netMovement - fxAdjustmentMrr

    result.push({
      month: formatMonth(lastSnapshot.date),
      date: lastSnapshot.date,
      // For chart stacking (positive values stack up, negative down)
      newMrr,
      reactivationMrr,
      expansionMrr,
      existingMrr: Math.max(0, existingMrr),
      fxAdjustmentMrr,
      contractionMrr: -contractionMrr, // Negative for chart
      churnedMrr: -churnedMrr, // Negative for chart
      endingMrr,
      endingArr,
      // For tooltip display (absolute values)
      displayNew: newMrr,
      displayReactivation: reactivationMrr,
      displayExpansion: expansionMrr,
      displayExisting: Math.max(0, existingMrr),
      displayFxAdjustment: fxAdjustmentMrr,
      displayContraction: contractionMrr,
      displayChurn: churnedMrr,
    })
  })

  return result
}

const COLORS = {
  newMrr: '#14b8a6',        // teal-500
  reactivationMrr: '#22c55e', // green-500
  expansionMrr: '#06b6d4',  // cyan-500
  existingMrr: '#67e8f9',   // cyan-300 (lighter)
  fxAdjustmentMrr: '#d946ef', // fuchsia-500
  contractionMrr: '#f97316', // orange-500
  churnedMrr: '#ef4444',    // red-500
  mrrLine: '#0f172a',       // slate-900
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    value: number
    dataKey: string
    color: string
    payload: MonthlyData
  }>
  label?: string
  metric: MetricType
}

function CustomTooltip({ active, payload, metric }: CustomTooltipProps) {
  const reportingCurrency = useReportingCurrency()
  if (!active || !payload || !payload.length) {
    return null
  }

  const data = payload[0].payload
  const isArr = metric === 'arr'
  const metricLabel = isArr ? 'ARR' : 'MRR'
  // Data is already transformed for ARR mode, so use endingMrr (which holds ARR value in ARR mode)
  const endingValue = data.endingMrr

  return (
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[240px]">
      <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100 mb-3 pb-2 border-b border-zinc-200 dark:border-zinc-700">
        {formatFullMonth(data.date)}
      </p>
      
      {/* Positive movements */}
      <div className="space-y-1.5 mb-3">
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.newMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">New</span>
          </div>
          <span className="font-mono font-medium text-emerald-600">
            +{formatFullCurrency(data.displayNew, reportingCurrency)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.reactivationMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Reactivations</span>
          </div>
          <span className="font-mono font-medium text-emerald-600">
            +{formatFullCurrency(data.displayReactivation, reportingCurrency)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.expansionMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Upgrades</span>
          </div>
          <span className="font-mono font-medium text-emerald-600">
            +{formatFullCurrency(data.displayExpansion, reportingCurrency)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.existingMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Existing</span>
          </div>
          <span className="font-mono font-medium text-zinc-600">
            {formatFullCurrency(data.displayExisting, reportingCurrency)}
          </span>
        </div>
        {data.displayFxAdjustment !== 0 ? (
          <div className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.fxAdjustmentMrr }} />
              <span className="text-zinc-600 dark:text-zinc-400">FX</span>
            </div>
            <span className={`font-mono font-medium ${data.displayFxAdjustment >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
              {data.displayFxAdjustment >= 0 ? '+' : '-'}
              {formatFullCurrency(data.displayFxAdjustment, reportingCurrency)}
            </span>
          </div>
        ) : null}
      </div>

      {/* Negative movements */}
      <div className="space-y-1.5 mb-3 pt-2 border-t border-zinc-100 dark:border-zinc-700">
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.contractionMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Downgrades</span>
          </div>
          <span className="font-mono font-medium text-orange-600">
            -{formatFullCurrency(data.displayContraction, reportingCurrency)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.churnedMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Churn</span>
          </div>
          <span className="font-mono font-medium text-red-600">
            -{formatFullCurrency(data.displayChurn, reportingCurrency)}
          </span>
        </div>
      </div>

      {/* Ending MRR/ARR */}
      <div className="flex items-center justify-between text-sm pt-2 border-t border-zinc-200 dark:border-zinc-700">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-zinc-900 dark:bg-white border-2 border-white dark:border-zinc-800" />
          <span className="font-semibold text-zinc-700 dark:text-zinc-300">Ending {metricLabel}</span>
        </div>
        <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100">
          {formatFullCurrency(endingValue, reportingCurrency)}
        </span>
      </div>
    </div>
  )
}

export function MrrMovementChart({ 
  history,
  metric = 'mrr',
  height = 400 
}: MrrMovementChartProps) {
  const isDarkMode = useIsDarkMode()
  const reportingCurrency = useReportingCurrency()

  const isArr = metric === 'arr'
  const metricLabel = isArr ? 'ARR' : 'MRR'

  // Dynamic line color based on dark mode
  const lineColor = isDarkMode ? '#ffffff' : '#0f172a'

  const chartSource = useMemo(() => aggregateMonthly(history || []), [history])

  // Transform data for ARR mode (multiply values by 12)
  const chartData = useMemo(() => {
    if (!isArr) return chartSource
    return chartSource.map(d => ({
      ...d,
      newMrr: d.newMrr * 12,
      reactivationMrr: d.reactivationMrr * 12,
      expansionMrr: d.expansionMrr * 12,
      existingMrr: d.existingMrr * 12,
      fxAdjustmentMrr: d.fxAdjustmentMrr * 12,
      contractionMrr: d.contractionMrr * 12,
      churnedMrr: d.churnedMrr * 12,
      endingMrr: d.endingArr, // Use ARR value for the line
      displayNew: d.displayNew * 12,
      displayReactivation: d.displayReactivation * 12,
      displayExpansion: d.displayExpansion * 12,
      displayExisting: d.displayExisting * 12,
      displayFxAdjustment: d.displayFxAdjustment * 12,
      displayContraction: d.displayContraction * 12,
      displayChurn: d.displayChurn * 12,
    }))
  }, [chartSource, isArr])

  if (!history || history.length === 0 || chartData.length === 0) {
    return (
      <div 
        className="flex items-center justify-center text-zinc-500 dark:text-zinc-400"
        style={{ height }}
      >
        No data available
      </div>
    )
  }

  // Get the latest month data for header display
  const latestMonth = chartData[chartData.length - 1]

  // Calculate bar size based on data length for proper spacing
  const barSize = chartData.length <= 6 ? 60 : chartData.length <= 12 ? 40 : 30

  // Custom label for ending MRR values on the line - show on ALL points
  const renderMrrLabel = (props: RechartsLabelProps) => {
    const x = typeof props.x === 'number' ? props.x : Number(props.x)
    const y = typeof props.y === 'number' ? props.y : Number(props.y)
    const value = typeof props.value === 'number' ? props.value : Number(props.value)

    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(value)) {
      return null
    }
    
    return (
      <text
        x={x}
        y={y - 12}
        fill={isDarkMode ? '#ffffff' : '#18181b'}
        textAnchor="middle"
        fontSize={11}
        fontWeight={700}
      >
        {formatCurrency(value, reportingCurrency)}
      </text>
    )
  }

  // Get the ending value based on metric
  const endingValue = latestMonth ? (isArr ? latestMonth.endingArr : latestMonth.endingMrr) : 0

  return (
    <div className="space-y-4">
      {/* Header with current MRR/ARR and range selector */}
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-muted-foreground mb-1">{metricLabel} Overview</p>
          <div className="flex items-baseline gap-3">
            <span className="text-3xl font-bold">
              {formatFullCurrency(endingValue, reportingCurrency)}
            </span>
            {chartData.length > 0 && (
              <span className="text-sm text-muted-foreground">
                {chartData[0].month} - {chartData[chartData.length - 1].month}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Summary legend bar */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 px-4 bg-muted/50 rounded-lg">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.newMrr }} />
          <span className="text-xs text-muted-foreground">NEW</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.reactivationMrr }} />
          <span className="text-xs text-muted-foreground">REACTIVATIONS</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.expansionMrr }} />
          <span className="text-xs text-muted-foreground">UPGRADES</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.existingMrr }} />
          <span className="text-xs text-muted-foreground">EXISTING</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.fxAdjustmentMrr }} />
          <span className="text-xs text-muted-foreground">FX</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.contractionMrr }} />
          <span className="text-xs text-muted-foreground">DOWNGRADES</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.churnedMrr }} />
          <span className="text-xs text-muted-foreground">CHURN</span>
        </div>
      </div>

      {/* Chart */}
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart
          data={chartData}
          margin={{ top: 20, right: 20, left: 10, bottom: 0 }}
          barCategoryGap="20%"
          stackOffset="sign"
        >
          <CartesianGrid 
            strokeDasharray="3 3" 
            stroke="#e4e4e7" 
            className="dark:stroke-zinc-700"
            vertical={false}
          />
          <XAxis
            dataKey="month"
            tick={{ fill: '#71717a', fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: '#e4e4e7' }}
          />
          <YAxis
            tickFormatter={(value) => formatCurrency(value, reportingCurrency)}
            tick={{ fill: '#71717a', fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={70}
          />
          <Tooltip content={<CustomTooltip metric={metric} />} cursor={{ fill: 'rgba(0,0,0,0.05)' }} />
          <ReferenceLine y={0} stroke="#d4d4d8" strokeWidth={1} />
          
          {/* Stacked positive bars - order matters for stacking (bottom to top) */}
          <Bar 
            dataKey="existingMrr" 
            stackId="stack" 
            fill={COLORS.existingMrr}
            barSize={barSize}
          />
          <Bar
            dataKey="fxAdjustmentMrr"
            stackId="stack"
            fill={COLORS.fxAdjustmentMrr}
            barSize={barSize}
          />
          <Bar 
            dataKey="expansionMrr" 
            stackId="stack" 
            fill={COLORS.expansionMrr}
            barSize={barSize}
          />
          <Bar 
            dataKey="reactivationMrr" 
            stackId="stack" 
            fill={COLORS.reactivationMrr}
            barSize={barSize}
          />
          <Bar 
            dataKey="newMrr" 
            stackId="stack" 
            fill={COLORS.newMrr}
            barSize={barSize}
            radius={[4, 4, 0, 0]}
          />
          
          {/* Stacked negative bars */}
          <Bar 
            dataKey="contractionMrr" 
            stackId="stack" 
            fill={COLORS.contractionMrr}
            barSize={barSize}
          />
          <Bar 
            dataKey="churnedMrr" 
            stackId="stack" 
            fill={COLORS.churnedMrr}
            barSize={barSize}
            radius={[0, 0, 4, 4]}
          />

          {/* MRR line - linear for straight lines, centered on bars */}
          <Line
            type="linear"
            dataKey="endingMrr"
            stroke={lineColor}
            strokeWidth={2.5}
            dot={{ 
              fill: lineColor, 
              r: 6, 
              strokeWidth: 3, 
              stroke: isDarkMode ? '#27272a' : '#fff'
            }}
            activeDot={{ 
              r: 8, 
              fill: lineColor, 
              stroke: isDarkMode ? '#27272a' : '#fff', 
              strokeWidth: 3 
            }}
            name={`Ending ${metricLabel}`}
          >
            <LabelList dataKey="endingMrr" content={renderMrrLabel} />
          </Line>
        </ComposedChart>
      </ResponsiveContainer>

    </div>
  )
}
