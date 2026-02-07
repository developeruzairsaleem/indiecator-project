'use client'

import { TrendingUp, TrendingDown, Info } from 'lucide-react'
import { cn } from '@/lib/utils'

interface MetricHeroProps {
  title: string
  value: string | number
  change?: number
  changeLabel?: string
  subtitle?: string
  info?: string
  className?: string
  valueClassName?: string
}

export function MetricHero({
  title,
  value,
  change,
  changeLabel = 'vs last period',
  subtitle,
  info,
  className,
  valueClassName,
}: MetricHeroProps) {
  const isPositive = change !== undefined && change >= 0
  
  return (
    <div className={cn("relative", className)}>
      {/* Title */}
      <div className="flex items-center gap-2 mb-2">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
          {title}
        </h2>
        {info && (
          <div className="group relative">
            <Info className="h-4 w-4 text-muted-foreground/50 hover:text-muted-foreground cursor-help" />
            <div className="absolute left-0 top-6 z-50 hidden group-hover:block w-64 p-3 bg-popover border border-border rounded-lg shadow-lg text-sm text-popover-foreground">
              {info}
            </div>
          </div>
        )}
      </div>
      
      {/* Value */}
      <p className={cn(
        "text-5xl font-bold tracking-tight",
        valueClassName
      )}>
        {value}
      </p>
      
      {/* Change Indicator */}
      {change !== undefined && (
        <div className="flex items-center gap-2 mt-3">
          <div className={cn(
            "flex items-center gap-1 px-2 py-1 rounded-md text-sm font-medium",
            isPositive 
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" 
              : "bg-destructive/10 text-destructive"
          )}>
            {isPositive ? (
              <TrendingUp className="h-4 w-4" />
            ) : (
              <TrendingDown className="h-4 w-4" />
            )}
            {isPositive ? '+' : ''}{change.toFixed(1)}%
          </div>
          <span className="text-sm text-muted-foreground">{changeLabel}</span>
        </div>
      )}
      
      {/* Subtitle */}
      {subtitle && (
        <p className="text-sm text-muted-foreground mt-2">{subtitle}</p>
      )}
    </div>
  )
}

// Smaller version for secondary metrics
interface MetricCardProps {
  title: string
  value: string | number
  change?: number
  icon?: React.ReactNode
  className?: string
}

export function MetricCard({
  title,
  value,
  change,
  icon,
  className,
}: MetricCardProps) {
  const isPositive = change !== undefined && change >= 0
  
  return (
    <div className={cn(
      "p-4 bg-card border border-border rounded-lg",
      className
    )}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
          {title}
        </span>
        {icon && (
          <span className="text-muted-foreground">{icon}</span>
        )}
      </div>
      <p className="text-2xl font-bold">{value}</p>
      {change !== undefined && (
        <p className={cn(
          "text-xs font-medium mt-1",
          isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
        )}>
          {isPositive ? '+' : ''}{change.toFixed(1)}%
        </p>
      )}
    </div>
  )
}
