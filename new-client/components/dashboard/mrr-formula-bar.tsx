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
  existingMrr: number
  contractionMrr: number
  churnedMrr: number
  fxAdjustmentMrr?: number
  metric?: MetricType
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
  existingMrr,
  contractionMrr,
  churnedMrr,
  fxAdjustmentMrr = 0,
  metric = 'mrr',
  className,
}: MrrFormulaBarProps) {
  const currency = useReportingCurrency()
  const metricLabel = metric === 'arr' ? 'ARR' : 'MRR'
  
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
        
        {fxAdjustmentMrr !== 0 ? (
          <>
            <Operator symbol={fxAdjustmentMrr >= 0 ? '+' : '-'} />
            <FormulaItem
              value={Math.abs(fxAdjustmentMrr)}
              label="FX"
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
  fxAdjustmentMrr?: number
  className?: string
}

export function MrrMovementSummary({
  newMrr,
  expansionMrr,
  contractionMrr,
  churnedMrr,
  reactivationMrr,
  fxAdjustmentMrr = 0,
  className,
}: MrrMovementSummaryProps) {
  const currency = useReportingCurrency()
  const netMrr = newMrr + expansionMrr + reactivationMrr - contractionMrr - churnedMrr + fxAdjustmentMrr
  
  const items = [
    { label: 'New', value: newMrr, color: 'bg-emerald-500', isPositive: true },
    { label: 'Expansion', value: expansionMrr, color: 'bg-blue-500', isPositive: true },
    { label: 'Reactivation', value: reactivationMrr, color: 'bg-violet-500', isPositive: true },
    { label: 'Contraction', value: contractionMrr, color: 'bg-amber-500', isPositive: false },
    { label: 'Churn', value: churnedMrr, color: 'bg-destructive', isPositive: false },
    { label: 'FX Adjustment', value: Math.abs(fxAdjustmentMrr), color: 'bg-fuchsia-500', isPositive: fxAdjustmentMrr >= 0, hidden: fxAdjustmentMrr === 0 },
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
            item.isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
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
    </div>
  )
}
