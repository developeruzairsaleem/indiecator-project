'use client'

import { useMemo, useState, useEffect, useRef } from 'react'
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
import type { DailySnapshot, MetricsScopeParams } from '@/lib/api'
import { getMonthKey, formatMonth, formatFullMonth } from '@/lib/chart-utils'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import {
  MetricsDrilldownDialog,
  type MetricsDrilldownBucket,
} from '@/components/dashboard/metrics-drilldown-dialog'
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'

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
  drilldownScope?: MetricsScopeParams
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
  rangeStart: string
  rangeEnd: string
  newMrr: number
  reactivationMrr: number
  expansionMrr: number
  expansionToMrr: number
  expansionFromMrr: number
  billingResumedMrr: number
  existingMrr: number
  fxAdjustmentMrr: number
  contractionMrr: number
  contractionToMrr: number
  contractionFromMrr: number
  churnedMrr: number
  billingSuspendedMrr: number
  endingMrr: number
  endingArr: number
  // For tooltip display
  displayNew: number
  displayReactivation: number
  displayExpansion: number
  displayExpansionTo: number
  displayExpansionFrom: number
  displayBillingResumed: number
  displayExisting: number
  displayFxAdjustment: number
  displayContraction: number
  displayContractionTo: number
  displayContractionFrom: number
  displayChurn: number
  displayBillingSuspended: number
}

// Aggregate daily data into monthly buckets
function aggregateMonthly(data: DailySnapshot[], isPlanScope = false): MonthlyData[] {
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
    const expansionToMrr = snapshots.reduce((sum, s) => sum + (s.expansionToMrr || 0), 0)
    const expansionFromMrr = snapshots.reduce((sum, s) => sum + (s.expansionFromMrr || 0), 0)
    const billingResumedMrr = snapshots.reduce((sum, s) => sum + (s.billingResumedMrr || 0), 0)
    const contractionMrr = snapshots.reduce((sum, s) => sum + (s.contractionMrr || 0), 0)
    const contractionToMrr = snapshots.reduce((sum, s) => sum + (s.contractionToMrr || 0), 0)
    const contractionFromMrr = snapshots.reduce((sum, s) => sum + (s.contractionFromMrr || 0), 0)
    const churnedMrr = snapshots.reduce((sum, s) => sum + (s.churnedMrr || 0), 0)
    const billingSuspendedMrr = snapshots.reduce((sum, s) => sum + (s.billingSuspendedMrr || 0), 0)
    const fxAdjustmentMrr = snapshots.reduce((sum, s) => sum + (s.fxAdjustmentMrr || 0), 0)
    
    // Ending MRR/ARR is the MRR/ARR at the end of the month (last snapshot)
    const endingMrr = lastSnapshot.mrr
    const endingArr = lastSnapshot.arr
    
    // Calculate existing MRR (MRR that didn't change)
    // Existing = Ending MRR - (New + Reactivation + Expansion - Contraction - Churn)
    const netMovement = isPlanScope
      ? newMrr +
        reactivationMrr +
        expansionToMrr +
        contractionToMrr +
        billingResumedMrr -
        expansionFromMrr -
        contractionFromMrr -
        churnedMrr -
        billingSuspendedMrr
      : newMrr +
        reactivationMrr +
        expansionMrr +
        billingResumedMrr -
        contractionMrr -
        churnedMrr -
        billingSuspendedMrr
    const existingMrr = endingMrr - netMovement - fxAdjustmentMrr

    result.push({
      month: formatMonth(lastSnapshot.date),
      date: lastSnapshot.date,
      rangeStart: snapshots[0].date,
      rangeEnd: lastSnapshot.date,
      // For chart stacking (positive values stack up, negative down)
      newMrr,
      reactivationMrr,
      expansionMrr,
      expansionToMrr,
      expansionFromMrr: -expansionFromMrr,
      billingResumedMrr,
      existingMrr: Math.max(0, existingMrr),
      fxAdjustmentMrr,
      contractionMrr: -contractionMrr, // Negative for chart
      contractionToMrr,
      contractionFromMrr: -contractionFromMrr,
      churnedMrr: -churnedMrr, // Negative for chart
      billingSuspendedMrr: -billingSuspendedMrr,
      endingMrr,
      endingArr,
      // For tooltip display (absolute values)
      displayNew: newMrr,
      displayReactivation: reactivationMrr,
      displayExpansion: expansionMrr,
      displayExpansionTo: expansionToMrr,
      displayExpansionFrom: expansionFromMrr,
      displayBillingResumed: billingResumedMrr,
      displayExisting: Math.max(0, existingMrr),
      displayFxAdjustment: fxAdjustmentMrr,
      displayContraction: contractionMrr,
      displayContractionTo: contractionToMrr,
      displayContractionFrom: contractionFromMrr,
      displayChurn: churnedMrr,
      displayBillingSuspended: billingSuspendedMrr,
    })
  })

  return result
}

