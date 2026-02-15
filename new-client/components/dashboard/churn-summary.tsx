'use client'

import { cn } from '@/lib/utils'

interface ChurnSummaryProps {
  churnedSubscriptions: number
  churnedMrr: number
  mrrChurnRate: number
  className?: string
}

function formatCurrency(amount: number): string {
  const absAmount = Math.abs(amount)
  if (absAmount >= 100000000) {
    return `$${(amount / 100000000).toFixed(2)}M`
  }
  if (absAmount >= 100000) {
    return `$${(amount / 100000).toFixed(1)}K`
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount / 100)
}

export function ChurnSummary({
  churnedSubscriptions,
  churnedMrr,
  mrrChurnRate,
  className,
}: ChurnSummaryProps) {
  const items = [
    {
      label: 'Churned Subscriptions',
      value: churnedSubscriptions.toString(),
      color: 'bg-amber-500',
      textColor: 'text-amber-600 dark:text-amber-400',
    },
    {
      label: 'MRR Churn Rate',
      value: `${mrrChurnRate.toFixed(1)}%`,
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
          <span className="text-sm font-semibold">Churned MRR</span>
          <span className="font-mono text-sm font-semibold text-red-600 dark:text-red-400">
            {formatCurrency(churnedMrr)}
          </span>
        </div>
      </div>
    </div>
  )
}
