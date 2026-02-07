'use client'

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
  metric?: MetricType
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

interface FormulaItemProps {
  value: number
  label: string
  color: string
  isNegative?: boolean
  isResult?: boolean
}

function FormulaItem({ value, label, color, isNegative, isResult }: FormulaItemProps) {
  return (
    <div className="flex flex-col items-center">
      <div className={cn(
        "text-lg md:text-xl font-bold tabular-nums",
        isResult ? "text-foreground" : color
      )}>
        {formatCurrency(value)}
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
  metric = 'mrr',
  className,
}: MrrFormulaBarProps) {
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
          isResult
        />
        
        <Operator symbol="=" />
        
        {/* New */}
        <FormulaItem 
          value={newMrr} 
          label="New" 
          color="text-emerald-500"
        />
        
        <Operator symbol="+" />
        
        {/* Reactivations */}
        <FormulaItem 
          value={reactivationMrr} 
          label="Reactivations" 
          color="text-violet-500"
        />
        
        <Operator symbol="+" />
        
        {/* Upgrades/Expansion */}
        <FormulaItem 
          value={expansionMrr} 
          label="Upgrades" 
          color="text-blue-500"
        />
        
        <Operator symbol="+" />
        
        {/* Starting MRR (what was there before movements) */}
        <FormulaItem 
          value={existingMrr} 
          label="Starting" 
          color="text-cyan-500"
        />
        
        <Operator symbol="-" />
        
        {/* Downgrades/Contraction */}
        <FormulaItem 
          value={contractionMrr} 
          label="Downgrades" 
          color="text-amber-500"
          isNegative
        />
        
        <Operator symbol="-" />
        
        {/* Churn */}
        <FormulaItem 
          value={churnedMrr} 
          label="Churn" 
          color="text-destructive"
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
  className?: string
}

export function MrrMovementSummary({
  newMrr,
  expansionMrr,
  contractionMrr,
  churnedMrr,
  reactivationMrr,
  className,
}: MrrMovementSummaryProps) {
  const netMrr = newMrr + expansionMrr + reactivationMrr - contractionMrr - churnedMrr
  
  const items = [
    { label: 'New', value: newMrr, color: 'bg-emerald-500', isPositive: true },
    { label: 'Expansion', value: expansionMrr, color: 'bg-blue-500', isPositive: true },
    { label: 'Reactivation', value: reactivationMrr, color: 'bg-violet-500', isPositive: true },
    { label: 'Contraction', value: contractionMrr, color: 'bg-amber-500', isPositive: false },
    { label: 'Churn', value: churnedMrr, color: 'bg-destructive', isPositive: false },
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
            item.isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
          )}>
            {item.isPositive ? '+' : '-'}{formatCurrency(item.value)}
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
            {netMrr >= 0 ? '+' : ''}{formatCurrency(netMrr)}
          </span>
        </div>
      </div>
    </div>
  )
}
