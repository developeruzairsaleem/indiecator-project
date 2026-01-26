import { cn } from '@/lib/utils'
import { TrendingUp, TrendingDown, Minus } from 'lucide-react'

interface MetricsCardProps {
  title: string
  value: string | number
  change?: number
  changeLabel?: string
  prefix?: string
  suffix?: string
  className?: string
  loading?: boolean
}

export function MetricsCard({
  title,
  value,
  change,
  changeLabel,
  prefix = '',
  suffix = '',
  className,
  loading = false,
}: MetricsCardProps) {
  const formatValue = (val: string | number) => {
    if (typeof val === 'number') {
      return val.toLocaleString()
    }
    return val
  }

  const getTrendIcon = () => {
    if (change === undefined || change === 0) return <Minus className="h-3 w-3" />
    return change > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />
  }

  const getTrendColor = () => {
    if (change === undefined || change === 0) return 'text-muted-foreground bg-muted'
    return change > 0 ? 'text-emerald-500 bg-emerald-500/10' : 'text-destructive bg-destructive/10'
  }

  return (
    <div className={cn(
      "relative p-6 border border-border bg-card overflow-hidden group hover:border-primary/30 transition-colors",
      className
    )}>
      {/* Decorative corner */}
      <div className="absolute top-0 right-0 w-8 h-8">
        <div className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-border group-hover:bg-primary/30 transition-colors" />
      </div>
      
      <div className="space-y-2">
        <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
          {title}
        </p>
        
        {loading ? (
          <div className="h-9 w-32 bg-muted animate-pulse rounded" />
        ) : (
          <p className="text-3xl font-bold tracking-tight">
            {prefix}{formatValue(value)}{suffix}
          </p>
        )}
        
        {change !== undefined && (
          <div className="flex items-center gap-2">
            <div className={cn(
              "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold",
              getTrendColor()
            )}>
              {getTrendIcon()}
              {change > 0 ? '+' : ''}{change}%
            </div>
            {changeLabel && (
              <span className="text-xs text-muted-foreground">{changeLabel}</span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
