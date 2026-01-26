'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useProjects } from '@/lib/hooks/use-projects'
import { usePortfolioMetrics } from '@/lib/hooks/use-metrics'
import { EmptyState } from '@/components/dashboard/empty-state'
import { MetricsCard } from '@/components/dashboard/metrics-card'
import { CreateProjectCard } from '@/components/onboarding/create-project-card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { 
  FolderPlus, 
  TrendingUp, 
  ArrowUpRight, 
  ArrowDownRight,
  ChevronRight,
  Loader2
} from 'lucide-react'

export default function DashboardPage() {
  const { projects, isLoading: projectsLoading } = useProjects()
  const { data: metrics, isLoading: metricsLoading, period, setPeriod } = usePortfolioMetrics()
  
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
          <h1 className="text-2xl font-bold tracking-tight">Portfolio Overview</h1>
          <p className="text-muted-foreground">
            Combined metrics across all your projects
          </p>
        </div>
        
        {/* Period Selector */}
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
      </div>

      {/* Metrics Cards */}
      {hasMetrics ? (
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

          {/* MRR Movement */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="border border-border bg-card p-6">
              <div className="flex items-center justify-between mb-6">
                <h3 className="font-bold">MRR Movement</h3>
                <Link href="/dashboard/mrr">
                  <Button variant="ghost" size="sm" className="text-xs">
                    View Details <ChevronRight className="h-3 w-3 ml-1" />
                  </Button>
                </Link>
              </div>
              
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded bg-emerald-500" />
                    <span className="text-sm">New</span>
                  </div>
                  <span className="font-mono text-sm text-emerald-500">
                    +{formatCurrency(metrics.movement.newMrr)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded bg-blue-500" />
                    <span className="text-sm">Expansion</span>
                  </div>
                  <span className="font-mono text-sm text-blue-500">
                    +{formatCurrency(metrics.movement.expansionMrr)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded bg-amber-500" />
                    <span className="text-sm">Contraction</span>
                  </div>
                  <span className="font-mono text-sm text-amber-500">
                    -{formatCurrency(metrics.movement.contractionMrr)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded bg-destructive" />
                    <span className="text-sm">Churn</span>
                  </div>
                  <span className="font-mono text-sm text-destructive">
                    -{formatCurrency(metrics.movement.churnedMrr)}
                  </span>
                </div>
                
                <div className="border-t border-border pt-4 mt-4">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">Net Movement</span>
                    <span className={`font-mono font-bold ${metrics.movement.netMrr >= 0 ? 'text-emerald-500' : 'text-destructive'}`}>
                      {metrics.movement.netMrr >= 0 ? '+' : ''}{formatCurrency(metrics.movement.netMrr)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Projects Breakdown */}
            <div className="border border-border bg-card p-6">
              <div className="flex items-center justify-between mb-6">
                <h3 className="font-bold">Projects</h3>
                <Link href="/dashboard/projects">
                  <Button variant="ghost" size="sm" className="text-xs">
                    View All <ChevronRight className="h-3 w-3 ml-1" />
                  </Button>
                </Link>
              </div>
              
              <div className="space-y-4">
                {projects.map((project) => (
                  <Link
                    key={project.id}
                    href={`/dashboard/projects/${project.id}`}
                    className="flex items-center justify-between p-3 rounded-lg hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center text-sm font-bold text-primary">
                        {project.name.charAt(0)}
                      </div>
                      <div>
                        <p className="font-medium text-sm">{project.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {project.integrations?.length || 0} integration{project.integrations?.length !== 1 ? 's' : ''}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                ))}
                
                <Link
                  href="/dashboard/projects/new"
                  className="flex items-center justify-center gap-2 p-3 border border-dashed border-border rounded-lg hover:border-primary/50 hover:bg-primary/5 transition-colors text-sm text-muted-foreground hover:text-primary"
                >
                  <FolderPlus className="h-4 w-4" />
                  Add Project
                </Link>
              </div>
            </div>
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
            href: `/dashboard/projects/${projects[0]?.id}`,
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
