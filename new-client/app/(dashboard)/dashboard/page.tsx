'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { useProjects } from '@/lib/hooks/use-projects'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { EmptyState } from '@/components/dashboard/empty-state'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { CreateProjectCard } from '@/components/onboarding/create-project-card'
import { MrrMovementSummary } from '@/components/dashboard/mrr-formula-bar'
import { MrrLineChart } from '@/components/charts/mrr-line-chart'
import { formatMinorCurrency, formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { getNetGrowth, getStartingMrrForSnapshot } from '@/lib/mrr-math'
import { 
  FolderPlus, 
  TrendingUp, 
  ChevronRight,
  BarChart3
} from 'lucide-react'

function OverviewSkeleton({ quickLinkCount = 3 }: { quickLinkCount?: number }) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="h-8 w-32 rounded bg-muted animate-pulse" />
        <div className="h-4 w-64 rounded bg-muted animate-pulse" />
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {['Monthly Recurring Revenue', 'Annual Run Rate', 'Active Customers'].map((title) => (
          <MetricsCard
            key={title}
            title={title}
            value={0}
            loading={true}
          />
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-lg border border-border bg-card p-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="h-6 w-24 rounded bg-muted animate-pulse" />
            <div className="h-8 w-24 rounded bg-muted animate-pulse" />
          </div>
          <div className="h-[250px] rounded bg-muted animate-pulse" />
        </div>

        <div className="rounded-lg border border-border bg-card p-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="h-6 w-28 rounded bg-muted animate-pulse" />
            <div className="h-8 w-20 rounded bg-muted animate-pulse" />
          </div>
          <div className="space-y-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="flex items-center justify-between">
                <div className="h-4 w-24 rounded bg-muted animate-pulse" />
                <div className="h-4 w-16 rounded bg-muted animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={`grid gap-4 md:grid-cols-2 ${quickLinkCount >= 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
        {Array.from({ length: quickLinkCount }).map((_, index) => (
          <div key={index} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-muted animate-pulse" />
              <div className="space-y-2">
                <div className="h-4 w-28 rounded bg-muted animate-pulse" />
                <div className="h-3 w-24 rounded bg-muted animate-pulse" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function DashboardPage() {
  const { projects, isLoading: projectsLoading } = useProjects()
  const reportingCurrency = useReportingCurrency()
  const { scope, selectedProjectId, selectedIntegrationId, selectedPlanId, dateRange, getContextLabel, getDateRangeLabel } = useMetricsContext()
  const drilldownScope =
    scope === 'portfolio'
      ? { scope: 'portfolio' as const }
      : scope === 'project' && selectedProjectId
        ? { scope: 'project' as const, projectId: selectedProjectId }
        : scope === 'integration' && selectedIntegrationId
          ? { scope: 'integration' as const, integrationId: selectedIntegrationId }
          : scope === 'plan' && selectedPlanId
            ? { scope: 'plan' as const, planId: selectedPlanId }
            : undefined
  
  // Use the optimized hook that only fetches data for the current scope
  const { data: metrics, isLoading: metricsLoading, error: metricsError } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    dateRange,
  })
  
  const hasProjects = projects.length > 0
  const hasIntegrations = projects.some(p => p.integrations?.length > 0)
  const hasMetrics = metrics && metrics.summary
  const sortedHistory = useMemo(
    () => [...(metrics?.history ?? [])].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [metrics?.history]
  )
  const startingMrr = getStartingMrrForSnapshot(sortedHistory[0])
  const endingMrr = metrics?.summary?.mrr ?? sortedHistory[sortedHistory.length - 1]?.mrr ?? 0
  const growth = getNetGrowth(startingMrr, endingMrr)
  const quickLinks = [
    {
      href: '/dashboard/mrr',
      title: 'MRR Analytics',
      description: 'Detailed breakdown',
      icon: TrendingUp,
      iconWrapperClassName: 'bg-primary/10',
      iconClassName: 'text-primary',
      cardClassName: 'bg-card hover:border-primary/50 hover:bg-primary/5',
    },
    {
      href: '/dashboard/customers',
      title: 'Customers',
      description: 'View all customers',
      icon: BarChart3,
      iconWrapperClassName: 'bg-blue-500/10',
      iconClassName: 'text-blue-500',
      cardClassName: 'bg-card hover:border-primary/50 hover:bg-primary/5',
    },
    ...(scope === 'portfolio'
      ? [{
          href: '/dashboard/projects/new',
          title: 'Add Project',
          description: 'Connect new source',
          icon: FolderPlus,
          iconWrapperClassName: 'bg-muted',
          iconClassName: 'text-muted-foreground',
          cardClassName: 'border-dashed hover:border-primary/50 hover:bg-primary/5',
        }]
      : []),
  ]

  // Show onboarding if no projects
  if (!projectsLoading && !hasProjects) {
    return (
      <div className="max-w-4xl mx-auto py-12">
        <div className="text-center mb-12">
          <h1 className="text-3xl font-bold tracking-tight mb-4">Welcome to Indiecator</h1>
          <p className="text-muted-foreground text-lg">
            Let&apos;s get you set up to track your revenue metrics.
          </p>
        </div>
        <CreateProjectCard />
      </div>
    )
  }

  // Show loading state
  if (projectsLoading) {
    return <OverviewSkeleton quickLinkCount={quickLinks.length} />
  }

  if (hasProjects && hasIntegrations && (metricsLoading || (!hasMetrics && !metricsError))) {
    return <OverviewSkeleton quickLinkCount={quickLinks.length} />
  }

  if (metricsError) {
    return (
      <EmptyState
        icon={TrendingUp}
        title="Unable to load overview"
        description={metricsError.message}
      />
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            {scope === 'portfolio'
              ? 'Combined metrics across all your projects'
              : scope === 'project'
                ? 'Metrics for all integrations in this project'
                : scope === 'integration'
                  ? 'Metrics for this integration'
                  : 'Metrics for this plan'}
          </p>
        </div>
      </div>

      {/* Metrics Cards */}
      {hasMetrics ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <MetricsCard
              title="Monthly Recurring Revenue"
              value={formatMinorCurrency(metrics.summary.mrr, reportingCurrency)}
            />
            <MetricsCard
              title="Annual Run Rate"
              value={formatMinorCurrency(metrics.summary.arr, reportingCurrency)}
            />
            <MetricsCard
              title="Active Customers"
              value={metrics.summary.activeCustomers}
            />
          </div>

          {/* MRR Chart + Movement */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* MRR Chart */}
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <div className="mb-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold">MRR Trend</h3>
                  <Link href="/dashboard/mrr">
                    <Button variant="ghost" size="sm" className="text-xs">
                      View Details <ChevronRight className="h-3 w-3 ml-1" />
                    </Button>
                  </Link>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={[
                      'inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold',
                      growth.isNewFromZero
                        ? 'bg-sky-500/10 text-sky-700'
                        : growth.delta > 0
                          ? 'bg-emerald-500/10 text-emerald-700'
                          : growth.delta < 0
                            ? 'bg-red-500/10 text-red-700'
                            : 'bg-muted text-muted-foreground',
                    ].join(' ')}
                  >
                    {growth.isNewFromZero
                      ? 'New in range'
                      : growth.percent === null
                        ? '0.0%'
                        : `${growth.delta > 0 ? '+' : growth.delta < 0 ? '' : ''}${growth.percent.toFixed(1)}%`}
                  </span>
                  <p className="text-sm text-muted-foreground">
                    {`${growth.delta > 0 ? '+' : growth.delta < 0 ? '-' : ''}${formatMinorCurrencyCompact(Math.abs(growth.delta), reportingCurrency)} from ${formatMinorCurrencyCompact(startingMrr, reportingCurrency)} starting MRR ${getDateRangeLabel({ lowercase: true })}`}
                  </p>
                </div>
              </div>
              <MrrLineChart data={metrics.history} height={250} drilldownScope={drilldownScope} />
            </div>

            {/* MRR Movement */}
            <div className="p-6 bg-card border border-border rounded-lg">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold">MRR Movement</h3>
                <Link href="/dashboard/mrr">
                  <Button variant="ghost" size="sm" className="text-xs">
                    Details <ChevronRight className="h-3 w-3 ml-1" />
                  </Button>
                </Link>
              </div>
              <MrrMovementSummary
                newMrr={metrics.movement.newMrr}
                expansionMrr={metrics.movement.expansionMrr}
                contractionMrr={metrics.movement.contractionMrr}
                churnedMrr={metrics.movement.churnedMrr}
                reactivationMrr={metrics.movement.reactivationMrr}
                billingSuspendedMrr={metrics.movement.billingSuspendedMrr}
                billingResumedMrr={metrics.movement.billingResumedMrr}
                fxAdjustmentMrr={metrics.movement.fxAdjustmentMrr}
                expansionToMrr={metrics.movement.expansionToMrr}
                expansionFromMrr={metrics.movement.expansionFromMrr}
                contractionToMrr={metrics.movement.contractionToMrr}
                contractionFromMrr={metrics.movement.contractionFromMrr}
                isPlanScope={scope === 'plan'}
              />
            </div>
          </div>

          {/* Quick Links */}
          <div className={`grid gap-4 md:grid-cols-2 ${quickLinks.length >= 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
            {quickLinks.map((quickLink) => {
              const Icon = quickLink.icon

              return (
                <Link
                  key={quickLink.href}
                  href={quickLink.href}
                  className={`block h-full rounded-lg border border-border p-4 transition-colors ${quickLink.cardClassName}`}
                >
                  <div className="flex h-full items-center gap-3">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${quickLink.iconWrapperClassName}`}>
                      <Icon className={`h-5 w-5 ${quickLink.iconClassName}`} />
                    </div>
                    <div>
                      <p className="font-medium">{quickLink.title}</p>
                      <p className="text-xs text-muted-foreground">{quickLink.description}</p>
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        </>
      ) : hasProjects && !hasIntegrations ? (
        // Has projects but no integrations
        <EmptyState
          icon={TrendingUp}
          title="Connect a Payment Provider"
          description="Link your Stripe account to start seeing your revenue metrics."
          action={{
            label: 'Connect Stripe',
            href: `/dashboard/projects/${projects[0]?.id}/integrations/connect`,
          }}
        />
      ) : null}
    </div>
  )
}
