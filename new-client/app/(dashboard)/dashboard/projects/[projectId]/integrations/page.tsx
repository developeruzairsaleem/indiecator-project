'use client'

import { use } from 'react'
import Link from 'next/link'
import { useProject } from '@/lib/hooks/use-projects'
import { useProjectIntegrationStatuses } from '@/lib/hooks/use-backfill-status'
import { BackfillProgress } from '@/components/dashboard/backfill-progress'
import { EmptyState } from '@/components/dashboard/empty-state'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Loader2, AlertCircle, Plug, Plus, ChevronRight } from 'lucide-react'

export default function ProjectIntegrationsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params)
  const { project, isLoading: projectLoading, refresh } = useProject(projectId)
  const { statuses, isLoading: statusLoading } = useProjectIntegrationStatuses(projectId)

  if (projectLoading) {
    return <div className="flex items-center justify-center py-24"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
  }

  if (!project) {
    return <EmptyState icon={AlertCircle} title="Project Not Found" description="The project no longer exists or you don't have access." action={{ label: 'Back to Dashboard', href: '/dashboard' }} />
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{project.name} Integrations</h1>
            <Badge variant="secondary" className="text-xs">
              {project.integrations.length} connected
            </Badge>
          </div>
          <p className="text-muted-foreground">Manage providers, inspect sync progress, and connect another revenue source.</p>
        </div>
        <div className="flex gap-2">
          <Link href={`/dashboard/projects/${projectId}`}>
            <Button variant="outline" size="sm">Project Overview</Button>
          </Link>
          <Link href={`/dashboard/projects/${projectId}/integrations/connect`}>
            <Button size="sm">
              <Plus className="mr-2 h-4 w-4" />
              Connect Integration
            </Button>
          </Link>
        </div>
      </div>

      {project.integrations.length === 0 ? (
        <EmptyState
          icon={Plug}
          title="No Integrations Connected"
          description="Open the connect flow to attach Stripe now and more providers later."
          action={{ label: 'Connect Integration', href: `/dashboard/projects/${projectId}/integrations/connect` }}
        />
      ) : (
        <>
          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-bold">Sync Status</h2>
              <p className="text-sm text-muted-foreground">Each integration reports durable job progress from the backend.</p>
            </div>
            {statusLoading ? (
              <div className="flex items-center justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : (
              <div className="space-y-4">
                {statuses.map((status) => (
                  <BackfillProgress
                    key={status.integration?.id || status.currentStep?.key}
                    status={status}
                    title={`${status.integration?.provider?.toUpperCase() || 'Integration'} sync`}
                    onComplete={() => refresh()}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="rounded-lg border border-border bg-card p-6">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 className="font-bold">Connected Providers</h2>
                <p className="text-sm text-muted-foreground">Open an integration for detailed metrics, charts, and retry actions.</p>
              </div>
            </div>
            <div className="space-y-3">
              {project.integrations.map((integration) => (
                <Link
                  key={integration.id}
                  href={`/dashboard/projects/${projectId}/integrations/${integration.id}`}
                  className="flex items-center justify-between rounded-lg border border-border p-4 transition-colors hover:border-primary/30"
                >
                  <div>
                    <p className="font-medium capitalize">{integration.provider}</p>
                    <p className="text-xs font-mono text-muted-foreground">{integration.platformId || 'Connected'}</p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