const COLORS = {
  newMrr: '#14b8a6',        // teal-500
  reactivationMrr: '#22c55e', // green-500
  expansionMrr: '#06b6d4',  // cyan-500
  expansionToMrr: '#10b981', // emerald-500
  expansionFromMrr: '#f97316', // orange-500
  billingResumedMrr: '#0ea5e9', // sky-500
  existingMrr: '#67e8f9',   // cyan-300 (lighter)
  fxAdjustmentMrr: '#d946ef', // fuchsia-500
  contractionMrr: '#f97316', // orange-500
  contractionToMrr: '#3b82f6', // blue-500
  contractionFromMrr: '#ef4444', // red-500
  churnedMrr: '#ef4444',    // red-500
  billingSuspendedMrr: '#0369a1', // sky-700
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
  data?: MonthlyData
  metric: MetricType
  embedded?: boolean
  isPlanScope?: boolean
}

function createBucketFromMonthly(payload: MonthlyData, metric: MetricType): MetricsDrilldownBucket {
  const isArr = metric === 'arr'
  return {
    label: formatFullMonth(payload.date),
    rangeStart: payload.rangeStart,
    rangeEnd: payload.rangeEnd,
    primaryValue: isArr ? payload.endingArr : payload.endingMrr,
    previousValue: undefined,
    newMrr: isArr ? payload.displayNew / 12 : payload.displayNew,
    expansionMrr: isArr ? payload.displayExpansion / 12 : payload.displayExpansion,
    expansionToMrr: isArr ? payload.displayExpansionTo / 12 : payload.displayExpansionTo,
    expansionFromMrr: isArr ? payload.displayExpansionFrom / 12 : payload.displayExpansionFrom,
    contractionMrr: isArr ? payload.displayContraction / 12 : payload.displayContraction,
    contractionToMrr: isArr ? payload.displayContractionTo / 12 : payload.displayContractionTo,
    contractionFromMrr: isArr ? payload.displayContractionFrom / 12 : payload.displayContractionFrom,
    churnedMrr: isArr ? payload.displayChurn / 12 : payload.displayChurn,
    reactivationMrr: isArr ? payload.displayReactivation / 12 : payload.displayReactivation,
    billingSuspendedMrr: isArr ? payload.displayBillingSuspended / 12 : payload.displayBillingSuspended,
    billingResumedMrr: isArr ? payload.displayBillingResumed / 12 : payload.displayBillingResumed,
    fxAdjustmentMrr: isArr ? payload.displayFxAdjustment / 12 : payload.displayFxAdjustment,
  }
}

