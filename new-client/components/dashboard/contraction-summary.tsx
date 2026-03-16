'use client'

import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { cn } from '@/lib/utils'

interface ContractionSummaryProps {
  contractionSubscriptions: number
  contractionMrr: number
  totalMrr: number
  isPlanScope?: boolean
  contractionToMrr?: number
  contractionFromMrr?: number
  contractionToSubscriptions?: number
  contractionFromSubscriptions?: number
  className?: string
}

function formatCurrency(amount: number, currency: string): string {
  if (Math.abs(amount) >= 100000) {
    return formatMinorCurrencyCompact(amount, currency)
  }
  return formatMinorCurrency(amount, currency)
}

export function ContractionSummary({
  contractionSubscriptions,
  contractionMrr,
  totalMrr,
  isPlanScope = false,
  contractionToMrr = 0,
  contractionFromMrr = 0,
  contractionToSubscriptions = 0,
  contractionFromSubscriptions = 0,
  className,
}: ContractionSummaryProps) {
  const reportingCurrency = useReportingCurrency()
  if (isPlanScope) {
    const items = [
      {
        label: 'Downgrades in (subs)',
        value: contractionToSubscriptions.toString(),
        color: 'bg-blue-500',
        textColor: 'text-blue-600 dark:text-blue-400',
      },
      {
        label: 'Downgrades out (subs)',
        value: contractionFromSubscriptions.toString(),
        color: 'bg-red-500',
        textColor: 'text-red-600 dark:text-red-400',
      },
      {
        label: 'MRR gained (downgrades in)',
        value: formatCurrency(contractionToMrr, reportingCurrency),
        color: 'bg-blue-500',
        textColor: 'text-blue-600 dark:text-blue-400',
      },
      {
        label: 'MRR lost (downgrades out)',
        value: formatCurrency(contractionFromMrr, reportingCurrency),
        color: 'bg-red-500',
        textColor: 'text-red-600 dark:text-red-400',
      },
    ]

    const netContraction = contractionToMrr - contractionFromMrr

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
            <span className="text-sm font-semibold">Net Contraction</span>
            <span className={cn(
              "font-mono text-sm font-semibold",
              netContraction >= 0
                ? "text-blue-600 dark:text-blue-400"
                : "text-red-600 dark:text-red-400"
            )}>
              {netContraction >= 0 ? '+' : ''}{formatCurrency(netContraction, reportingCurrency)}
            </span>
          </div>
        </div>
      </div>
    )
  }

  const percentOfTotal = totalMrr > 0 ? (contractionMrr / totalMrr * 100) : 0

  const items = [
    {
      label: 'Contraction Subscriptions',
      value: contractionSubscriptions.toString(),
      color: 'bg-orange-500',
      textColor: 'text-orange-600 dark:text-orange-400',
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
          <span className="text-sm font-semibold">Contraction MRR</span>
          <span className="font-mono text-sm font-semibold text-orange-600 dark:text-orange-400">
            {formatCurrency(contractionMrr, reportingCurrency)}
          </span>
        </div>
      </div>
    </div>
  )
}
