'use client'

import { Info } from 'lucide-react'
import { cn } from '@/lib/utils'

interface MetricHeroProps {
  title: string
  value: string | number
  subtitle?: string
  info?: string
  className?: string
  valueClassName?: string
}

export function MetricHero({
  title,
  value,
  subtitle,
  info,
  className,
  valueClassName,
}: MetricHeroProps) {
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
  icon?: React.ReactNode
  className?: string
}

export function MetricCard({
  title,
  value,
  icon,
  className,
}: MetricCardProps) {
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
    </div>
  )
}
