'use client'

export const runtime = 'edge'

import { use } from 'react'
import { useProject } from '@/lib/hooks/use-projects'
import { useProjectMetrics } from '@/lib/hooks/use-metrics'
import { useBackfillStatus } from '@/lib/hooks/use-backfill-status'
import { EmptyState } from '@/components/dashboard/empty-state'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { ConnectIntegrationCard } from '@/components/onboarding/connect-integration-card'
import { BackfillProgress } from '@/components/dashboard/backfill-progress'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { 
  Link as LinkIcon,
  Loader2,
  TrendingUp,
  ChevronRight,
  Check,
  AlertCircle
} from 'lucide-react'
import Link from 'next/link'

export default function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params)
  const { project, isLoading: projectLoading, refresh: refreshProject } = useProject(projectId)
  const { data: metrics, isLoading: metricsLoading, period, setPeriod } = useProjectMetrics(projectId)

  // Get the first integration's status for backfill progress
  const integrationId = project?.integrations?.[0]?.id || null
  const { status: backfillStatus, isLoading: backfillLoading } = useBackfillStatus(integrationId)
  
  const hasIntegrations = project?.integrations && project.integrations.length > 0
  const isBackfilling = backfillStatus?.status === 'running' || backfillStatus?.status === 'pending'
  const backfillComplete = backfillStatus?.status === 'completed'
  const backfillFailed = backfillStatus?.status === 'failed'
  // Show backfill UI when status is unknown but integration exists
  const showBackfillUI = hasIntegrations && (isBackfilling || (!backfillStatus && !backfillLoading && integrationId))

  if (projectLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!project) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Project Not Found"
        description="The project you're looking for doesn't exist or you don't have access."
        action={{
          label: 'Back to Dashboard',
          href: '/dashboard',
        }}
      />
    )
  }

  const hasMetrics = metrics && metrics.summary && metrics.summary.mrr > 0

  // Format currency
  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount / 100)
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <h1 className="text-2xl font-bold tracking-tight">{project.name}</h1>
            {hasIntegrations && (
              <Badge variant="secondary" className="text-xs">
                {project.integrations.length} integration{project.integrations.length !== 1 ? 's' : ''}
              </Badge>
            )}
          </div>
          <p className="text-muted-foreground">
            {hasMetrics ? 'Project metrics and overview' : 'Set up your integrations to see metrics'}
          </p>
        </div>
        
        {hasMetrics && (
          <div className="flex items-center gap-2 bg-muted/50 p-1 rounded-lg">
            {['7d', '30d', '90d'].map((p) => (
              <Button
                key={p}
                variant={period === p ? 'default' : 'ghost'}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setPeriod(p)}
              >
                {p === '7d' ? '7 Days' : p === '30d' ? '30 Days' : '90 Days'}
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* No Integrations - Show Connection Cards */}
      {!hasIntegrations && (
        <ConnectIntegrationCard projectId={projectId} />
      )}

      {/* Has Integration but Backfilling or waiting for status */}
      {showBackfillUI && (
        <BackfillProgress
          integrationId={integrationId!}
          onComplete={() => refreshProject()}
        />
      )}

      {/* Backfill Failed */}
      {hasIntegrations && backfillFailed && (
        <div className="p-6 border border-destructive/20 bg-destructive/5 rounded-lg">
          <div className="flex items-center gap-3 mb-3">
            <AlertCircle className="h-5 w-5 text-destructive" />
            <h3 className="font-bold text-destructive">Sync Failed</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            There was a problem syncing your data. Please try reconnecting your integration.
          </p>
          <Button variant="outline" size="sm">
            Retry Sync
          </Button>
        </div>
      )}

      {/* Has Metrics - Show Dashboard */}
      {hasIntegrations && backfillComplete && hasMetrics && (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <MetricsCard
              title="Monthly Recurring Revenue"
              value={formatCurrency(metrics.summary.mrr)}
              change={8.3}
              changeLabel="vs last month"
              loading={metricsLoading}
            />
            <MetricsCard
              title="Annual Run Rate"
              value={formatCurrency(metrics.summary.arr)}
              change={8.3}
              changeLabel="vs last month"
              loading={metricsLoading}
            />
            <MetricsCard
              title="Active Customers"
              value={metrics.summary.activeCustomers}
              change={5.2}
              changeLabel="vs last month"
              loading={metricsLoading}
            />
            <MetricsCard
              title="Churn Rate"
              value={`${metrics.summary.churnRate.toFixed(1)}%`}
              change={-0.3}
              changeLabel="vs last month"
              loading={metricsLoading}
            />
          </div>

          {/* Integrations List */}
          <div className="border border-border bg-card p-6">
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-bold">Integrations</h3>
              <Button variant="ghost" size="sm" className="text-xs">
                <LinkIcon className="h-3 w-3 mr-1" />
                Add Integration
              </Button>
            </div>
            
            <div className="space-y-3">
              {project.integrations.map((integration) => (
                <Link
                  key={integration.id}
                  href={`/dashboard/projects/${projectId}/integrations/${integration.id}`}
                  className="flex items-center justify-between p-4 border border-border rounded-lg hover:border-primary/30 transition-colors"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded bg-[#635BFF]/10 flex items-center justify-center">
                      <svg viewBox="0 0 24 24" className="h-5 w-5 fill-[#635BFF]">
                        <path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" />
                      </svg>
                    </div>
                    <div>
                      <p className="font-medium">
                        {integration.provider.charAt(0).toUpperCase() + integration.provider.slice(1)}
                      </p>
                      <p className="text-xs text-muted-foreground font-mono">
                        {integration.platformId || 'Connected'}
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <Badge variant="secondary" className="text-[10px] bg-emerald-500/10 text-emerald-500 border-emerald-500/20">
                      <Check className="h-3 w-3 mr-1" />
                      Active
                    </Badge>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Has Integration, Backfill Complete, but No Metrics Yet */}
      {hasIntegrations && backfillComplete && !hasMetrics && (
        <EmptyState
          icon={TrendingUp}
          title="No Revenue Data Yet"
          description="Your integration is connected but we haven't found any revenue data. This could mean your Stripe account is new or has no subscriptions yet."
        />
      )}
    </div>
  )
}
