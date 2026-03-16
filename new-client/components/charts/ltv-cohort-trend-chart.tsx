'use client'

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { LtvAnalyticsTrendPoint } from '@/lib/api'
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'

interface LtvCohortTrendChartProps {
  data: LtvAnalyticsTrendPoint[]
  height?: number
}

interface TooltipProps {
  active?: boolean
  payload?: Array<{ payload: LtvAnalyticsTrendPoint }>
}

function CustomTooltip({ active, payload }: TooltipProps) {
  const reportingCurrency = useReportingCurrency()
  if (!active || !payload?.length) return null

  const point = payload[0].payload

  return (
    <div className="min-w-[230px] rounded-lg border border-zinc-200 bg-white p-4 shadow-xl dark:border-zinc-700 dark:bg-zinc-800">
      <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">{point.bucket}</p>
      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-zinc-600 dark:text-zinc-400">New Customers</span>
          <span className="font-semibold text-indigo-600">{point.newCustomers.toLocaleString()}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-zinc-600 dark:text-zinc-400">Cohort Avg LTV</span>
          <span className="font-semibold text-blue-600">{formatMinorCurrency(point.cohortAverageLtv, reportingCurrency)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-zinc-600 dark:text-zinc-400">Cohort Median LTV</span>
          <span className="font-semibold text-emerald-600">{formatMinorCurrency(point.cohortMedianLtv, reportingCurrency)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-zinc-600 dark:text-zinc-400">Cohort Total LTV</span>
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">{formatMinorCurrency(point.cohortTotalLtv, reportingCurrency)}</span>
        </div>
      </div>
    </div>
  )
}

export function LtvCohortTrendChart({ data, height = 340 }: LtvCohortTrendChartProps) {
  const reportingCurrency = useReportingCurrency()
  if (!data.length) {
    return (
      <div className="flex items-center justify-center text-zinc-500 dark:text-zinc-400" style={{ height }}>
        No data available
      </div>
    )
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid
          strokeDasharray="3 3"
          stroke="#e4e4e7"
          className="dark:stroke-zinc-700"
          vertical={false}
        />
        <XAxis
          dataKey="bucket"
          tick={{ fill: '#71717a', fontSize: 12 }}
          tickLine={false}
          axisLine={{ stroke: '#e4e4e7' }}
          minTickGap={30}
        />
        <YAxis
          yAxisId="currency"
          tickFormatter={(value) => formatMinorCurrency(value, reportingCurrency)}
          tick={{ fill: '#71717a', fontSize: 12 }}
          tickLine={false}
          axisLine={false}
          width={60}
        />
        <YAxis
          yAxisId="count"
          orientation="right"
          tickFormatter={(value) => value.toLocaleString()}
          tick={{ fill: '#71717a', fontSize: 12 }}
          tickLine={false}
          axisLine={false}
          width={45}
        />
        <Tooltip content={<CustomTooltip />} />
        <Bar
          yAxisId="count"
          dataKey="newCustomers"
          fill="#6366f1"
          fillOpacity={0.25}
          stroke="#6366f1"
          radius={[4, 4, 0, 0]}
          name="New Customers"
        />
        <Line
          yAxisId="currency"
          type="monotone"
          dataKey="cohortAverageLtv"
          stroke="#3b82f6"
          strokeWidth={2.5}
          dot={{ fill: '#3b82f6', r: 3 }}
          activeDot={{ r: 5, fill: '#3b82f6' }}
          name="Cohort Avg"
        />
        <Line
          yAxisId="currency"
          type="monotone"
          dataKey="cohortMedianLtv"
          stroke="#10b981"
          strokeWidth={2.5}
          dot={{ fill: '#10b981', r: 3 }}
          activeDot={{ r: 5, fill: '#10b981' }}
          name="Cohort Median"
        />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
