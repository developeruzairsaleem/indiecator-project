import { cn } from '@/lib/utils'

interface MetricsCardProps {
  title: string
  value: string | number
  prefix?: string
  suffix?: string
  className?: string
  loading?: boolean
}

export function MetricsCard({
  title,
  value,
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
      </div>
    </div>
  )
}