function CustomTooltip({ active, payload, data, metric, embedded = false, isPlanScope = false }: CustomTooltipProps) {
  const reportingCurrency = useReportingCurrency()
  if (!data && (!active || !payload?.length)) {
    return null
  }
  const resolvedData = data || payload?.[0]?.payload
  if (!resolvedData) {
    return null
  }
  const isArr = metric === 'arr'
  const metricLabel = isArr ? 'ARR' : 'MRR'
  // Data is already transformed for ARR mode, so use endingMrr (which holds ARR value in ARR mode)
  const endingValue = resolvedData.endingMrr

  return (
    <div className={embedded ? 'space-y-3' : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[240px]'}>
      <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100 mb-3 pb-2 border-b border-zinc-200 dark:border-zinc-700">
        {formatFullMonth(resolvedData.date)}
      </p>
      
      {/* Positive movements */}
      <div className="space-y-1.5 mb-3">
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.newMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">New</span>
          </div>
          <span className="font-mono font-medium text-emerald-600">
            +{formatFullCurrency(resolvedData.displayNew, reportingCurrency)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.reactivationMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Reactivations</span>
          </div>
          <span className="font-mono font-medium text-emerald-600">
            +{formatFullCurrency(resolvedData.displayReactivation, reportingCurrency)}
          </span>
        </div>
        {isPlanScope ? (
          <>
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.expansionToMrr }} />
                <span className="text-zinc-600 dark:text-zinc-400">Upgrades In</span>
              </div>
              <span className="font-mono font-medium text-emerald-700">
                +{formatFullCurrency(resolvedData.displayExpansionTo, reportingCurrency)}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.contractionToMrr }} />
                <span className="text-zinc-600 dark:text-zinc-400">Downgrades In</span>
              </div>
              <span className="font-mono font-medium text-blue-600">
                +{formatFullCurrency(resolvedData.displayContractionTo, reportingCurrency)}
              </span>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.expansionMrr }} />
              <span className="text-zinc-600 dark:text-zinc-400">Upgrades</span>
            </div>
            <span className="font-mono font-medium text-emerald-600">
              +{formatFullCurrency(resolvedData.displayExpansion, reportingCurrency)}
            </span>
          </div>
        )}
        {resolvedData.displayBillingResumed !== 0 ? (
          <div className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.billingResumedMrr }} />
              <span className="text-zinc-600 dark:text-zinc-400">Billing Resumed</span>
            </div>
            <span className="font-mono font-medium text-sky-600">
              +{formatFullCurrency(resolvedData.displayBillingResumed, reportingCurrency)}
            </span>
          </div>
        ) : null}
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.existingMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Existing</span>
          </div>
          <span className="font-mono font-medium text-zinc-600">
            {formatFullCurrency(resolvedData.displayExisting, reportingCurrency)}
          </span>
        </div>
        {resolvedData.displayFxAdjustment !== 0 ? (
          <div className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.fxAdjustmentMrr }} />
              <span className="text-zinc-600 dark:text-zinc-400">FX Revaluation</span>
            </div>
            <span className={`font-mono font-medium ${resolvedData.displayFxAdjustment >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
              {resolvedData.displayFxAdjustment >= 0 ? '+' : '-'}
              {formatFullCurrency(resolvedData.displayFxAdjustment, reportingCurrency)}
            </span>
          </div>
        ) : null}
      </div>

      {/* Negative movements */}
      <div className="space-y-1.5 mb-3 pt-2 border-t border-zinc-100 dark:border-zinc-700">
        {isPlanScope ? (
          <>
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.expansionFromMrr }} />
                <span className="text-zinc-600 dark:text-zinc-400">Upgrades Out</span>
              </div>
              <span className="font-mono font-medium text-orange-600">
                -{formatFullCurrency(resolvedData.displayExpansionFrom, reportingCurrency)}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.contractionFromMrr }} />
                <span className="text-zinc-600 dark:text-zinc-400">Downgrades Out</span>
              </div>
              <span className="font-mono font-medium text-red-600">
                -{formatFullCurrency(resolvedData.displayContractionFrom, reportingCurrency)}
              </span>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.contractionMrr }} />
              <span className="text-zinc-600 dark:text-zinc-400">Downgrades</span>
            </div>
            <span className="font-mono font-medium text-orange-600">
              -{formatFullCurrency(resolvedData.displayContraction, reportingCurrency)}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.churnedMrr }} />
            <span className="text-zinc-600 dark:text-zinc-400">Churn</span>
          </div>
          <span className="font-mono font-medium text-red-600">
            -{formatFullCurrency(resolvedData.displayChurn, reportingCurrency)}
          </span>
        </div>
        {resolvedData.displayBillingSuspended !== 0 ? (
          <div className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.billingSuspendedMrr }} />
              <span className="text-zinc-600 dark:text-zinc-400">Billing Suspended</span>
            </div>
            <span className="font-mono font-medium text-sky-700">
              -{formatFullCurrency(resolvedData.displayBillingSuspended, reportingCurrency)}
            </span>
          </div>
        ) : null}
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
  height = 400,
  drilldownScope,
}: MrrMovementChartProps) {
  const isDarkMode = useIsDarkMode()
  const reportingCurrency = useReportingCurrency()
  const [selectedBucket, setSelectedBucket] = useState<MetricsDrilldownBucket | null>(null)
  const chartContainerRef = useRef<HTMLDivElement | null>(null)
  const selection = useChartSelection<MonthlyData>({
    getKey: (value) => `${value.rangeStart}:${value.rangeEnd}:${value.date}`,
  })

  const isArr = metric === 'arr'
  const isPlanScope = drilldownScope?.scope === 'plan'
  const metricLabel = isArr ? 'ARR' : 'MRR'

  // Dynamic line color based on dark mode
  const lineColor = isDarkMode ? '#ffffff' : '#0f172a'

  const chartSource = useMemo(() => aggregateMonthly(history || [], isPlanScope), [history, isPlanScope])

  // Transform data for ARR mode (multiply values by 12)
  const chartData = useMemo(() => {
    if (!isArr) return chartSource
    return chartSource.map(d => ({
      ...d,
      newMrr: d.newMrr * 12,
      reactivationMrr: d.reactivationMrr * 12,
      expansionMrr: d.expansionMrr * 12,
      expansionToMrr: d.expansionToMrr * 12,
      expansionFromMrr: d.expansionFromMrr * 12,
      billingResumedMrr: d.billingResumedMrr * 12,
      existingMrr: d.existingMrr * 12,
      fxAdjustmentMrr: d.fxAdjustmentMrr * 12,
      contractionMrr: d.contractionMrr * 12,
      contractionToMrr: d.contractionToMrr * 12,
      contractionFromMrr: d.contractionFromMrr * 12,
      churnedMrr: d.churnedMrr * 12,
      billingSuspendedMrr: d.billingSuspendedMrr * 12,
      endingMrr: d.endingArr, // Use ARR value for the line
      displayNew: d.displayNew * 12,
      displayReactivation: d.displayReactivation * 12,
      displayExpansion: d.displayExpansion * 12,
      displayExpansionTo: d.displayExpansionTo * 12,
      displayExpansionFrom: d.displayExpansionFrom * 12,
      displayBillingResumed: d.displayBillingResumed * 12,
      displayExisting: d.displayExisting * 12,
      displayFxAdjustment: d.displayFxAdjustment * 12,
      displayContraction: d.displayContraction * 12,
      displayContractionTo: d.displayContractionTo * 12,
      displayContractionFrom: d.displayContractionFrom * 12,
      displayChurn: d.displayChurn * 12,
      displayBillingSuspended: d.displayBillingSuspended * 12,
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
        {isPlanScope ? (
          <>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.expansionToMrr }} />
              <span className="text-xs text-muted-foreground">UPGRADES IN</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.contractionToMrr }} />
              <span className="text-xs text-muted-foreground">DOWNGRADES IN</span>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.expansionMrr }} />
            <span className="text-xs text-muted-foreground">UPGRADES</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.billingResumedMrr }} />
          <span className="text-xs text-muted-foreground">BILLING RESUMED</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.existingMrr }} />
          <span className="text-xs text-muted-foreground">EXISTING</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.fxAdjustmentMrr }} />
          <span className="text-xs text-muted-foreground">FX REVALUATION</span>
        </div>
        {isPlanScope ? (
          <>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.expansionFromMrr }} />
              <span className="text-xs text-muted-foreground">UPGRADES OUT</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.contractionFromMrr }} />
              <span className="text-xs text-muted-foreground">DOWNGRADES OUT</span>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.contractionMrr }} />
            <span className="text-xs text-muted-foreground">DOWNGRADES</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.churnedMrr }} />
          <span className="text-xs text-muted-foreground">CHURN</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.billingSuspendedMrr }} />
          <span className="text-xs text-muted-foreground">BILLING SUSPENDED</span>
        </div>
      </div>
      {/* Chart */}
      <div ref={chartContainerRef} className="relative">
        <ResponsiveContainer width="100%" height={height}>
          <ComposedChart
            data={chartData}
            margin={{ top: 20, right: 20, left: 10, bottom: 0 }}
            barCategoryGap="20%"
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
            <Tooltip
              content={
                <CustomTooltip
                  metric={metric}
                  isPlanScope={isPlanScope}
                />
              }
              wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
              allowEscapeViewBox={{ x: true, y: true }}
              cursor={{ fill: 'rgba(0,0,0,0.05)' }}
            />
          <ReferenceLine y={0} stroke="#d4d4d8" strokeWidth={1} />
          
          {/* Stacked positive bars - order matters for stacking (bottom to top) */}
          <Bar 
            dataKey="existingMrr" 
            stackId="stack" 
            fill={COLORS.existingMrr}
            barSize={barSize}
          />
          <Bar
            dataKey="billingResumedMrr"
            stackId="stack"
            fill={COLORS.billingResumedMrr}
            barSize={barSize}
          />
          <Bar
            dataKey="fxAdjustmentMrr"
            stackId="stack"
            fill={COLORS.fxAdjustmentMrr}
            barSize={barSize}
          />
          {isPlanScope ? (
            <>
              <Bar
                dataKey="contractionToMrr"
                stackId="stack"
                fill={COLORS.contractionToMrr}
                barSize={barSize}
              />
              <Bar
                dataKey="expansionToMrr"
                stackId="stack"
                fill={COLORS.expansionToMrr}
                barSize={barSize}
              />
            </>
          ) : (
            <Bar
              dataKey="expansionMrr"
              stackId="stack"
              fill={COLORS.expansionMrr}
              barSize={barSize}
            />
          )}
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
          {isPlanScope ? (
            <>
              <Bar
                dataKey="expansionFromMrr"
                stackId="stack"
                fill={COLORS.expansionFromMrr}
                barSize={barSize}
              />
              <Bar
                dataKey="contractionFromMrr"
                stackId="stack"
                fill={COLORS.contractionFromMrr}
                barSize={barSize}
              />
            </>
          ) : (
            <Bar
              dataKey="contractionMrr"
              stackId="stack"
              fill={COLORS.contractionMrr}
              barSize={barSize}
            />
          )}
          <Bar 
            dataKey="churnedMrr" 
            stackId="stack" 
            fill={COLORS.churnedMrr}
            barSize={barSize}
          />
          <Bar
            dataKey="billingSuspendedMrr"
            stackId="stack"
            fill={COLORS.billingSuspendedMrr}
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

        {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
          <ChartSelectionPopover
            anchor={selection.pinnedPoint}
            containerRef={chartContainerRef}
            label={formatFullMonth(selection.pinnedData.date)}
            subtitle={
              isPlanScope
                ? `Open the exact ${metricLabel.toLowerCase()} plan flow, customers, plans, and FX behind this month.`
                : `Open the exact ${metricLabel.toLowerCase()} movements, customers, plans, and FX behind this month.`
            }
            details={<CustomTooltip data={selection.pinnedData} metric={metric} embedded isPlanScope={isPlanScope} />}
            actions={[
              {
                label: 'Drill down',
                onClick: () => {
                  setSelectedBucket(createBucketFromMonthly(selection.pinnedData!, metric))
                },
              },
            ]}
            onClose={selection.clearPinned}
          />
        ) : null}
      </div>

      <p className="text-xs text-center text-muted-foreground">
        Hover to preview. Click a month to pin it and inspect the exact movement rows and FX contributors behind that bucket.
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
