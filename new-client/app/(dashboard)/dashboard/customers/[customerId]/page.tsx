'use client'

import { useMemo, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import {
  Loader2,
  ArrowLeft,
  UserPlus,
  ArrowUpRight,
  ArrowDownRight,
  UserMinus,
  RefreshCw,
  CreditCard,
  RotateCcw,
  Calendar,
  Mail,
  Globe,
  Clock,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
} from 'lucide-react'
import { useCustomerDetail } from '@/lib/hooks/use-customer-detail'
import { MetricCard } from '@/components/dashboard/metric-hero'
import { CustomerStateBadges, SubscriptionStatusBadge } from '@/components/dashboard/customer-state-badges'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import type {
  CustomerCharge,
  CustomerMrrMovement,
  CustomerSubscription,
  CustomerInvoice,
  CustomerInvoiceLineItem,
} from '@/lib/api'

function formatCurrency(amount: number, currency: string): string {
  return formatMinorCurrency(amount, currency)
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—'
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function formatRelativeDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—'
  const date = new Date(dateStr)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))

  if (diffDays < 1) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 30) return `${diffDays} days ago`
  const months = Math.floor(diffDays / 30)
  if (diffDays < 365) return `${months} ${months === 1 ? 'month' : 'months'} ago`
  const years = Math.floor(diffDays / 365)
  return `${years} ${years === 1 ? 'year' : 'years'} ago`
}

function isSameDay(dateA: string | null | undefined, dateB: string | null | undefined): boolean {
  if (!dateA || !dateB) return false
  const a = new Date(dateA)
  const b = new Date(dateB)
  return Math.abs(a.getTime() - b.getTime()) < 24 * 60 * 60 * 1000
}

function getInvoiceDisplayPeriod(invoice: CustomerInvoice): { start: string | null; end: string | null } {
  const periodBounds = invoice.lineItems
    .filter((lineItem) => lineItem.isSubscription && !lineItem.isProration)
    .reduce<{ start: number | null; end: number | null }>((acc, lineItem) => {
      const startTime = lineItem.periodStart ? new Date(lineItem.periodStart).getTime() : null
      const endTime = lineItem.periodEnd ? new Date(lineItem.periodEnd).getTime() : null

      return {
        start:
          startTime !== null && !Number.isNaN(startTime)
            ? acc.start === null ? startTime : Math.min(acc.start, startTime)
            : acc.start,
        end:
          endTime !== null && !Number.isNaN(endTime)
            ? acc.end === null ? endTime : Math.max(acc.end, endTime)
            : acc.end,
      }
    }, { start: null, end: null })

  if (periodBounds.start !== null || periodBounds.end !== null) {
    return {
      start: periodBounds.start !== null ? new Date(periodBounds.start).toISOString() : null,
      end: periodBounds.end !== null ? new Date(periodBounds.end).toISOString() : null,
    }
  }

  return {
    start: invoice.periodStart,
    end: invoice.periodEnd,
  }
}

// ============================================================================
// Grouped Event Types
// ============================================================================

type EventType =
  | 'new_subscription'
  | 'renewal'
  | 'plan_upgrade'
  | 'plan_downgrade'
  | 'churn'
  | 'reactivation'
  | 'failed_payment'
  | 'refund'
  | 'payment'

type GroupedEvent = {
  id: string
  date: string
  eventType: EventType
  invoice: CustomerInvoice | null
  charge: CustomerCharge | null
  movement: CustomerMrrMovement | null
  planDisplay: string | null
}

