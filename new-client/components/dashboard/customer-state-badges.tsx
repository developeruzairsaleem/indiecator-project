'use client'

import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

type CustomerStateLike = {
  status: 'active' | 'churned' | 'needs_review'
  isPaying?: boolean
  isTrialing?: boolean
  isAtRisk?: boolean
  hasLedgerGap?: boolean
  hasBillingSuspended?: boolean
  hasStaleBilling?: boolean
}

type CustomerStateBadgesProps = {
  customer: CustomerStateLike
  className?: string
  compact?: boolean
  showLedgerGap?: boolean
}

type BadgeConfig = {
  label: string
  className: string
}

function buildCustomerBadgeConfigs(
  customer: CustomerStateLike,
  showLedgerGap: boolean
): BadgeConfig[] {
  const badges: BadgeConfig[] = []

  if (customer.isPaying) {
    badges.push({
      label: 'Paying',
      className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    })
  }

  if (customer.isTrialing) {
    badges.push({
      label: 'Trialing',
      className: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    })
  }

  if (customer.isAtRisk) {
    badges.push({
      label: 'At Risk',
      className: 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300',
    })
  }

  if (!customer.isPaying && !customer.isTrialing && customer.status === 'churned') {
    badges.push({
      label: 'Churned',
      className: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
    })
  }

  if (showLedgerGap && customer.hasLedgerGap) {
    badges.push({
      label: 'Needs Review',
      className: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
    })
  }

  if (customer.hasBillingSuspended || customer.hasStaleBilling) {
    badges.push({
      label: 'Billing Suspended',
      className: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
    })
  }

  return badges
}

export function CustomerStateBadges({
  customer,
  className,
  compact = false,
  showLedgerGap = true,
}: CustomerStateBadgesProps) {
  const badges = buildCustomerBadgeConfigs(customer, showLedgerGap)

  if (badges.length === 0) {
    return null
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {badges.map((badge) => (
        <Badge
          key={badge.label}
          variant="outline"
          className={cn(
            'rounded-full font-medium',
            compact ? 'px-2 py-0 text-[11px]' : 'px-2.5 py-0.5 text-xs',
            badge.className
          )}
        >
          {badge.label}
        </Badge>
      ))}
    </div>
  )
}

export function SubscriptionStatusBadge({
  status,
  className,
}: {
  status: string
  className?: string
}) {
  const normalized = status.toLowerCase()

  const tone =
    normalized === 'active'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
      : normalized === 'trialing'
        ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
        : normalized === 'past_due'
          ? 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300'
          : normalized === 'canceled' || normalized === 'unpaid' || normalized === 'incomplete_expired'
            ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
            : 'border-zinc-500/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300'

  return (
    <Badge
      variant="outline"
      className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium capitalize', tone, className)}
    >
      {normalized.replace('_', ' ')}
    </Badge>
  )
}
