'use client'

import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { cn } from '@/lib/utils'

interface CustomerSummaryProps {
  payingCustomers: number
  trialingCustomers: number
  atRiskCustomers: number
  newCustomers: number
  churnedCustomers: number
  arpu: number
  churnRate: number
  className?: string
}

function formatCurrency(amount: number, currency: string): string {
  return formatMinorCurrency(amount, currency)
}

export function CustomerSummary({
  payingCustomers,
  trialingCustomers,
  atRiskCustomers,
  newCustomers,
  churnedCustomers,
  arpu,
  churnRate,
  className,
}: CustomerSummaryProps) {
  const reportingCurrency = useReportingCurrency()
  const items = [
    {
      label: 'Paying Customers',
      value: payingCustomers.toString(),
      color: 'bg-emerald-500',
      textColor: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      label: 'Trialing Customers',
      value: trialingCustomers.toString(),
      color: 'bg-amber-500',
      textColor: 'text-amber-600 dark:text-amber-400',
    },
    {
      label: 'At-Risk Customers',
      value: atRiskCustomers.toString(),
      color: 'bg-orange-500',
      textColor: 'text-orange-600 dark:text-orange-400',
    },
    {
      label: 'New Customers',
      value: newCustomers.toString(),
      color: 'bg-green-500',
      textColor: 'text-green-600 dark:text-green-400',
    },
    {
      label: 'Churned Customers',
      value: churnedCustomers.toString(),
      color: 'bg-red-500',
      textColor: 'text-red-600 dark:text-red-400',
    },
    {
      label: 'ARPU',
      value: formatCurrency(arpu, reportingCurrency),
      color: 'bg-sky-500',
      textColor: 'text-sky-600 dark:text-sky-400',
    },
    {
      label: 'MRR Churn Rate',
      value: `${churnRate.toFixed(1)}%`,
      color: 'bg-zinc-500',
      textColor: 'text-zinc-600 dark:text-zinc-400',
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
      <p className="pt-2 text-xs text-muted-foreground">
        At-risk customers are still paying customers. They are called out separately because at least one subscription is currently past due.
      </p>
    </div>
  )
}
