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
import { Loader2 } from 'lucide-react'
import type { MetricsScopeParams } from '@/lib/api'
import { useCashflowBreakdown, type MetricsScope } from '@/lib/hooks/use-metrics'
import type { MetricsDateInput } from '@/lib/date-range'
import { getPresetDateBounds } from '@/lib/date-range'
import { cn } from '@/lib/utils'
import { formatMonth, formatFullMonth } from '@/lib/chart-utils'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { ChartSelectionPopover } from '@/components/charts/chart-selection-popover'
import { useChartSelection } from '@/components/charts/use-chart-selection'
import {
  CashflowDrilldownDialog,
  type CashflowDrilldownBucket,
} from '@/components/dashboard/cashflow-drilldown-dialog'

const EMPTY_MONTHLY_BREAKDOWN: MonthlyCashflow[] = []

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

interface CashflowMovementChartProps {
    scope: MetricsScope
    projectId: string | null
    integrationId: string | null
    planId?: string | null
    dateRange?: MetricsDateInput
    height?: number
}

function formatCurrency(value: number, currency: string): string {
    return formatMinorCurrencyCompact(value, currency)
}

function formatFullCurrency(value: number, currency: string): string {
    return formatMinorCurrency(Math.abs(value), currency)
}

function generateMonthRange(startMonth: string, endMonth: string): string[] {
    const months: string[] = []
    const [startYear, startM] = startMonth.split('-').map(Number)
    const [endYear, endM] = endMonth.split('-').map(Number)

    let currentYear = startYear
    let currentMonth = startM

    while (currentYear < endYear || (currentYear === endYear && currentMonth <= endM)) {
        months.push(`${currentYear}-${String(currentMonth).padStart(2, '0')}`)
        currentMonth++
        if (currentMonth > 12) {
            currentMonth = 1
            currentYear++
        }
    }

    return months
}

interface ChartData {
    month: string
    monthKey: string
    rangeStart: string
    rangeEnd: string
    yearlyGross: number
    monthlyGross: number
    onetimeGross: number
    grossRevenue: number
    fees: number
    refunds: number
    netCash: number
    isPlanLevel: boolean
    displayYearly: number
    displayMonthly: number
    displayOnetime: number
    displayGrossRevenue: number
    displayFees: number
    displayRefunds: number
}

interface MonthlyCashflow {
    month: string
    yearlyGross?: number
    monthlyGross?: number
    onetimeGross?: number
    grossRevenue?: number
    fees: number
    refunds: number
    netCash: number
}

function resolveMonthBounds(
    dateRange: MetricsDateInput | undefined,
    data: MonthlyCashflow[]
): { startMonth: string; endMonth: string } | null {
    if (typeof dateRange === 'string') {
        if (dateRange === 'all') {
            if (data.length === 0) return null
            const sortedMonths = data.map((item) => item.month).sort()
            return {
                startMonth: sortedMonths[0],
                endMonth: sortedMonths[sortedMonths.length - 1],
            }
        }

        const bounds = getPresetDateBounds(dateRange)
        if (!bounds.startDate || !bounds.endDate) return null
        return {
            startMonth: bounds.startDate.slice(0, 7),
            endMonth: bounds.endDate.slice(0, 7),
        }
    }

    if (dateRange?.startDate && dateRange?.endDate) {
        return {
            startMonth: dateRange.startDate.slice(0, 7),
            endMonth: dateRange.endDate.slice(0, 7),
        }
    }

    if (dateRange?.period) {
        if (dateRange.period === 'custom') return null
        return resolveMonthBounds(dateRange.period, data)
    }

    if (data.length === 0) return null

    const sortedMonths = data.map((item) => item.month).sort()
    return {
        startMonth: sortedMonths[0],
        endMonth: sortedMonths[sortedMonths.length - 1],
    }
}

