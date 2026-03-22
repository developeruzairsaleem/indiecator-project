'use client'

import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import type { DailySnapshot } from '@/lib/api'
import { formatUtcDate, formatUtcMonth } from '@/lib/date-format'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'

interface MrrBreakdownTableProps {
  data: DailySnapshot[]
  className?: string
}

function formatCurrency(amount: number, currency: string): string {
  const isNegative = amount < 0
  const absAmount = Math.abs(amount)
  const formatted =
    absAmount >= 100000
      ? formatMinorCurrencyCompact(absAmount, currency)
      : formatMinorCurrency(absAmount, currency)

  return isNegative ? `-${formatted}` : formatted
}

function formatMonth(dateStr: string): string {
  return formatUtcMonth(dateStr)
}

interface MonthlyData {
  month: string
  date: string
  mrr: number
  newMrr: number
  expansionMrr: number
  reactivationMrr: number
  billingResumedMrr: number
  contractionMrr: number
  churnedMrr: number
  billingSuspendedMrr: number
  fxAdjustmentMrr: number
  change: number
}

export function MrrBreakdownTable({ data, className }: MrrBreakdownTableProps) {
  const reportingCurrency = useReportingCurrency()
  // Group daily snapshots by month and get the last day of each month
  const monthlyData = useMemo(() => {
    if (!data || data.length === 0) return []
    
    const monthMap = new Map<string, DailySnapshot[]>()
    
    // Sort data chronologically
    const sortedData = [...data].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )
    
    // Group by month
    sortedData.forEach(snapshot => {
      const monthKey = formatMonth(snapshot.date)
      if (!monthMap.has(monthKey)) {
        monthMap.set(monthKey, [])
      }
      monthMap.get(monthKey)!.push(snapshot)
    })
    
    // Aggregate monthly data
    const result: MonthlyData[] = []
    
    monthMap.forEach((snapshots, month) => {
      // Sum up all movements for the month
      const newMrr = snapshots.reduce((sum, s) => sum + (s.newMrr || 0), 0)
      const expansionMrr = snapshots.reduce((sum, s) => sum + (s.expansionMrr || 0), 0)
      const reactivationMrr = snapshots.reduce((sum, s) => sum + (s.reactivationMrr || 0), 0)
      const billingResumedMrr = snapshots.reduce((sum, s) => sum + (s.billingResumedMrr || 0), 0)
      const contractionMrr = snapshots.reduce((sum, s) => sum + (s.contractionMrr || 0), 0)
      const churnedMrr = snapshots.reduce((sum, s) => sum + (s.churnedMrr || 0), 0)
      const billingSuspendedMrr = snapshots.reduce((sum, s) => sum + (s.billingSuspendedMrr || 0), 0)
      const fxAdjustmentMrr = snapshots.reduce((sum, s) => sum + (s.fxAdjustmentMrr || 0), 0)
      
      // Use the last snapshot's MRR as the month-end MRR
      const lastSnapshot = snapshots[snapshots.length - 1]
      
      const change =
        newMrr +
        expansionMrr +
        reactivationMrr +
        billingResumedMrr -
        contractionMrr -
        churnedMrr -
        billingSuspendedMrr +
        fxAdjustmentMrr
      
      result.push({
        month,
        date: lastSnapshot.date,
        mrr: lastSnapshot.mrr,
        newMrr,
        expansionMrr,
        reactivationMrr,
        billingResumedMrr,
        contractionMrr,
        churnedMrr,
        billingSuspendedMrr,
        fxAdjustmentMrr,
        change,
      })
    })
    
    return result
  }, [data])

  if (monthlyData.length === 0) {
    return (
      <div className={cn("p-8 text-center text-muted-foreground", className)}>
        No data available
      </div>
    )
  }

  const rows = [
    { key: 'newMrr', label: 'New', isPositive: true },
    { key: 'expansionMrr', label: 'Expansion', isPositive: true },
    { key: 'reactivationMrr', label: 'Reactivation', isPositive: true },
    { key: 'billingResumedMrr', label: 'Billing Resumed', isPositive: true },
    { key: 'contractionMrr', label: 'Contraction', isPositive: false },
    { key: 'churnedMrr', label: 'Churn', isPositive: false },
    { key: 'billingSuspendedMrr', label: 'Billing Suspended', isPositive: false },
    { key: 'fxAdjustmentMrr', label: 'FX Revaluation', isPositive: undefined },
    { key: 'change', label: 'Change', isTotal: true },
  ]

  return (
    <div className={cn("border border-border rounded-lg overflow-hidden", className)}>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="bg-muted/50">
              <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-muted-foreground sticky left-0 bg-muted/50 min-w-[120px]">
                Breakout
              </th>
              {monthlyData.map((month) => (
                <th 
                  key={month.month} 
                  className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[100px]"
                >
                  {month.month}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr 
                key={row.key} 
                className={cn(
                  "hover:bg-muted/30",
                  row.isTotal && "bg-muted/20 font-bold"
                )}
              >
                <td className="px-4 py-3 text-sm sticky left-0 bg-card">
                  {row.label}
                </td>
                {monthlyData.map((month) => {
                  const value = month[row.key as keyof MonthlyData] as number
                  const displayValue = row.isPositive === false && !row.isTotal ? -value : value
                  const tone = row.isTotal
                    ? value >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-destructive"
                    : row.isPositive === undefined
                      ? value >= 0
                        ? "text-fuchsia-600 dark:text-fuchsia-400"
                        : "text-destructive"
                      : row.isPositive
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-destructive"
                  
                  return (
                    <td 
                      key={`${month.month}-${row.key}`} 
                      className={cn(
                        "px-4 py-3 text-sm font-mono text-right",
                        tone
                      )}
                    >
                      {row.isPositive === true && !row.isTotal ? '+' : ''}
                      {(row.isTotal || row.isPositive === undefined) && value >= 0 ? '+' : ''}
                      {formatCurrency(displayValue, reportingCurrency)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Compact version for daily breakdown
interface DailyBreakdownTableProps {
  data: DailySnapshot[]
  limit?: number
  className?: string
}

export function DailyBreakdownTable({ data, limit = 10, className }: DailyBreakdownTableProps) {
  const reportingCurrency = useReportingCurrency()
  if (!data || data.length === 0) {
    return (
      <div className={cn("p-8 text-center text-muted-foreground", className)}>
        No data available
      </div>
    )
  }

  const sortedData = [...data]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, limit)

  return (
    <div className={cn("border border-border rounded-lg overflow-hidden", className)}>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="bg-muted/50">
              <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Date
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                MRR
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                New
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Expansion
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Reactivation
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Billing Resumed
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Contraction
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Churn
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Billing Suspended
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                FX Revaluation
              </th>
              <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Net
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sortedData.map((day) => {
              const netChange =
                (day.newMrr || 0) +
                (day.expansionMrr || 0) +
                (day.reactivationMrr || 0) +
                (day.billingResumedMrr || 0) -
                (day.contractionMrr || 0) -
                (day.churnedMrr || 0) -
                (day.billingSuspendedMrr || 0) +
                (day.fxAdjustmentMrr || 0)
              
              return (
                <tr key={day.date} className="hover:bg-muted/30">
                  <td className="px-4 py-3 text-sm font-mono">
                    {formatUtcDate(day.date, {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </td>
                  <td className="px-4 py-3 text-sm font-mono text-right">
                    {formatCurrency(day.mrr, reportingCurrency)}
                  </td>
                  <td className="px-4 py-3 text-sm font-mono text-right text-emerald-600 dark:text-emerald-400">
                    +{formatCurrency(day.newMrr || 0, reportingCurrency)}
                  </td>
                  <td className="px-4 py-3 text-sm font-mono text-right text-blue-600 dark:text-blue-400">
                    +{formatCurrency(day.expansionMrr || 0, reportingCurrency)}
                  </td>
                  <td className="px-4 py-3 text-sm font-mono text-right text-violet-600 dark:text-violet-400">
                    +{formatCurrency(day.reactivationMrr || 0, reportingCurrency)}
                  </td>
                  <td className="px-4 py-3 text-sm font-mono text-right text-sky-600 dark:text-sky-400">
                    +{formatCurrency(day.billingResumedMrr || 0, reportingCurrency)}
                  </td>
                  <td className="px-4 py-3 text-sm font-mono text-right text-amber-600 dark:text-amber-400">
                    -{formatCurrency(day.contractionMrr || 0, reportingCurrency)}
                  </td>
                  <td className="px-4 py-3 text-sm font-mono text-right text-destructive">
                    -{formatCurrency(day.churnedMrr || 0, reportingCurrency)}
                  </td>
                  <td className="px-4 py-3 text-sm font-mono text-right text-sky-700 dark:text-sky-300">
                    -{formatCurrency(day.billingSuspendedMrr || 0, reportingCurrency)}
                  </td>
                  <td className={cn(
                    "px-4 py-3 text-sm font-mono text-right",
                    (day.fxAdjustmentMrr || 0) >= 0
                      ? "text-fuchsia-600 dark:text-fuchsia-400"
                      : "text-destructive"
                  )}>
                    {(day.fxAdjustmentMrr || 0) >= 0 ? '+' : ''}{formatCurrency(day.fxAdjustmentMrr || 0, reportingCurrency)}
                  </td>
                  <td className={cn(
                    "px-4 py-3 text-sm font-mono text-right font-bold",
                    netChange >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                  )}>
                    {netChange >= 0 ? '+' : ''}{formatCurrency(netChange, reportingCurrency)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