const eventConfig: Record<EventType, {
  icon: typeof UserPlus
  color: string
  bg: string
  label: string
}> = {
  new_subscription: { icon: UserPlus, color: 'text-green-600 dark:text-green-400', bg: 'bg-green-500/10', label: 'New Subscription' },
  renewal:          { icon: CreditCard, color: 'text-zinc-600 dark:text-zinc-400', bg: 'bg-zinc-500/10', label: 'Renewal' },
  plan_upgrade:     { icon: ArrowUpRight, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10', label: 'Plan Upgrade' },
  plan_downgrade:   { icon: ArrowDownRight, color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-500/10', label: 'Plan Downgrade' },
  churn:            { icon: UserMinus, color: 'text-red-600 dark:text-red-400', bg: 'bg-red-500/10', label: 'Churned' },
  reactivation:     { icon: RefreshCw, color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-500/10', label: 'Reactivation' },
  failed_payment:   { icon: AlertTriangle, color: 'text-red-600 dark:text-red-400', bg: 'bg-red-500/10', label: 'Failed Payment' },
  refund:           { icon: RotateCcw, color: 'text-red-600 dark:text-red-400', bg: 'bg-red-500/10', label: 'Refund' },
  payment:          { icon: CreditCard, color: 'text-zinc-600 dark:text-zinc-400', bg: 'bg-zinc-500/10', label: 'Payment' },
}

// ============================================================================
// Grouping Algorithm
// ============================================================================

function buildGroupedTimeline(
  invoices: CustomerInvoice[],
  charges: CustomerCharge[],
  movements: CustomerMrrMovement[],
  subscriptions: CustomerSubscription[],
): GroupedEvent[] {
  // Build lookup: subscriptionId (internal) → subscriptionPlatformId (Stripe sub_xxx)
  const subIdToPlatformId = new Map<string, string>()
  for (const sub of subscriptions) {
    subIdToPlatformId.set(sub.id, sub.platformId)
  }

  const consumedChargeIds = new Set<string>()
  const consumedMovementIds = new Set<string>()
  const events: GroupedEvent[] = []

  // Step 1: Invoice-anchored events (only paid/open invoices)
  const validInvoices = invoices.filter(inv => ['paid', 'open'].includes(inv.status))

  for (const inv of validInvoices) {
    // Find matching charge: same subscriptionPlatformId + same day
    const matchingCharge = charges.find(c =>
      !consumedChargeIds.has(c.id) &&
      c.subscriptionPlatformId === inv.subscriptionPlatformId &&
      isSameDay(c.date, inv.invoiceDate)
    )

    // Find matching movement: movement's subscription maps to same platformId + same day
    const matchingMovement = movements.find(m => {
      if (consumedMovementIds.has(m.id)) return false
      const movSubPlatformId = subIdToPlatformId.get(m.subscriptionId)
      if (movSubPlatformId !== inv.subscriptionPlatformId || !isSameDay(m.date, inv.invoiceDate)) {
        return false
      }

      // Lifecycle drops like CHURN/status-side CONTRACTION should remain standalone timeline events,
      // even if they happen on the same day as an invoice.
      return m.source !== 'status' && m.type !== 'CHURN'
    })

    if (matchingCharge) consumedChargeIds.add(matchingCharge.id)
    if (matchingMovement) consumedMovementIds.add(matchingMovement.id)

    // Derive event type
    let eventType: EventType = 'renewal'
    let planDisplay: string | null = inv.planName

    if (matchingMovement) {
      const m = matchingMovement
      switch (m.type) {
        case 'NEW':
          eventType = 'new_subscription'
          planDisplay = m.newPlanName || inv.planName
          break
        case 'EXPANSION':
          eventType = 'plan_upgrade'
          planDisplay = m.previousPlanName && m.newPlanName
            ? `${m.previousPlanName} → ${m.newPlanName}`
            : m.newPlanName || inv.planName
          break
        case 'CONTRACTION':
          eventType = 'plan_downgrade'
          planDisplay = m.previousPlanName && m.newPlanName
            ? `${m.previousPlanName} → ${m.newPlanName}`
            : m.newPlanName || inv.planName
          break
        case 'REACTIVATION':
          eventType = 'reactivation'
          planDisplay = m.newPlanName || inv.planName
          break
        default:
          break
      }
    } else if (inv.billingReason === 'subscription_create') {
      eventType = 'new_subscription'
    } else if (inv.billingReason === 'subscription_update') {
      eventType = 'plan_upgrade' // default to upgrade if no movement matched
    }

    events.push({
      id: `inv-${inv.id}`,
      date: inv.invoiceDate || inv.periodStart || '',
      eventType,
      invoice: inv,
      charge: matchingCharge || null,
      movement: matchingMovement || null,
      planDisplay,
    })
  }

  // Step 2: Unmatched charges → standalone events
  for (const c of charges) {
    if (consumedChargeIds.has(c.id)) continue

    let eventType: EventType = 'payment'
    if (c.status === 'failed') eventType = 'failed_payment'
    else if (c.type === 'refund') eventType = 'refund'

    events.push({
      id: `ch-${c.id}`,
      date: c.date,
      eventType,
      invoice: null,
      charge: c,
      movement: null,
      planDisplay: c.planName,
    })
  }

  // Step 3: Unmatched movements → standalone events
  for (const m of movements) {
    if (consumedMovementIds.has(m.id)) continue

    let eventType: EventType = 'payment'
    let planDisplay: string | null = m.planName

    switch (m.type) {
      case 'NEW': eventType = 'new_subscription'; planDisplay = m.newPlanName; break
      case 'EXPANSION':
        eventType = 'plan_upgrade'
        planDisplay = m.previousPlanName && m.newPlanName
          ? `${m.previousPlanName} → ${m.newPlanName}` : m.newPlanName
        break
      case 'CONTRACTION':
        eventType = 'plan_downgrade'
        planDisplay = m.previousPlanName && m.newPlanName
          ? `${m.previousPlanName} → ${m.newPlanName}` : m.newPlanName
        break
      case 'CHURN': eventType = 'churn'; planDisplay = m.previousPlanName; break
      case 'REACTIVATION': eventType = 'reactivation'; planDisplay = m.newPlanName; break
    }

    events.push({
      id: `mov-${m.id}`,
      date: m.date,
      eventType,
      invoice: null,
      charge: null,
      movement: m,
      planDisplay,
    })
  }

  // Sort newest first
  events.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  return events
}

// ============================================================================
// Components
// ============================================================================

function CollapsibleBreakdown({ lineItems }: { lineItems: CustomerInvoiceLineItem[] }) {
  const [isOpen, setIsOpen] = useState(false)
  const hasProrations = lineItems.some(li => li.isProration)

  if (!hasProrations && lineItems.length <= 1) return null

  return (
    <div className="mt-2">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        Invoice breakdown
      </button>
      {isOpen && (
        <div className="mt-1.5 ml-4 space-y-1">
          {lineItems.map(li => (
            <div key={li.id} className="flex justify-between text-xs gap-4">
              <span className="text-muted-foreground truncate">
                {li.description || li.planName || 'Line item'}
                {li.isProration && (
                  <span className="ml-1 text-[10px] px-1 py-0 bg-orange-500/10 text-orange-600 dark:text-orange-400 rounded">
                    proration
                  </span>
                )}
              </span>
              <span className={cn(
                "font-mono whitespace-nowrap",
                li.amount < 0 ? "text-red-600 dark:text-red-400" : ""
              )}>
                {li.amount < 0 ? '-' : ''}{formatCurrency(Math.abs(li.amount), li.currency || 'USD')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function GroupedEventCard({ event, reportingCurrency }: { event: GroupedEvent; reportingCurrency: string }) {
  const config = eventConfig[event.eventType]
  const Icon = config.icon
  const { invoice, charge, movement } = event
  const invoiceDisplayPeriod = invoice ? getInvoiceDisplayPeriod(invoice) : null

  const isFailed = charge?.status === 'failed'
  const isRefund = charge?.type === 'refund'

  // Primary amount to display (right side)
  let primaryAmount: number | null = null
  let amountColor = 'text-foreground'

  if (movement) {
    primaryAmount = movement.amount
    amountColor = movement.amount >= 0
      ? 'text-green-600 dark:text-green-400'
      : 'text-red-600 dark:text-red-400'
  } else if (charge) {
    primaryAmount = isRefund ? -charge.grossAmount : charge.grossAmount
    if (isFailed) amountColor = 'text-red-600 dark:text-red-400'
    else if (isRefund) amountColor = 'text-red-600 dark:text-red-400'
  }

  return (
    <div className={cn("flex gap-4", isFailed && "opacity-70")}>
      <div className={cn("w-9 h-9 rounded-full flex items-center justify-center shrink-0", config.bg)}>
        <Icon className={cn("h-4 w-4", config.color)} />
      </div>
      <div className="flex-1 min-w-0">
        {/* Header: label + plan + amount */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={cn("text-sm font-medium shrink-0", config.color)}>
              {config.label}
            </span>
            {event.planDisplay && (
              <Badge variant="secondary" className="text-xs truncate max-w-[200px]">
                {event.planDisplay}
              </Badge>
            )}
          </div>
          {primaryAmount !== null && (
            <span className={cn(
              "text-sm font-mono font-medium whitespace-nowrap",
              amountColor,
              isFailed && "line-through",
            )}>
              {movement
                ? `${movement.amount >= 0 ? '+' : ''}${formatCurrency(movement.amount, reportingCurrency)}`
                : `${isRefund ? '-' : ''}${formatCurrency(Math.abs(primaryAmount), charge?.currency || 'USD')}`
              }
            </span>
          )}
        </div>

        {/* MRR change line */}
        {movement && (
          <p className="text-xs text-muted-foreground mt-1">
            {formatCurrency(movement.previousMrr, reportingCurrency)} → {formatCurrency(movement.newMrr, reportingCurrency)} MRR
            {movement.reason && ` · ${movement.reason}`}
          </p>
        )}

        {/* Payment line */}
        {charge && !movement && (
          <p className={cn(
            "text-xs mt-0.5",
            isFailed ? "text-red-600 dark:text-red-400" : "text-muted-foreground"
          )}>
            {isFailed ? `${formatCurrency(charge.grossAmount, charge.currency)} (failed)` :
              charge.fee > 0
                ? `Fee: ${formatCurrency(charge.fee, charge.currency)} · Net: ${formatCurrency(charge.netAmount, charge.currency)}`
                : null
            }
          </p>
        )}

        {/* Combined: when both movement and charge exist, show payment as sub-detail */}
        {charge && movement && (
          <p className={cn(
            "text-xs mt-0.5",
            isFailed ? "text-red-600 dark:text-red-400" : "text-muted-foreground"
          )}>
            Payment: {formatCurrency(charge.grossAmount, charge.currency)}
            {isFailed ? ' (failed)' : charge.status === 'succeeded' ? '' : ` (${charge.status})`}
            {!isFailed && charge.fee > 0 && ` · Fee: ${formatCurrency(charge.fee, charge.currency)} · Net: ${formatCurrency(charge.netAmount, charge.currency)}`}
          </p>
        )}

        {/* Billing period */}
        {invoiceDisplayPeriod?.start && invoiceDisplayPeriod?.end && (
          <p className="text-xs text-muted-foreground mt-0.5">
            Period: {formatDate(invoiceDisplayPeriod.start)} – {formatDate(invoiceDisplayPeriod.end)}
          </p>
        )}

        {/* Charge description (when no invoice context) */}
        {!invoice && charge?.description && (
          <p className="text-xs text-muted-foreground mt-0.5 truncate">{charge.description}</p>
        )}

        {/* Invoice line item breakdown (collapsible) */}
        {invoice && invoice.lineItems.length > 0 && (
          <CollapsibleBreakdown lineItems={invoice.lineItems} />
        )}

        {/* Invoice link */}
        {invoice?.hostedInvoiceUrl && (
          <a
            href={invoice.hostedInvoiceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mt-1 transition-colors"
          >
            View invoice <ExternalLink className="h-3 w-3" />
          </a>
        )}

        {/* Date */}
        <p className="text-xs text-muted-foreground mt-1">{formatDate(event.date)}</p>
      </div>
    </div>
  )
}

function SubscriptionCard({
  subscription,
  movements,
  reportingCurrency,
}: {
  subscription: CustomerSubscription
  movements: CustomerMrrMovement[]
  reportingCurrency: string
}) {
  // Find the most recent plan change for this subscription
  const subMovements = movements.filter(m => m.subscriptionId === subscription.id)
  const lastPlanChange = subMovements.find(m =>
    m.type === 'EXPANSION' || m.type === 'CONTRACTION'
  )

  return (
    <div className="p-3 border border-border rounded-lg">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium">{subscription.planName || 'Unknown Plan'}</span>
        <SubscriptionStatusBadge status={subscription.status} />
      </div>
      <div className="space-y-1">
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">MRR</span>
          <span className="font-mono font-medium">{formatCurrency(subscription.mrr, reportingCurrency)}</span>
        </div>
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">Price</span>
          <span className="font-mono">{formatCurrency(subscription.amount, subscription.currency)}/{subscription.interval}</span>
        </div>
        {subscription.quantity > 1 && (
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">Quantity</span>
            <span>{subscription.quantity}</span>
          </div>
        )}
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">Started</span>
          <span>{formatDate(subscription.startedAt)}</span>
        </div>
        {subscription.currentPeriodStart && subscription.currentPeriodEnd && (
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">Billing period</span>
            <span>{formatDate(subscription.currentPeriodStart)} – {formatDate(subscription.currentPeriodEnd)}</span>
          </div>
        )}
        {subscription.trialEnd && subscription.status === 'trialing' && (
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">Trial ends</span>
            <span>{formatDate(subscription.trialEnd)}</span>
          </div>
        )}
        {subscription.canceledAt && (
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">Canceled</span>
            <span className="text-red-600 dark:text-red-400">{formatDate(subscription.canceledAt)}</span>
          </div>
        )}
        {lastPlanChange && (
          <div className="pt-1 mt-1 border-t border-border">
            <p className="text-xs text-muted-foreground">
              {lastPlanChange.type === 'EXPANSION' ? 'Upgraded' : 'Downgraded'}
              {lastPlanChange.previousPlanName && ` from ${lastPlanChange.previousPlanName}`}
              {' on '}
              {formatDate(lastPlanChange.date)}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

// ============================================================================
// Page
// ============================================================================

export default function CustomerDetailPage() {
  const params = useParams()
  const router = useRouter()
  const customerId = params.customerId as string
  const defaultReportingCurrency = useReportingCurrency()

  const { data, isLoading, error } = useCustomerDetail(customerId)

  // Build grouped timeline
  const timeline = useMemo(() => {
    if (!data) return []
    return buildGroupedTimeline(
      data.invoices || [],
      data.charges,
      data.mrrMovements,
      data.subscriptions,
    )
  }, [data])

  // Split subscriptions into active and past
  const { activeSubscriptions, pastSubscriptions } = useMemo(() => {
    if (!data) return { activeSubscriptions: [], pastSubscriptions: [] }

    const active: CustomerSubscription[] = []
    const past: CustomerSubscription[] = []

    for (const sub of data.subscriptions) {
      if (['active', 'trialing', 'past_due'].includes(sub.status)) {
        active.push(sub)
      } else {
        past.push(sub)
      }
    }

    return { activeSubscriptions: active, pastSubscriptions: past }
  }, [data])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <h3 className="text-lg font-semibold mb-2">Customer Not Found</h3>
        <p className="text-muted-foreground mb-4">
          {error?.message || "This customer could not be loaded."}
        </p>
        <Button variant="outline" onClick={() => router.push('/dashboard/customers')}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Customers
        </Button>
      </div>
    )
  }

  const { customer } = data
  const customerSince = customer.platformCreatedAt || customer.firstChargeAt
  const reportingCurrency = data.meta?.reportingCurrency || defaultReportingCurrency

  return (
    <div className="space-y-6">
      {/* Back Button */}
      <Button
        variant="ghost"
        size="sm"
        className="gap-2 -ml-2"
        onClick={() => router.push('/dashboard/customers')}
      >
        <ArrowLeft className="h-4 w-4" />
        Customers
      </Button>

      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-lg font-bold">
            {(customer.name || customer.email || '?').charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight">
                {customer.name || customer.email || 'Unknown Customer'}
              </h1>
            </div>
            <CustomerStateBadges customer={customer} className="mt-2" />
            {customer.name && customer.email && (
              <p className="text-sm text-muted-foreground mt-0.5">{customer.email}</p>
            )}
            <p className="text-xs text-muted-foreground mt-1">
              {customer.payingSubscriptionCount || 0} paying
              {' · '}
              {customer.trialingSubscriptionCount || 0} trialing
              {' · '}
              {customer.atRiskSubscriptionCount || 0} at risk
              {' · '}
              {customer.subscriptionCount} total subscriptions
            </p>
            <p className="text-xs text-muted-foreground mt-0.5 font-mono">{customer.platformId}</p>
          </div>
        </div>
      </div>

      {customer.hasLedgerGap && (
        <div className="p-4 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-sm">
          One or more paying subscriptions do not have matching ledger movements yet. Customer MRR may be temporarily understated.
        </div>
      )}

      {/* Metric Cards */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
        <MetricCard
          title="Current MRR"
          value={formatCurrency(customer.totalMrr ?? customer.mrr, reportingCurrency)}
        />
        <MetricCard
          title="Lifetime Value"
          value={formatCurrency(customer.ltv, reportingCurrency)}
        />
        <MetricCard
          title="Paying Subs"
          value={customer.payingSubscriptionCount || 0}
        />
        <MetricCard
          title="Trialing Subs"
          value={customer.trialingSubscriptionCount || 0}
        />
        <MetricCard
          title="At-Risk Subs"
          value={customer.atRiskSubscriptionCount || 0}
        />
        <MetricCard
          title="Total Subs"
          value={customer.subscriptionCount}
        />
      </div>

      {/* Two-column layout: Timeline + Sidebar */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left: Activity Timeline */}
        <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
          <h3 className="font-bold mb-4">Activity Timeline</h3>

          {timeline.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No activity recorded for this customer.
            </p>
          ) : (
            <div className="space-y-4">
              {timeline.map((event) => (
                <GroupedEventCard key={event.id} event={event} reportingCurrency={reportingCurrency} />
              ))}
            </div>
          )}
        </div>

        {/* Right: Sidebar */}
        <div className="space-y-6">
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
              Lifecycle
            </h3>
            <CustomerStateBadges customer={customer} />
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Primary revenue state</span>
                <span className="font-medium">
                  {customer.isAtRisk ? 'At risk' : customer.isPaying ? 'Paying' : customer.isTrialing ? 'Trialing' : 'Churned'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Customer since</span>
                <span className="font-medium">{formatRelativeDate(customerSince)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Ledger health</span>
                <span className={cn(
                  'font-medium',
                  customer.hasLedgerGap ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                )}>
                  {customer.hasLedgerGap ? 'Needs review' : 'In sync'}
                </span>
              </div>
            </div>
          </div>

          {/* Customer Info */}
          <div className="p-6 bg-card border border-border rounded-lg">
            <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
              Customer Info
            </h3>
            <div className="space-y-3">
              {customer.email && (
                <div className="flex items-center gap-3">
                  <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span className="text-sm truncate">{customer.email}</span>
                </div>
              )}
              {customer.country && (
                <div className="flex items-center gap-3">
                  <Globe className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span className="text-sm">{customer.country}</span>
                </div>
              )}
              <div className="flex items-center gap-3">
                <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="text-sm">Created {formatDate(customer.platformCreatedAt)}</span>
              </div>
              <div className="flex items-center gap-3">
                <CreditCard className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="text-sm">First charge {formatDate(customer.firstChargeAt)}</span>
              </div>
              <div className="flex items-center gap-3">
                <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="text-sm">Last charge {formatDate(customer.lastChargeAt)}</span>
              </div>
            </div>
          </div>

          {/* Active Subscriptions */}
          {activeSubscriptions.length > 0 && (
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                Active Subscriptions
              </h3>
              <div className="space-y-3">
                {activeSubscriptions.map((sub) => (
                  <SubscriptionCard
                    key={sub.id}
                    subscription={sub}
                    movements={data.mrrMovements}
                    reportingCurrency={reportingCurrency}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Past Subscriptions */}
          {pastSubscriptions.length > 0 && (
            <div className="p-6 bg-card border border-border rounded-lg">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">
                Past Subscriptions
              </h3>
              <div className="space-y-3">
                {pastSubscriptions.map((sub) => (
                  <SubscriptionCard
                    key={sub.id}
                    subscription={sub}
                    movements={data.mrrMovements}
                    reportingCurrency={reportingCurrency}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
