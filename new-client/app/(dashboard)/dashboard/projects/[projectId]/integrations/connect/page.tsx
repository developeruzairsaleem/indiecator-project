'use client'

import { use } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useProject } from '@/lib/hooks/use-projects'
import { ConnectIntegrationCard } from '@/components/onboarding/connect-integration-card'
import { Button } from '@/components/ui/button'
import { AlertCircle, CheckCircle, Loader2 } from 'lucide-react'

export default function ConnectProjectIntegrationPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params)
  const searchParams = useSearchParams()
  const { project, isLoading } = useProject(projectId)
  const success = searchParams.get('success')
  const error = searchParams.get('error')

  if (isLoading) {
    return <div className="flex items-center justify-center py-24"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
  }

  if (!project) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3 text-destructive">
          <AlertCircle className="h-5 w-5" />
          <h1 className="text-xl font-bold">Project Not Found</h1>
        </div>
        <Link href="/dashboard"><Button variant="outline">Back to Dashboard</Button></Link>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Connect an Integration</h1>
          <p className="text-muted-foreground">Project: {project.name}. This route is the stable onboarding entrypoint for Stripe and future providers.</p>
        </div>
        <Link href={`/dashboard/projects/${projectId}/integrations`}>
          <Button variant="outline" size="sm">Back to Integrations</Button>
        </Link>
      </div>

      {success && (
        <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-4 text-sm text-emerald-600">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle className="h-4 w-4" />
            Integration updated successfully.
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4" />
            {error === 'connection_failed' ? 'Connection failed. Try again.' : `Connection error: ${error}`}
          </div>
        </div>
      )}

      {project.integrations.length > 0 && (
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-3 font-bold">Already Connected</h2>
          <div className="space-y-2">
            {project.integrations.map((integration) => (
              <Link
                key={integration.id}
                href={`/dashboard/projects/${projectId}/integrations/${integration.id}`}
                className="flex items-center justify-between rounded-lg border border-border px-4 py-3 transition-colors hover:border-primary/30"
              >
                <div>
                  <p className="font-medium capitalize">{integration.provider}</p>
                  <p className="text-xs font-mono text-muted-foreground">{integration.platformId || 'Connected'}</p>
                </div>
                <span className="text-sm font-medium text-primary">Open</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <ConnectIntegrationCard projectId={projectId} />
    </div>
  )
}
