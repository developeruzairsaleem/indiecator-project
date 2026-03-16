'use client'

import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { cn } from '@/lib/utils'

interface ExpansionSummaryProps {
  expansionSubscriptions: number
  expansionMrr: number
  totalMrr: number
  isPlanScope?: boolean
  expansionToMrr?: number
  expansionFromMrr?: number
  expansionToSubscriptions?: number
  expansionFromSubscriptions?: number
  className?: string
}

function formatCurrency(amount: number, currency: string): string {
  if (Math.abs(amount) >= 100000) {
    return formatMinorCurrencyCompact(amount, currency)
  }
  return formatMinorCurrency(amount, currency)
}

export function ExpansionSummary({
  expansionSubscriptions,
  expansionMrr,
  totalMrr,
  isPlanScope = false,
  expansionToMrr = 0,
  expansionFromMrr = 0,
  expansionToSubscriptions = 0,
  expansionFromSubscriptions = 0,
  className,
}: ExpansionSummaryProps) {
  const reportingCurrency = useReportingCurrency()
  if (isPlanScope) {
    const items = [
      {
        label: 'Upgrades in (subs)',
        value: expansionToSubscriptions.toString(),
        color: 'bg-emerald-500',
        textColor: 'text-emerald-600 dark:text-emerald-400',
      },
      {
        label: 'Upgrades out (subs)',
        value: expansionFromSubscriptions.toString(),
        color: 'bg-orange-500',
        textColor: 'text-orange-600 dark:text-orange-400',
      },
      {
        label: 'MRR gained (upgrades in)',
        value: formatCurrency(expansionToMrr, reportingCurrency),
        color: 'bg-emerald-500',
        textColor: 'text-emerald-600 dark:text-emerald-400',
      },
      {
        label: 'MRR lost (upgrades out)',
        value: formatCurrency(expansionFromMrr, reportingCurrency),
        color: 'bg-orange-500',
        textColor: 'text-orange-600 dark:text-orange-400',
      },
    ]

    const netExpansion = expansionToMrr - expansionFromMrr

    return (
      <div className={cn("space-y-3", className)}>
        {items.map((item) => (
          <div key={item.label} className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className={cn("w-3 h-3 rounded", item.color)} />
              <span className="text-sm">{item.label}</span>
            </div>
            <span className={cn("font-mono text-sm font-medium", item.textColor)}>
              {item.value}
            </span>
          </div>
        ))}

        <div className="border-t border-border pt-3 mt-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Net Expansion</span>
            <span className={cn(
              "font-mono text-sm font-semibold",
              netExpansion >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-red-600 dark:text-red-400"
            )}>
              {netExpansion >= 0 ? '+' : ''}{formatCurrency(netExpansion, reportingCurrency)}
            </span>
          </div>
        </div>
      </div>
    )
  }

  const percentOfTotal = totalMrr > 0 ? (expansionMrr / totalMrr * 100) : 0

  const items = [
    {
      label: 'Expansion Subscriptions',
      value: expansionSubscriptions.toString(),
      color: 'bg-blue-500',
      textColor: 'text-blue-600 dark:text-blue-400',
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
          <span className={cn("font-mono text-sm font-medium", item.textColor)}>
            {item.value}
          </span>
        </div>
      ))}

      <div className="border-t border-border pt-3 mt-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">Expansion MRR</span>
          <span className="font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            {formatCurrency(expansionMrr, reportingCurrency)}
          </span>
        </div>
      </div>
    </div>
  )
}
