'use client'

import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { cn } from '@/lib/utils'

interface ReactivationSummaryProps {
  reactivationSubscriptions: number
  reactivationMrr: number
  totalMrr: number
  className?: string
}

function formatCurrency(amount: number, currency: string): string {
  if (Math.abs(amount) >= 100000) {
    return formatMinorCurrencyCompact(amount, currency)
  }
  return formatMinorCurrency(amount, currency)
}

export function ReactivationSummary({
  reactivationSubscriptions,
  reactivationMrr,
  totalMrr,
  className,
}: ReactivationSummaryProps) {
  const reportingCurrency = useReportingCurrency()
  const percentOfTotal = totalMrr > 0 ? (reactivationMrr / totalMrr * 100) : 0

  const items = [
    {
      label: 'Reactivated Subscriptions',
      value: reactivationSubscriptions.toString(),
      color: 'bg-cyan-500',
      textColor: 'text-cyan-600 dark:text-cyan-400',
    },
    {
      label: '% of Total MRR',
      value: `${percentOfTotal.toFixed(1)}%`,
      color: 'bg-violet-500',
      textColor: 'text-violet-600 dark:text-violet-400',
    },
  ]

  return (
    <div className={cn("space-y-3", className)}>
      {items.map((item) => (
        <div key={item.label} className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={cn("w-3 h-3 rounded", item.color)} />
            <span className="text-sm">{item.label}</span>
          </div>
          <span className={cn(
            "font-mono text-sm font-medium",
            item.textColor
          )}>
            {item.value}
          </span>
        </div>
      ))}

      <div className="border-t border-border pt-3 mt-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">Reactivation MRR</span>
          <span className="font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            {formatCurrency(reactivationMrr, reportingCurrency)}
          </span>
        </div>
      </div>
    </div>
  )
}
