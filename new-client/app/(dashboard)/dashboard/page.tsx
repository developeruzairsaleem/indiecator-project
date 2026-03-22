'use client'

import Link from 'next/link'
import { useProjects } from '@/lib/hooks/use-projects'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useContextMetrics } from '@/lib/hooks/use-metrics'
import { EmptyState } from '@/components/dashboard/empty-state'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { CreateProjectCard } from '@/components/onboarding/create-project-card'
import { MrrMovementSummary } from '@/components/dashboard/mrr-formula-bar'
import { MrrLineChart } from '@/components/charts/mrr-line-chart'
import { formatMinorCurrency } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { 
  FolderPlus, 
  TrendingUp, 
  ChevronRight,
  Loader2,
  BarChart3
} from 'lucide-react'

export default function DashboardPage() {
  const { projects, isLoading: projectsLoading } = useProjects()
  const reportingCurrency = useReportingCurrency()
  const { scope, selectedProjectId, selectedIntegrationId, selectedPlanId, dateRange, getContextLabel } = useMetricsContext()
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
  const { data: metrics, isLoading: metricsLoading } = useContextMetrics({
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    planId: selectedPlanId,
    dateRange,
  })
  
  const hasProjects = projects.length > 0
  const hasIntegrations = projects.some(p => p.integrations?.length > 0)
  const hasMetrics = metrics && metrics.summary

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
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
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
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <MetricsCard
              title="Monthly Recurring Revenue"
              value={formatMinorCurrency(metrics.summary.mrr, reportingCurrency)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Annual Run Rate"
              value={formatMinorCurrency(metrics.summary.arr, reportingCurrency)}
              loading={metricsLoading}
            />
            <MetricsCard
              title="Active Customers"
              value={metrics.summary.activeCustomers}
              loading={metricsLoading}
            />
            <MetricsCard
              title="MRR Churn Rate"
              value={`${metrics.summary.churnRate.toFixed(1)}%`}
              loading={metricsLoading}
            />
          </div>

          {/* MRR Chart + Movement */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* MRR Chart */}
            <div className="lg:col-span-2 p-6 bg-card border border-border rounded-lg">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold">MRR Trend</h3>
                <Link href="/dashboard/mrr">
                  <Button variant="ghost" size="sm" className="text-xs">
                    View Details <ChevronRight className="h-3 w-3 ml-1" />
                  </Button>
                </Link>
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
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Link 
              href="/dashboard/mrr"
              className="p-4 bg-card border border-border rounded-lg hover:border-primary/50 hover:bg-primary/5 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                  <TrendingUp className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="font-medium">MRR Analytics</p>
                  <p className="text-xs text-muted-foreground">Detailed breakdown</p>
                </div>
              </div>
            </Link>
            
            <Link 
              href="/dashboard/customers"
              className="p-4 bg-card border border-border rounded-lg hover:border-primary/50 hover:bg-primary/5 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-blue-500/10 flex items-center justify-center">
                  <BarChart3 className="h-5 w-5 text-blue-500" />
                </div>
                <div>
                  <p className="font-medium">Customers</p>
                  <p className="text-xs text-muted-foreground">View all customers</p>
                </div>
              </div>
            </Link>
            
            {scope === 'portfolio' && (
              <Link 
                href="/dashboard/projects/new"
                className="p-4 border border-dashed border-border rounded-lg hover:border-primary/50 hover:bg-primary/5 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center">
                    <FolderPlus className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="font-medium">Add Project</p>
                    <p className="text-xs text-muted-foreground">Connect new source</p>
                  </div>
                </div>
              </Link>
            )}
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
      ) : (
        // Loading or no data yet
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <MetricsCard
              key={i}
              title="Loading..."
              value={0}
              loading={true}
            />
          ))}
        </div>
      )}
    </div>
  )
}
