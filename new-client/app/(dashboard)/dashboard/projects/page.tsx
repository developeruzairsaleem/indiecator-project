'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { getStripeConnectUrl } from '@/lib/api'
import { useProjects } from '@/lib/hooks/use-projects'
import { EmptyState } from '@/components/dashboard/empty-state'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { AlertCircle, CheckCircle2, ExternalLink, FolderPlus, Loader2, Plus, RefreshCw } from 'lucide-react'

const integrationCatalog = [
  { id: 'stripe', label: 'Stripe', available: true },
  { id: 'paddle', label: 'Paddle', available: false },
  { id: 'lemonsqueezy', label: 'LemonSqueezy', available: false },
  { id: 'shopify', label: 'Shopify', available: false },
]

function formatProvider(provider: string) {
  return provider.charAt(0).toUpperCase() + provider.slice(1)
}

function getIntegrationState(status: string | null) {
  if (status === 'in_progress' || status === 'pending') {
    return {
      label: 'Backfill running',
      variant: 'default' as const,
    }
  }

  if (status === 'failed') {
    return {
      label: 'Needs attention',
      variant: 'destructive' as const,
    }
  }

  if (status === 'success') {
    return {
      label: 'DB synced',
      variant: 'secondary' as const,
    }
  }

  return {
    label: 'Connected',
    variant: 'outline' as const,
  }
}