function transformData(
    data: MonthlyCashflow[],
    dateRange: MetricsDateInput | undefined,
    isPlanLevel: boolean
): ChartData[] {
    if (!data || data.length === 0) return []

    const bounds = resolveMonthBounds(dateRange, data)
    if (!bounds) return []
    const { startMonth, endMonth } = bounds

    const allMonths = generateMonthRange(startMonth, endMonth)
    const dataMap = new Map<string, MonthlyCashflow>()
    for (const item of data) {
        dataMap.set(item.month, item)
    }

    return allMonths.map(monthKey => {
        const item = dataMap.get(monthKey)
        const rangeStart = `${monthKey}-01`
        const [year, month] = monthKey.split('-').map(Number)
        const rangeEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)

        if (item) {
            return {
                month: formatMonth(`${monthKey}-01`),
                monthKey,
                rangeStart,
                rangeEnd,
                yearlyGross: item.yearlyGross || 0,
                monthlyGross: item.monthlyGross || 0,
                onetimeGross: item.onetimeGross || 0,
                grossRevenue: item.grossRevenue || 0,
                fees: -item.fees,
                refunds: -item.refunds,
                netCash: item.netCash,
                isPlanLevel,
                displayYearly: item.yearlyGross || 0,
                displayMonthly: item.monthlyGross || 0,
                displayOnetime: item.onetimeGross || 0,
                displayGrossRevenue: item.grossRevenue || 0,
                displayFees: item.fees,
                displayRefunds: item.refunds,
            }
        }

        return {
            month: formatMonth(`${monthKey}-01`),
            monthKey,
            rangeStart,
            rangeEnd,
            yearlyGross: 0,
            monthlyGross: 0,
            onetimeGross: 0,
            grossRevenue: 0,
            fees: 0,
            refunds: 0,
            netCash: 0,
            isPlanLevel,
            displayYearly: 0,
            displayMonthly: 0,
            displayOnetime: 0,
            displayGrossRevenue: 0,
            displayFees: 0,
            displayRefunds: 0,
        }
    })
}

function calculateTotals(chartData: ChartData[]): {
    totalNetCash: number
    totalGross: number
    totalFees: number
    totalRefunds: number
} {
    return chartData.reduce((acc, item) => ({
        totalNetCash: acc.totalNetCash + item.netCash,
        totalGross: acc.totalGross + item.yearlyGross + item.monthlyGross + item.onetimeGross + item.grossRevenue,
        totalFees: acc.totalFees + item.displayFees,
        totalRefunds: acc.totalRefunds + item.displayRefunds,
    }), { totalNetCash: 0, totalGross: 0, totalFees: 0, totalRefunds: 0 })
}

const COLORS = {
    yearlyGross: '#8b5cf6',
    monthlyGross: '#3b82f6',
    onetimeGross: '#14b8a6',
    fees: '#ef4444',
    refunds: '#f97316',
    netCashLine: '#0f172a',
}

function buildBucket(data: ChartData): CashflowDrilldownBucket {
    return {
      label: data.month,
      rangeStart: data.rangeStart,
      rangeEnd: data.rangeEnd,
      grossRevenue: data.isPlanLevel
        ? data.displayGrossRevenue
        : data.displayYearly + data.displayMonthly + data.displayOnetime,
      yearlyGross: data.displayYearly,
      monthlyGross: data.displayMonthly,
      onetimeGross: data.displayOnetime,
      fees: data.displayFees,
      refunds: data.displayRefunds,
      netCash: data.netCash,
    }
}

function TooltipBody({ data, currency, embedded = false }: { data: ChartData, currency: string, embedded?: boolean }) {
    const isPlanLevel = data.isPlanLevel

    const content = (
      <>
        <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100 mb-3 pb-2 border-b border-zinc-200 dark:border-zinc-700">
          {formatFullMonth(`${data.monthKey}-01`)}
        </p>

        <div className="space-y-1.5 mb-3">
          {isPlanLevel ? (
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: '#10B981' }} />
                <span className="text-zinc-600 dark:text-zinc-400">Gross Revenue</span>
              </div>
              <span className="font-mono font-medium text-emerald-600">
                +{formatFullCurrency(data.displayGrossRevenue, currency)}
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.yearlyGross }} />
                  <span className="text-zinc-600 dark:text-zinc-400">Yearly Subs</span>
                </div>
                <span className="font-mono font-medium text-emerald-600">
                  +{formatFullCurrency(data.displayYearly, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.monthlyGross }} />
                  <span className="text-zinc-600 dark:text-zinc-400">Monthly Subs</span>
                </div>
                <span className="font-mono font-medium text-emerald-600">
                  +{formatFullCurrency(data.displayMonthly, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.onetimeGross }} />
                  <span className="text-zinc-600 dark:text-zinc-400">One-time</span>
                </div>
                <span className="font-mono font-medium text-emerald-600">
                  +{formatFullCurrency(data.displayOnetime, currency)}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="space-y-1.5 mb-3 pt-2 border-t border-zinc-100 dark:border-zinc-700">
          <div className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.fees }} />
              <span className="text-zinc-600 dark:text-zinc-400">Fees</span>
            </div>
            <span className="font-mono font-medium text-red-600">
              -{formatFullCurrency(data.displayFees, currency)}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.refunds }} />
              <span className="text-zinc-600 dark:text-zinc-400">Refunds</span>
            </div>
            <span className="font-mono font-medium text-orange-600">
              -{formatFullCurrency(data.displayRefunds, currency)}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between text-sm pt-2 border-t border-zinc-200 dark:border-zinc-700">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-zinc-900 dark:bg-white border-2 border-white dark:border-zinc-800" />
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">Net Cash</span>
          </div>
          <span className={cn(
              'font-mono font-bold',
              data.netCash >= 0 ? 'text-emerald-600' : 'text-red-600'
          )}>
              {data.netCash >= 0 ? '+' : ''}{formatFullCurrency(data.netCash, currency)}
          </span>
        </div>
      </>
    )

    if (embedded) {
      return content
    }

    return (
      <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-xl p-4 min-w-[240px]">
        {content}
      </div>
    )
}

