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
import type { LtvAnalyticsDistributionBand } from '@/lib/api'
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'

interface LtvDistributionChartProps {
  data: LtvAnalyticsDistributionBand[]
  height?: number
}

interface TooltipProps {
  active?: boolean
  payload?: Array<{ payload: LtvAnalyticsDistributionBand }>
}

function CustomTooltip({ active, payload }: TooltipProps) {
  const reportingCurrency = useReportingCurrency()
  if (!active || !payload?.length) return null

  const point = payload[0].payload

  return (
    <div className="min-w-[210px] rounded-lg border border-zinc-200 bg-white p-4 shadow-xl dark:border-zinc-700 dark:bg-zinc-800">
      <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">Band: {point.band}</p>
      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-zinc-600 dark:text-zinc-400">Customers</span>
          <span className="font-semibold text-blue-600">{point.customers.toLocaleString()}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-zinc-600 dark:text-zinc-400">Total LTV</span>
          <span className="font-semibold text-emerald-600">{formatMinorCurrency(point.totalLtv, reportingCurrency)}</span>
        </div>
      </div>
    </div>
  )
}

export function LtvDistributionChart({ data, height = 320 }: LtvDistributionChartProps) {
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
          dataKey="band"
          tick={{ fill: '#71717a', fontSize: 12 }}
          tickLine={false}
          axisLine={{ stroke: '#e4e4e7' }}
          minTickGap={20}
        />
        <YAxis
          yAxisId="count"
          tickFormatter={(value) => value.toLocaleString()}
          tick={{ fill: '#71717a', fontSize: 12 }}
          tickLine={false}
          axisLine={false}
          width={50}
        />
        <YAxis
          yAxisId="value"
          orientation="right"
          tickFormatter={(value) => formatMinorCurrency(value, reportingCurrency)}
          tick={{ fill: '#71717a', fontSize: 12 }}
          tickLine={false}
          axisLine={false}
          width={60}
        />
        <Tooltip content={<CustomTooltip />} />
        <Bar
          yAxisId="count"
          dataKey="customers"
          fill="#3b82f6"
          fillOpacity={0.35}
          stroke="#3b82f6"
          radius={[4, 4, 0, 0]}
          name="Customers"
        />
        <Line
          yAxisId="value"
          type="monotone"
          dataKey="totalLtv"
          stroke="#10b981"
          strokeWidth={2.5}
          dot={{ fill: '#10b981', r: 3 }}
          activeDot={{ r: 5, fill: '#10b981' }}
          name="Total LTV"
        />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
