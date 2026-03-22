'use client'

import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { cn } from '@/lib/utils'

type MetricType = 'mrr' | 'arr'

interface MrrFormulaBarProps {
  mrr: number
  newMrr: number
  reactivationMrr: number
  expansionMrr: number
  expansionToMrr?: number
  expansionFromMrr?: number
  contractionToMrr?: number
  contractionFromMrr?: number
  existingMrr: number
  billingResumedMrr?: number
  contractionMrr: number
  churnedMrr: number
  billingSuspendedMrr?: number
  fxAdjustmentMrr?: number
  metric?: MetricType
  isPlanScope?: boolean
  className?: string
}

interface FormulaItemProps {
  value: number
  label: string
  color: string
  currency: string
  isNegative?: boolean
  isResult?: boolean
}

function FormulaItem({ value, label, color, currency, isNegative, isResult }: FormulaItemProps) {
  return (
    <div className="flex flex-col items-center">
      <div className={cn(
        "text-lg md:text-xl font-bold tabular-nums",
        isResult ? "text-foreground" : color
      )}>
        {Math.abs(value) >= 100000 ? formatMinorCurrencyCompact(value, currency) : formatMinorCurrency(value, currency)}
      </div>
      <div className={cn(
        "h-1 w-full rounded-full mt-2",
        color.replace('text-', 'bg-')
      )} />
      <div className="text-[10px] md:text-xs font-medium text-muted-foreground uppercase tracking-wider mt-2">
        {label}
      </div>
    </div>
  )
}

function Operator({ symbol }: { symbol: string }) {
  return (
    <div className="flex items-center justify-center px-1 md:px-2 text-muted-foreground font-bold text-lg">
      {symbol}
    </div>
  )
}

export function MrrFormulaBar({
  mrr,
  newMrr,
  reactivationMrr,
  expansionMrr,
  expansionToMrr = 0,
  expansionFromMrr = 0,
  contractionToMrr = 0,
  contractionFromMrr = 0,
  existingMrr,
  billingResumedMrr = 0,
  contractionMrr,
  churnedMrr,
  billingSuspendedMrr = 0,
  fxAdjustmentMrr = 0,
  metric = 'mrr',
  isPlanScope = false,
  className,
}: MrrFormulaBarProps) {
  const currency = useReportingCurrency()
  const metricLabel = metric === 'arr' ? 'ARR' : 'MRR'

  if (isPlanScope) {
    return (
      <div className={cn(
        "p-4 md:p-6 bg-card border border-border rounded-lg overflow-x-auto",
        className
      )}>
        <div className="flex items-end justify-center gap-1 md:gap-2 min-w-[1080px]">
          <FormulaItem
            value={mrr}
            label={metricLabel}
            color="text-primary"
            currency={currency}
            isResult
          />

          <Operator symbol="=" />

          <FormulaItem value={newMrr} label="New" color="text-emerald-500" currency={currency} />
          <Operator symbol="+" />
          <FormulaItem value={reactivationMrr} label="Reactivations" color="text-violet-500" currency={currency} />
          <Operator symbol="+" />
          <FormulaItem value={expansionToMrr} label="Upgrades In" color="text-emerald-600" currency={currency} />
          <Operator symbol="+" />
          <FormulaItem value={contractionToMrr} label="Downgrades In" color="text-blue-500" currency={currency} />
          <Operator symbol="+" />
          <FormulaItem value={existingMrr} label="Starting" color="text-cyan-500" currency={currency} />

          {billingResumedMrr !== 0 ? (
            <>
              <Operator symbol="+" />
              <FormulaItem
                value={billingResumedMrr}
                label="Billing Resumed"
                color="text-sky-500"
                currency={currency}
              />
            </>
          ) : null}

          {fxAdjustmentMrr !== 0 ? (
            <>
              <Operator symbol={fxAdjustmentMrr >= 0 ? '+' : '-'} />
              <FormulaItem
                value={Math.abs(fxAdjustmentMrr)}
                label="FX Revaluation"
                color="text-fuchsia-500"
                currency={currency}
              />
            </>
          ) : null}

          <Operator symbol="-" />
          <FormulaItem value={expansionFromMrr} label="Upgrades Out" color="text-orange-500" currency={currency} isNegative />
          <Operator symbol="-" />
          <FormulaItem value={contractionFromMrr} label="Downgrades Out" color="text-red-500" currency={currency} isNegative />
          <Operator symbol="-" />
          <FormulaItem value={churnedMrr} label="Churn" color="text-destructive" currency={currency} isNegative />

          {billingSuspendedMrr !== 0 ? (
            <>
              <Operator symbol="-" />
              <FormulaItem
                value={billingSuspendedMrr}
                label="Billing Suspended"
                color="text-sky-600"
                currency={currency}
                isNegative
              />
            </>
          ) : null}
        </div>
      </div>
    )
  }
  
  return (
    <div className={cn(
      "p-4 md:p-6 bg-card border border-border rounded-lg overflow-x-auto",
      className
    )}>
      <div className="flex items-end justify-center gap-1 md:gap-2 min-w-[700px]">
        {/* MRR/ARR (Result) */}
        <FormulaItem 
          value={mrr} 
          label={metricLabel} 
          color="text-primary"
          currency={currency}
          isResult
        />
        
        <Operator symbol="=" />
        
        {/* New */}
        <FormulaItem 
          value={newMrr} 
          label="New" 
          color="text-emerald-500"
          currency={currency}
        />
        
        <Operator symbol="+" />
        
        {/* Reactivations */}
        <FormulaItem 
          value={reactivationMrr} 
          label="Reactivations" 
          color="text-violet-500"
          currency={currency}
        />
        
        <Operator symbol="+" />
        
        {/* Upgrades/Expansion */}
        <FormulaItem 
          value={expansionMrr} 
          label="Upgrades" 
          color="text-blue-500"
          currency={currency}
        />
        
        <Operator symbol="+" />
        
        {/* Starting MRR (what was there before movements) */}
        <FormulaItem 
          value={existingMrr} 
          label="Starting" 
          color="text-cyan-500"
          currency={currency}
        />

        {billingResumedMrr !== 0 ? (
          <>
            <Operator symbol="+" />
            <FormulaItem
              value={billingResumedMrr}
              label="Billing Resumed"
              color="text-sky-500"
              currency={currency}
            />
          </>
        ) : null}
        
        {fxAdjustmentMrr !== 0 ? (
          <>
            <Operator symbol={fxAdjustmentMrr >= 0 ? '+' : '-'} />
            <FormulaItem
              value={Math.abs(fxAdjustmentMrr)}
              label="FX Revaluation"
              color="text-fuchsia-500"
              currency={currency}
            />
          </>
        ) : null}
        
        <Operator symbol="-" />
        
        {/* Downgrades/Contraction */}
        <FormulaItem 
          value={contractionMrr} 
          label="Downgrades" 
          color="text-amber-500"
          currency={currency}
          isNegative
        />
        
        <Operator symbol="-" />
        
        {/* Churn */}
        <FormulaItem 
          value={churnedMrr} 
          label="Churn" 
          color="text-destructive"
          currency={currency}
          isNegative
        />

        {billingSuspendedMrr !== 0 ? (
          <>
            <Operator symbol="-" />
            <FormulaItem
              value={billingSuspendedMrr}
              label="Billing Suspended"
              color="text-sky-600"
              currency={currency}
              isNegative
            />
          </>
        ) : null}
      </div>
    </div>
  )
}