interface CustomTooltipProps {
    active?: boolean
    payload?: Array<{
        payload: ChartData
    }>
    label?: string
    currency: string
}

function CustomTooltip({ active, payload, currency }: CustomTooltipProps) {
    if (!active || !payload || !payload.length) {
        return null
    }

    return <TooltipBody data={payload[0].payload} currency={currency} />
}

export function CashflowMovementChart({
    scope,
    projectId,
    integrationId,
    planId,
    dateRange = '1y',
    height = 400
}: CashflowMovementChartProps) {
    const isDarkMode = useIsDarkMode()
    const reportingCurrency = useReportingCurrency()
    const [selectedBucket, setSelectedBucket] = useState<CashflowDrilldownBucket | null>(null)
    const chartContainerRef = useRef<HTMLDivElement | null>(null)
    const selection = useChartSelection<ChartData>({
      getKey: (value) => `${value.rangeStart}:${value.rangeEnd}:${value.monthKey}`,
    })

    const lineColor = isDarkMode ? '#ffffff' : '#0f172a'

    const { data: breakdownData, isLoading, error } = useCashflowBreakdown({
        scope,
        projectId,
        integrationId,
        planId,
        dateRange,
    })

    const monthlyBreakdown = breakdownData?.monthly ?? EMPTY_MONTHLY_BREAKDOWN
    const chartData = useMemo(() => {
        return transformData(monthlyBreakdown, dateRange, scope === 'plan')
    }, [monthlyBreakdown, dateRange, scope])

    const totals = useMemo(() => calculateTotals(chartData), [chartData])

    const drilldownScope: MetricsScopeParams | null = useMemo(() => {
      if (scope === 'integration' && integrationId) return { scope: 'integration', integrationId }
      if (scope === 'plan' && planId) return { scope: 'plan', planId }
      if (scope === 'project' && projectId) return { scope: 'project', projectId }
      if (scope === 'portfolio') return { scope: 'portfolio' }
      return null
    }, [integrationId, planId, projectId, scope])

    if (isLoading) {
        return (
            <div className="flex items-center justify-center text-zinc-500 dark:text-zinc-400" style={{ height }}>
                <Loader2 className="h-6 w-6 animate-spin" />
            </div>
        )
    }

    if (error) {
        return (
            <div className="flex flex-col items-center justify-center text-zinc-500 dark:text-zinc-400" style={{ height }}>
                <p>Error loading data</p>
                <p className="text-xs text-muted-foreground">{error.message}</p>
            </div>
        )
    }

    if (!breakdownData?.monthly || chartData.length === 0) {
        return (
            <div className="flex items-center justify-center text-zinc-500 dark:text-zinc-400" style={{ height }}>
                No cashflow data available
            </div>
        )
    }

    const barSize = chartData.length <= 6 ? 60 : chartData.length <= 12 ? 40 : 30

    const renderNetCashLabel = (props: RechartsLabelProps) => {
        const x = typeof props.x === 'number' ? props.x : Number(props.x)
        const y = typeof props.y === 'number' ? props.y : Number(props.y)
        const value = typeof props.value === 'number' ? props.value : Number(props.value)

        if (!Number.isFinite(value) || !Number.isFinite(x) || !Number.isFinite(y) || value === 0) return null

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

    return (
        <div className="space-y-4">
            <div className="flex items-start justify-between">
                <div>
                    <p className="text-sm text-muted-foreground mb-1">Total Net Cashflow</p>
                    <div className="flex items-baseline gap-3">
                        <span className={cn(
                            'text-3xl font-bold',
                            totals.totalNetCash >= 0 ? 'text-emerald-600' : 'text-red-600'
                        )}>
                            {totals.totalNetCash >= 0 ? '+' : '-'}{formatFullCurrency(totals.totalNetCash, reportingCurrency)}
                        </span>
                        {chartData.length > 0 && (
                            <span className="text-sm text-muted-foreground">
                                {chartData[0].month} - {chartData[chartData.length - 1].month}
                            </span>
                        )}
                    </div>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 px-4 bg-muted/50 rounded-lg">
                {scope === 'plan' ? (
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: '#10B981' }} />
                        <span className="text-xs text-muted-foreground">GROSS REVENUE</span>
                    </div>
                ) : (
                    <>
                        <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.yearlyGross }} />
                            <span className="text-xs text-muted-foreground">YEARLY SUBS</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.monthlyGross }} />
                            <span className="text-xs text-muted-foreground">MONTHLY SUBS</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.onetimeGross }} />
                            <span className="text-xs text-muted-foreground">ONE-TIME</span>
                        </div>
                    </>
                )}
                <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.fees }} />
                    <span className="text-xs text-muted-foreground">FEES</span>
                </div>
                <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: COLORS.refunds }} />
                    <span className="text-xs text-muted-foreground">REFUNDS</span>
                </div>
            </div>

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
                          content={<CustomTooltip currency={reportingCurrency} />}
                          wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
                          allowEscapeViewBox={{ x: true, y: true }}
                          cursor={{ fill: 'rgba(0,0,0,0.05)' }}
                        />
                        <ReferenceLine y={0} stroke="#d4d4d8" strokeWidth={1} />

                        {scope === 'plan' ? (
                            <Bar dataKey="grossRevenue" stackId="stack" fill="#10B981" barSize={barSize} radius={[4, 4, 0, 0]} />
                        ) : (
                            <>
                                <Bar dataKey="onetimeGross" stackId="stack" fill={COLORS.onetimeGross} barSize={barSize} />
                                <Bar dataKey="monthlyGross" stackId="stack" fill={COLORS.monthlyGross} barSize={barSize} />
                                <Bar dataKey="yearlyGross" stackId="stack" fill={COLORS.yearlyGross} barSize={barSize} radius={[4, 4, 0, 0]} />
                            </>
                        )}

                        <Bar dataKey="fees" stackId="stack" fill={COLORS.fees} barSize={barSize} />
                        <Bar dataKey="refunds" stackId="stack" fill={COLORS.refunds} barSize={barSize} radius={[0, 0, 4, 4]} />

                        <Line
                            type="linear"
                            dataKey="netCash"
                            stroke={lineColor}
                            strokeWidth={2.5}
                            dot={{
                                fill: lineColor,
                                r: 6,
                                strokeWidth: 3,
                                stroke: isDarkMode ? '#27272a' : '#fff',
                                style: { cursor: 'pointer' },
                            }}
                            activeDot={{
                                r: 8,
                                fill: lineColor,
                                stroke: isDarkMode ? '#27272a' : '#fff',
                                strokeWidth: 3,
                                style: { cursor: 'pointer' },
                            }}
                            name="Net Cash"
                        >
                            <LabelList dataKey="netCash" content={renderNetCashLabel} />
                        </Line>
                    </ComposedChart>
                </ResponsiveContainer>

                {selection.pinnedData && selection.pinnedPoint && drilldownScope ? (
                  <ChartSelectionPopover
                    anchor={selection.pinnedPoint}
                    containerRef={chartContainerRef}
                    label={selection.pinnedData.month}
                    subtitle="Open the exact customers, plans, fees, refunds, and net cash behind this bucket."
                    details={<TooltipBody data={selection.pinnedData} currency={reportingCurrency} embedded />}
                    actions={[
                      {
                        label: 'Drill down',
                        onClick: () => setSelectedBucket(buildBucket(selection.pinnedData!)),
                      },
                    ]}
                    onClose={selection.clearPinned}
                  />
                ) : null}
            </div>

            <p className="text-xs text-center text-muted-foreground">
              Hover to preview. Click a month to pin it and inspect the actual charge rows behind that bucket.
            </p>

            <CashflowDrilldownDialog
              open={Boolean(selectedBucket && drilldownScope)}
              onClose={() => setSelectedBucket(null)}
              scope={drilldownScope || { scope: 'portfolio' }}
              bucket={selectedBucket}
            />
        </div>
    )
}
