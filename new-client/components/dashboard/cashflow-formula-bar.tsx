'use client'

import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { cn } from '@/lib/utils'

interface CashflowFormulaBarProps {
    grossRevenue: number
    fees: number
    refunds: number
    netRevenue: number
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

// ProfitWell-style formula bar showing: Net = Gross - Fees - Refunds
export function CashflowFormulaBar({
    grossRevenue,
    fees,
    refunds,
    netRevenue,
    className,
}: CashflowFormulaBarProps) {
    const currency = useReportingCurrency()
    return (
        <div className={cn(
            "p-4 md:p-6 bg-card border border-border rounded-lg overflow-x-auto",
            className
        )}>
            <div className="flex items-end justify-center gap-1 md:gap-2 min-w-[500px]">
                {/* Net Revenue (Result) */}
                <FormulaItem
                    value={netRevenue}
                    label="Net Revenue"
                    color="text-emerald-500"
                    currency={currency}
                    isResult
                />

                <Operator symbol="=" />

                {/* Gross Revenue */}
                <FormulaItem
                    value={grossRevenue}
                    label="Gross Revenue"
                    color="text-blue-500"
                    currency={currency}
                />

                <Operator symbol="-" />

                {/* Fees */}
                <FormulaItem
                    value={fees}
                    label="Fees"
                    color="text-destructive"
                    currency={currency}
                    isNegative
                />

                <Operator symbol="-" />

                {/* Refunds */}
                <FormulaItem
                    value={refunds}
                    label="Refunds"
                    color="text-amber-500"
                    currency={currency}
                    isNegative
                />
            </div>
        </div>
    )
}

interface CashflowSummaryProps {
    grossRevenue: number
    fees: number
    refunds: number
    netRevenue: number
    className?: string
}

// Summary component showing revenue breakdown (matches MrrMovementSummary style)
export function CashflowSummary({
    grossRevenue,
    fees,
    refunds,
    netRevenue,
    className,
}: CashflowSummaryProps) {
    const currency = useReportingCurrency()
    const items = [
        { label: 'Gross Revenue', value: grossRevenue, color: 'bg-blue-500', isPositive: true },
        { label: 'Fees', value: fees, color: 'bg-destructive', isPositive: false },
        { label: 'Refunds', value: refunds, color: 'bg-amber-500', isPositive: false },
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
                        item.isPositive ? "text-blue-600 dark:text-blue-400" : "text-destructive"
                    )}>
                        {item.isPositive ? '+' : '-'}{formatMinorCurrency(item.value, currency)}
                    </span>
                </div>
            ))}

            <div className="border-t border-border pt-3 mt-3">
                <div className="flex items-center justify-between">
                    <span className="font-bold">Net Revenue</span>
                    <span className={cn(
                        "font-mono font-bold",
                        netRevenue >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                    )}>
                        {netRevenue >= 0 ? '+' : ''}{formatMinorCurrency(netRevenue, currency)}
                    </span>
                </div>
            </div>
        </div>
    )
}