export default function ProjectsPage() {
  const router = useRouter()
  const supabase = createClient()
  const { projects, isLoading, error, create } = useProjects()
  const [projectName, setProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)
  const [projectError, setProjectError] = useState<string | null>(null)
  const [connectingProjectId, setConnectingProjectId] = useState<string | null>(null)
  const [connectionError, setConnectionError] = useState<string | null>(null)

  const sortedProjects = useMemo(
    () =>
      [...projects].sort((a, b) => {
        const aRunning = a.integrations.some((integration) => integration.lastSyncStatus === 'in_progress' || integration.lastSyncStatus === 'pending')
        const bRunning = b.integrations.some((integration) => integration.lastSyncStatus === 'in_progress' || integration.lastSyncStatus === 'pending')

        if (aRunning !== bRunning) {
          return aRunning ? -1 : 1
        }

        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      }),
    [projects]
  )

  const handleCreateProject = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!projectName.trim()) return

    setCreatingProject(true)
    setProjectError(null)

    try {
      const project = await create(projectName.trim())
      setProjectName('')
      router.push(`/dashboard/projects/${project.id}/integrations/connect`)
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : 'Failed to create project')
    } finally {
      setCreatingProject(false)
    }
  }

  const handleConnectStripe = async (projectId: string) => {
    setConnectingProjectId(projectId)
    setConnectionError(null)

    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) {
        throw new Error('Not authenticated')
      }

      const { url } = await getStripeConnectUrl(session.access_token, projectId)
      window.location.href = url
    } catch (err) {
      setConnectionError(err instanceof Error ? err.message : 'Failed to start Stripe connect')
      setConnectingProjectId(null)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (error) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Unable to load projects"
        description={error.message}
      />
    )
  }

  return (
    <div className="space-y-8">
      <div className="rounded-lg border border-border bg-card p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-tight">Projects</h1>
            <p className="mt-2 text-muted-foreground">
              Keep this page simple: create a project, see which integrations are connected inside each one,
              connect Stripe directly from here, and jump straight to the integration page when a backfill is running.
            </p>
          </div>

          <form onSubmit={handleCreateProject} className="flex w-full max-w-xl flex-col gap-3 sm:flex-row">
            <Input
              value={projectName}
              onChange={(event) => setProjectName(event.target.value)}
              placeholder="New project name"
              className="sm:flex-1"
            />
            <Button type="submit" disabled={creatingProject || !projectName.trim()}>
              {creatingProject ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Plus className="mr-2 h-4 w-4" />
              )}
              Create Project
            </Button>
          </form>
        </div>

        {projectError ? (
          <div className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {projectError}
          </div>
        ) : null}

        {connectionError ? (
          <div className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {connectionError}
          </div>
        ) : null}
      </div>

      {sortedProjects.length === 0 ? (
        <EmptyState
          icon={FolderPlus}
          title="No projects yet"
          description="Create a project above, then connect Stripe to start backfilling customers, subscriptions, invoices, and MRR history."
        />
      ) : (
        <div className="space-y-4">
          {sortedProjects.map((project) => {
            const stripeConnected = project.integrations.some((integration) => integration.provider === 'stripe' && integration.isActive)
            const runningIntegration = project.integrations.find(
              (integration) => integration.lastSyncStatus === 'in_progress' || integration.lastSyncStatus === 'pending'
            )

            return (
              <Card key={project.id} className="border-border/80">
                <CardHeader className="space-y-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <CardTitle className="text-xl">{project.name}</CardTitle>
                        <Badge variant="secondary">
                          {project.integrations.length} integration{project.integrations.length === 1 ? '' : 's'}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {project.integrations.length > 0
                          ? 'Connected integrations for this project are listed below.'
                          : 'No integrations connected yet.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Link href={`/dashboard/projects/${project.id}`}>
                        <Button variant="outline" size="sm">Open Project</Button>
                      </Link>
                      <Link href={`/dashboard/projects/${project.id}/integrations`}>
                        <Button variant="outline" size="sm">Manage Integrations</Button>
                      </Link>
                      <Button
                        size="sm"
                        disabled={stripeConnected || connectingProjectId === project.id}
                        onClick={() => handleConnectStripe(project.id)}
                      >
                        {connectingProjectId === project.id ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : stripeConnected ? (
                          <CheckCircle2 className="mr-2 h-4 w-4" />
                        ) : (
                          <ExternalLink className="mr-2 h-4 w-4" />
                        )}
                        {stripeConnected ? 'Stripe Connected' : 'Connect Stripe'}
                      </Button>
                    </div>
                  </div>

                  {runningIntegration ? (
                    <div className="flex flex-col gap-3 rounded-lg border border-primary/20 bg-primary/5 px-4 py-4 md:flex-row md:items-center md:justify-between">
                      <div>
                        <p className="font-medium">{formatProvider(runningIntegration.provider)} backfill is running</p>
                        <p className="text-sm text-muted-foreground">
                          Open the integration page to see the full backfill progress and synced counts.
                        </p>
                      </div>
                      <Link href={`/dashboard/projects/${project.id}/integrations/${runningIntegration.id}`}>
                        <Button size="sm">
                          <RefreshCw className="mr-2 h-4 w-4" />
                          View Backfill Progress
                        </Button>
                      </Link>
                    </div>
                  ) : null}
                </CardHeader>

                <CardContent>
                  <div className="space-y-3">
                    {integrationCatalog.map((provider) => {
                      const connectedIntegration = project.integrations.find(
                        (integration) => integration.provider === provider.id && integration.isActive
                      )

                      const integrationState = connectedIntegration
                        ? getIntegrationState(connectedIntegration.lastSyncStatus)
                        : provider.available
                          ? { label: 'To connect', variant: 'outline' as const }
                          : { label: 'Standby', variant: 'secondary' as const }

                      return (
                        <div
                          key={provider.id}
                          className="flex flex-col gap-3 rounded-lg border border-border bg-background px-4 py-4 md:flex-row md:items-center md:justify-between"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-medium">{provider.label}</p>
                              <Badge variant={integrationState.variant}>{integrationState.label}</Badge>
                              {connectedIntegration ? (
                                <Badge variant={connectedIntegration.isActive ? 'secondary' : 'outline'}>
                                  {connectedIntegration.isActive ? 'Connected' : 'Inactive'}
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-xs font-mono text-muted-foreground">
                              {connectedIntegration?.platformId || (provider.available ? 'Available for this project' : 'Not available yet')}
                            </p>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {connectedIntegration && (connectedIntegration.lastSyncStatus === 'in_progress' || connectedIntegration.lastSyncStatus === 'pending' || connectedIntegration.lastSyncStatus === 'failed') ? (
                              <Link href={`/dashboard/projects/${project.id}/integrations/${connectedIntegration.id}`}>
                                <Button variant="outline" size="sm">
                                  {connectedIntegration.lastSyncStatus === 'failed' ? 'Open Tracking' : 'Track Backfill'}
                                </Button>
                              </Link>
                            ) : provider.id === 'stripe' ? (
                              <Button
                                size="sm"
                                disabled={stripeConnected || connectingProjectId === project.id}
                                onClick={() => handleConnectStripe(project.id)}
                              >
                                {connectingProjectId === project.id ? (
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : stripeConnected ? (
                                  <CheckCircle2 className="mr-2 h-4 w-4" />
                                ) : (
                                  <ExternalLink className="mr-2 h-4 w-4" />
                                )}
                                {stripeConnected ? 'Connected' : 'Connect'}
                              </Button>
                            ) : (
                              <Button variant="outline" size="sm" disabled>
                                Standby
                              </Button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