// Simplified version showing just the movement components
interface MrrMovementSummaryProps {
  newMrr: number
  expansionMrr: number
  contractionMrr: number
  churnedMrr: number
  reactivationMrr: number
  billingSuspendedMrr?: number
  billingResumedMrr?: number
  fxAdjustmentMrr?: number
  expansionToMrr?: number
  expansionFromMrr?: number
  contractionToMrr?: number
  contractionFromMrr?: number
  isPlanScope?: boolean
  className?: string
}

export function MrrMovementSummary({
  newMrr,
  expansionMrr,
  contractionMrr,
  churnedMrr,
  reactivationMrr,
  billingSuspendedMrr = 0,
  billingResumedMrr = 0,
  fxAdjustmentMrr = 0,
  expansionToMrr = 0,
  expansionFromMrr = 0,
  contractionToMrr = 0,
  contractionFromMrr = 0,
  isPlanScope = false,
  className,
}: MrrMovementSummaryProps) {
  const currency = useReportingCurrency()

  if (isPlanScope) {
    const netMrr =
      newMrr +
      reactivationMrr +
      expansionToMrr +
      contractionToMrr +
      billingResumedMrr -
      expansionFromMrr -
      contractionFromMrr -
      churnedMrr -
      billingSuspendedMrr +
      fxAdjustmentMrr

    const items = [
      { label: 'New', value: newMrr, color: 'bg-emerald-500', isPositive: true, textClass: 'text-emerald-600 dark:text-emerald-400' },
      { label: 'Reactivation', value: reactivationMrr, color: 'bg-violet-500', isPositive: true, textClass: 'text-violet-600 dark:text-violet-400' },
      { label: 'Upgrades In', value: expansionToMrr, color: 'bg-emerald-600', isPositive: true, textClass: 'text-emerald-700 dark:text-emerald-400' },
      { label: 'Downgrades In', value: contractionToMrr, color: 'bg-blue-500', isPositive: true, textClass: 'text-blue-600 dark:text-blue-400' },
      { label: 'Billing Resumed', value: billingResumedMrr, color: 'bg-sky-500', isPositive: true, hidden: billingResumedMrr === 0, textClass: 'text-sky-600 dark:text-sky-400' },
      { label: 'Upgrades Out', value: expansionFromMrr, color: 'bg-orange-500', isPositive: false, textClass: 'text-orange-600 dark:text-orange-400' },
      { label: 'Downgrades Out', value: contractionFromMrr, color: 'bg-red-500', isPositive: false, textClass: 'text-red-600 dark:text-red-400' },
      { label: 'Churn', value: churnedMrr, color: 'bg-destructive', isPositive: false, textClass: 'text-destructive' },
      { label: 'Billing Suspended', value: billingSuspendedMrr, color: 'bg-sky-600', isPositive: false, hidden: billingSuspendedMrr === 0, textClass: 'text-sky-700 dark:text-sky-300' },
      { label: 'FX Revaluation', value: Math.abs(fxAdjustmentMrr), color: 'bg-fuchsia-500', isPositive: fxAdjustmentMrr >= 0, hidden: fxAdjustmentMrr === 0, textClass: fxAdjustmentMrr >= 0 ? 'text-fuchsia-600 dark:text-fuchsia-400' : 'text-destructive' },
    ]

    return (
      <div className={cn("space-y-3", className)}>
        {items.filter((item) => !item.hidden).map((item) => (
          <div key={item.label} className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className={cn("w-3 h-3 rounded", item.color)} />
              <span className="text-sm">{item.label}</span>
            </div>
            <span className={cn("font-mono text-sm font-medium", item.textClass)}>
              {item.isPositive ? '+' : '-'}{formatMinorCurrency(item.value, currency)}
            </span>
          </div>
        ))}

        <div className="border-t border-border pt-3 mt-3">
          <div className="flex items-center justify-between">
            <span className="font-bold">Net Movement</span>
            <span className={cn(
              "font-mono font-bold",
              netMrr >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
            )}>
              {netMrr >= 0 ? '+' : ''}{formatMinorCurrency(netMrr, currency)}
            </span>
          </div>
        </div>

        {fxAdjustmentMrr !== 0 ? (
          <p className="text-xs leading-5 text-muted-foreground">
            FX revaluation is the sum of day-by-day changes in the {currency} value of foreign-currency MRR already on the books during the selected range.
          </p>
        ) : null}
      </div>
    )
  }

  const netMrr =
    newMrr +
    expansionMrr +
    reactivationMrr +
    billingResumedMrr -
    contractionMrr -
    churnedMrr -
    billingSuspendedMrr +
    fxAdjustmentMrr
  
  const items = [
    { label: 'New', value: newMrr, color: 'bg-emerald-500', isPositive: true, textClass: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Expansion', value: expansionMrr, color: 'bg-blue-500', isPositive: true, textClass: 'text-blue-600 dark:text-blue-400' },
    { label: 'Reactivation', value: reactivationMrr, color: 'bg-violet-500', isPositive: true, textClass: 'text-violet-600 dark:text-violet-400' },
    { label: 'Billing Resumed', value: billingResumedMrr, color: 'bg-sky-500', isPositive: true, hidden: billingResumedMrr === 0, textClass: 'text-sky-600 dark:text-sky-400' },
    { label: 'Contraction', value: contractionMrr, color: 'bg-amber-500', isPositive: false, textClass: 'text-amber-600 dark:text-amber-400' },
    { label: 'Churn', value: churnedMrr, color: 'bg-destructive', isPositive: false, textClass: 'text-destructive' },
    { label: 'Billing Suspended', value: billingSuspendedMrr, color: 'bg-sky-600', isPositive: false, hidden: billingSuspendedMrr === 0, textClass: 'text-sky-700 dark:text-sky-300' },
    { label: 'FX Revaluation', value: Math.abs(fxAdjustmentMrr), color: 'bg-fuchsia-500', isPositive: fxAdjustmentMrr >= 0, hidden: fxAdjustmentMrr === 0, textClass: fxAdjustmentMrr >= 0 ? 'text-fuchsia-600 dark:text-fuchsia-400' : 'text-destructive' },
  ]
  
  return (
    <div className={cn("space-y-3", className)}>
      {items.filter((item) => !item.hidden).map((item) => (
        <div key={item.label} className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={cn("w-3 h-3 rounded", item.color)} />
            <span className="text-sm">{item.label}</span>
          </div>
          <span className={cn(
            "font-mono text-sm font-medium",
            item.textClass || (item.isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")
          )}>
            {item.isPositive ? '+' : '-'}{formatMinorCurrency(item.value, currency)}
          </span>
        </div>
      ))}
      
      <div className="border-t border-border pt-3 mt-3">
        <div className="flex items-center justify-between">
          <span className="font-bold">Net Movement</span>
          <span className={cn(
            "font-mono font-bold",
            netMrr >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
          )}>
            {netMrr >= 0 ? '+' : ''}{formatMinorCurrency(netMrr, currency)}
          </span>
        </div>
      </div>

      {fxAdjustmentMrr !== 0 ? (
        <p className="text-xs leading-5 text-muted-foreground">
          FX revaluation is the sum of day-by-day changes in the {currency} value of foreign-currency MRR already on the books during the selected range.
        </p>
      ) : null}
    </div>
  )
}
