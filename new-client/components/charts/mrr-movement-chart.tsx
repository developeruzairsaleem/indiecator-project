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
import { Loader2 } from 'lucide-react'
import { useContextMetrics, type MetricsScope } from '@/lib/hooks/use-metrics'
import type { DailySnapshot } from '@/lib/api'
import { cn } from '@/lib/utils'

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

type MonthRange = '3m' | '6m' | '1y'
type MetricType = 'mrr' | 'arr'

interface MrrMovementChartProps {
  // Context for fetching data independently
  scope: MetricsScope
  projectId: string | null
  integrationId: string | null
  planId: string | null
  metric?: MetricType
  height?: number
}

function formatCurrency(value: number): string {
  const absValue = Math.abs(value)
  if (absValue >= 100000000) {
    return `$${(value / 100000000).toFixed(1)}M`
  }
  if (absValue >= 100000) {
    return `$${(value / 100000).toFixed(0)}K`
  }
  return `$${Math.round(value / 100).toLocaleString()}`
}

function formatFullCurrency(value: number): string {
  return `$${Math.round(Math.abs(value) / 100).toLocaleString()}`
}

function formatMonth(dateStr: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }).toUpperCase()
}

function formatFullMonth(dateStr: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

interface MonthlyData {
  month: string
  date: string
  newMrr: number
  reactivationMrr: number
  expansionMrr: number
  existingMrr: number
  contractionMrr: number
  churnedMrr: number
  endingMrr: number
  endingArr: number
  // For tooltip display
  displayNew: number
  displayReactivation: number
  displayExpansion: number
  displayExisting: number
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
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    
    if (!monthMap.has(monthKey)) {
      monthMap.set(monthKey, [])
    }
    monthMap.get(monthKey)!.push(snapshot)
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
    
    // Ending MRR/ARR is the MRR/ARR at the end of the month (last snapshot)
    const endingMrr = lastSnapshot.mrr
    const endingArr = lastSnapshot.arr
    
    // Calculate existing MRR (MRR that didn't change)
    // Existing = Ending MRR - (New + Reactivation + Expansion - Contraction - Churn)
    const netMovement = newMrr + reactivationMrr + expansionMrr - contractionMrr - churnedMrr
    const existingMrr = endingMrr - netMovement

    result.push({
      month: formatMonth(lastSnapshot.date),
      date: lastSnapshot.date,
      // For chart stacking (positive values stack up, negative down)
      newMrr,
      reactivationMrr,
      expansionMrr,
      existingMrr: Math.max(0, existingMrr),
      contractionMrr: -contractionMrr, // Negative for chart
      churnedMrr: -churnedMrr, // Negative for chart
      endingMrr,
      endingArr,
      // For tooltip display (absolute values)
      displayNew: newMrr,
      displayReactivation: reactivationMrr,
      displayExpansion: expansionMrr,
      displayExisting: Math.max(0, existingMrr),
      displayContraction: contractionMrr,
      displayChurn: churnedMrr,
    })
  })

  return result
}

// Filter data by month range (from the end)
function filterByRange(data: MonthlyData[], range: MonthRange): MonthlyData[] {
  if (data.length === 0) return data
  
  let monthsToShow = 12
  switch (range) {
    case '3m': monthsToShow = 3; break
    case '6m': monthsToShow = 6; break
    case '1y': monthsToShow = 12; break
  }
  
  // Take the last N months from the aggregated data
  return data.slice(-monthsToShow)
}

