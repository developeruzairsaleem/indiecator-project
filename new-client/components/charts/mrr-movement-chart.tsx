'use client'

import { useMemo } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from 'recharts'
import type { DailySnapshot } from '@/lib/api'

interface MrrMovementChartProps {
  data: DailySnapshot[]
  height?: number
}

function formatCurrency(value: number): string {
  const absValue = Math.abs(value)
  if (absValue >= 100000) {
    return `$${(value / 100000).toFixed(1)}k`
  }
  return `$${(value / 100).toFixed(0)}`
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function formatFullDate(dateStr: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString('en-US', { 
    month: 'long', 
    day: 'numeric', 
    year: 'numeric' 
  })
}

const COLORS = {
  newMrr: '#22c55e',        // green-500 - new revenue
  expansionMrr: '#3b82f6',  // blue-500 - expansion
  reactivationMrr: '#8b5cf6', // violet-500 - reactivation
  contractionMrr: '#f59e0b', // amber-500 - contraction (negative)
  churnedMrr: '#ef4444',     // red-500 - churn (negative)
}

const LABELS = {
  newMrr: 'New',
  expansionMrr: 'Expansion',
  reactivationMrr: 'Reactivation',
  contractionMrr: 'Contraction',
  churnedMrr: 'Churn',
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    value: number
    dataKey: string
    color: string
  }>
  label?: string
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || !payload.length || !label) {
    return null
  }

  // Calculate net change
  const netChange = payload.reduce((sum, entry) => sum + entry.value, 0)

  return (
    <div className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-lg p-3 min-w-[180px]">
      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 mb-2">
        {formatFullDate(label)}
      </p>
      {payload.map((entry, index) => {
        if (entry.value === 0) return null
        return (
          <div key={index} className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <div 
                className="w-3 h-3 rounded-sm" 
                style={{ backgroundColor: entry.color }}
              />
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                {LABELS[entry.dataKey as keyof typeof LABELS] || entry.dataKey}
              </span>
            </div>
            <span className={`text-sm font-medium ${
              entry.value >= 0 
                ? 'text-green-600 dark:text-green-400' 
                : 'text-red-600 dark:text-red-400'
            }`}>
              {entry.value >= 0 ? '+' : ''}{formatCurrency(entry.value)}
            </span>
          </div>
        )
      })}
      <div className="border-t border-zinc-200 dark:border-zinc-700 mt-2 pt-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Net Change
          </span>
          <span className={`text-sm font-bold ${
            netChange >= 0 
              ? 'text-green-600 dark:text-green-400' 
              : 'text-red-600 dark:text-red-400'
          }`}>
            {netChange >= 0 ? '+' : ''}{formatCurrency(netChange)}
          </span>
        </div>
      </div>
    </div>
  )
}

export function MrrMovementChart({ data, height = 300 }: MrrMovementChartProps) {
  const chartData = useMemo(() => {
    if (!data || data.length === 0) return []
    
    return data
      .slice()
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .map(snapshot => ({
        date: snapshot.date,
        // Positive values (stacked on top)
        newMrr: snapshot.newMrr || 0,
        expansionMrr: snapshot.expansionMrr || 0,
        reactivationMrr: snapshot.reactivationMrr || 0,
        // Negative values (stacked on bottom)
        contractionMrr: -(snapshot.contractionMrr || 0),
        churnedMrr: -(snapshot.churnedMrr || 0),
      }))
  }, [data])

  if (chartData.length === 0) {
    return (
      <div 
        className="flex items-center justify-center text-zinc-500 dark:text-zinc-400"
        style={{ height }}
      >
        No movement data available
      </div>
    )
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={chartData}
        margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
        stackOffset="sign"
      >
        <CartesianGrid 
          strokeDasharray="3 3" 
          stroke="#e4e4e7" 
          className="dark:stroke-zinc-700"
        />
        <XAxis
          dataKey="date"
          tickFormatter={formatDate}
          tick={{ fill: '#71717a', fontSize: 12 }}
          tickLine={{ stroke: '#d4d4d8' }}
          axisLine={{ stroke: '#d4d4d8' }}
          interval="preserveStartEnd"
          minTickGap={50}
        />
        <YAxis
          tickFormatter={formatCurrency}
          tick={{ fill: '#71717a', fontSize: 12 }}
          tickLine={{ stroke: '#d4d4d8' }}
          axisLine={{ stroke: '#d4d4d8' }}
          width={60}
        />
        <Tooltip content={<CustomTooltip />} />
        <Legend 
          wrapperStyle={{ paddingTop: 10 }}
          formatter={(value) => (
            <span className="text-xs text-zinc-600 dark:text-zinc-400">
              {LABELS[value as keyof typeof LABELS] || value}
            </span>
          )}
        />
        <ReferenceLine y={0} stroke="#a1a1aa" strokeWidth={1} />
        
        {/* Positive bars (above zero line) */}
        <Bar 
          dataKey="newMrr" 
          stackId="positive" 
          fill={COLORS.newMrr} 
          name="newMrr"
          radius={[2, 2, 0, 0]}
        />
        <Bar 
          dataKey="expansionMrr" 
          stackId="positive" 
          fill={COLORS.expansionMrr} 
          name="expansionMrr"
        />
        <Bar 
          dataKey="reactivationMrr" 
          stackId="positive" 
          fill={COLORS.reactivationMrr} 
          name="reactivationMrr"
        />
        
        {/* Negative bars (below zero line) */}
        <Bar 
          dataKey="contractionMrr" 
          stackId="negative" 
          fill={COLORS.contractionMrr} 
          name="contractionMrr"
        />
        <Bar 
          dataKey="churnedMrr" 
          stackId="negative" 
          fill={COLORS.churnedMrr} 
          name="churnedMrr"
          radius={[0, 0, 2, 2]}
        />
      </BarChart>
    </ResponsiveContainer>
  )
}
