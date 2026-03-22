'use client'

import { useMemo } from 'react'
import { useParams, useRouter } from 'next/navigation'
import {
  Loader2,
  ArrowLeft,
  CreditCard,
  Calendar,
  Mail,
  Globe,
  Clock,
} from 'lucide-react'
import { useCustomerDetail } from '@/lib/hooks/use-customer-detail'
import { MetricCard } from '@/components/dashboard/metric-hero'
import { CustomerStateBadges, SubscriptionStatusBadge } from '@/components/dashboard/customer-state-badges'
import { CustomerActivityTimeline } from '@/components/dashboard/customer-activity-timeline'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import type { CustomerMrrMovement, CustomerSubscription } from '@/lib/api'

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
        {(subscription.hasBillingSuspended || subscription.hasStaleBilling) && (
          <div className="pt-1 mt-1 border-t border-border">
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Not counted in current MRR because Stripe `pause_collection` is set to keep invoices as draft until billing resumes.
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

      {(customer.hasBillingSuspended || customer.hasStaleBilling) && (
        <div className="p-4 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 text-sm">
          This customer has one or more subscriptions with Stripe billing suspended via draft-only invoice collection. Those subscriptions are excluded from committed current MRR until billing resumes.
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
          <CustomerActivityTimeline
            invoices={data.invoices || []}
            charges={data.charges}
            movements={data.mrrMovements}
            subscriptions={data.subscriptions}
            reportingCurrency={reportingCurrency}
          />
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
                  {customer.isAtRisk
                    ? 'At risk'
                    : customer.isPaying
                      ? 'Paying'
                      : customer.isTrialing
                        ? 'Trialing'
                        : customer.hasBillingSuspended || customer.hasStaleBilling
                          ? 'Billing suspended'
                          : customer.status === 'needs_review'
                            ? 'Needs review'
                            : 'Churned'}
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