const COLORS = {
  newMrr: '#14b8a6',        // teal-500
  reactivationMrr: '#22c55e', // green-500
  expansionMrr: '#06b6d4',  // cyan-500
  existingMrr: '#67e8f9',   // cyan-300 (lighter)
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
            +{formatFullCurrency(data.displayNew)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.reactivationMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Reactivations</span>
          </div>
          <span className="font-mono font-medium text-emerald-600">
            +{formatFullCurrency(data.displayReactivation)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.expansionMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Upgrades</span>
          </div>
          <span className="font-mono font-medium text-emerald-600">
            +{formatFullCurrency(data.displayExpansion)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.existingMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Existing</span>
          </div>
          <span className="font-mono font-medium text-zinc-600">
            {formatFullCurrency(data.displayExisting)}
          </span>
        </div>
      </div>

      {/* Negative movements */}
      <div className="space-y-1.5 mb-3 pt-2 border-t border-zinc-100 dark:border-zinc-700">
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.contractionMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Downgrades</span>
          </div>
          <span className="font-mono font-medium text-orange-600">
            -{formatFullCurrency(data.displayContraction)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.churnedMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Churn</span>
          </div>
          <span className="font-mono font-medium text-red-600">
            -{formatFullCurrency(data.displayChurn)}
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
          {formatFullCurrency(endingValue)}
        </span>
      </div>
    </div>
  )
}

export function MrrMovementChart({ 
  scope,
  projectId,
  integrationId,
  planId,
  metric = 'mrr',
  height = 400 
}: MrrMovementChartProps) {
  const [monthRange, setMonthRange] = useState<MonthRange>('1y')
  const isDarkMode = useIsDarkMode()

  const isArr = metric === 'arr'
  const metricLabel = isArr ? 'ARR' : 'MRR'

  // Dynamic line color based on dark mode
  const lineColor = isDarkMode ? '#ffffff' : '#0f172a'

  // Fetch data independently with 'all' period - ignores top-level period selection
  const { data: metrics, isLoading } = useContextMetrics({
    scope,
    projectId,
    integrationId,
    planId,
    period: 'all', // Always fetch all data for this chart
  })

  // First aggregate all data by month
  const allMonthlyData = useMemo(() => {
    if (!metrics?.history) return []
    return aggregateMonthly(metrics.history)
  }, [metrics?.history])

  // Then filter based on selected range
  const filteredData = useMemo(() => {
    return filterByRange(allMonthlyData, monthRange)
  }, [allMonthlyData, monthRange])

  // Transform data for ARR mode (multiply values by 12)
  const chartData = useMemo(() => {
    if (!isArr) return filteredData
    return filteredData.map(d => ({
      ...d,
      newMrr: d.newMrr * 12,
      reactivationMrr: d.reactivationMrr * 12,
      expansionMrr: d.expansionMrr * 12,
      existingMrr: d.existingMrr * 12,
      contractionMrr: d.contractionMrr * 12,
      churnedMrr: d.churnedMrr * 12,
      endingMrr: d.endingArr, // Use ARR value for the line
      displayNew: d.displayNew * 12,
      displayReactivation: d.displayReactivation * 12,
      displayExpansion: d.displayExpansion * 12,
      displayExisting: d.displayExisting * 12,
      displayContraction: d.displayContraction * 12,
      displayChurn: d.displayChurn * 12,
    }))
  }, [filteredData, isArr])

  const rangeOptions: { value: MonthRange; label: string }[] = [
    { value: '3m', label: '3M' },
    { value: '6m', label: '6M' },
    { value: '1y', label: '1Y' },
  ]

  if (isLoading) {
    return (
      <div 
        className="flex items-center justify-center text-zinc-500 dark:text-zinc-400"
        style={{ height }}
      >
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )
  }

  if (!metrics?.history || metrics.history.length === 0 || chartData.length === 0) {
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
  const renderMrrLabel = (props: any) => {
    const { x, y, value } = props
    
    return (
      <text
        x={x}
        y={y - 12}
        fill={isDarkMode ? '#ffffff' : '#18181b'}
        textAnchor="middle"
        fontSize={11}
        fontWeight={700}
      >
        {formatCurrency(value)}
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
              {formatFullCurrency(endingValue)}
            </span>
            {chartData.length > 0 && (
              <span className="text-sm text-muted-foreground">
                {chartData[0].month} - {chartData[chartData.length - 1].month}
              </span>
            )}
          </div>
        </div>

        {/* Range selector */}
        <div className="flex items-center gap-1 bg-muted rounded-lg p-1">
          {rangeOptions.map((option) => (
            <button
              key={option.value}
              onClick={() => setMonthRange(option.value)}
              className={cn(
                "px-3 py-1.5 text-xs font-medium rounded-md transition-colors",
                monthRange === option.value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          ))}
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
            tickFormatter={formatCurrency}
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
