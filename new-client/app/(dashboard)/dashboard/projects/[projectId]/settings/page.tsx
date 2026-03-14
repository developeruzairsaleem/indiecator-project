'use client'

import { use, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useProject } from '@/lib/hooks/use-projects'
import { deleteProject } from '@/lib/api'
import { createClient } from '@/lib/supabase/client'
import { formatUtcDate } from '@/lib/date-format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2, Trash2, AlertCircle } from 'lucide-react'

export default function ProjectSettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params)
  const router = useRouter()
  const { project, isLoading: projectLoading } = useProject(projectId)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const supabase = createClient()

  if (projectLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-bold mb-2">Project Not Found</h3>
      </div>
    )
  }

  const handleDelete = async () => {
    if (deleteConfirm !== project.name) return
    
    setIsDeleting(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (session?.access_token) {
        await deleteProject(session.access_token, projectId)
        router.push('/dashboard')
      }
    } catch (error) {
      console.error('Failed to delete project:', error)
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="space-y-8 max-w-2xl">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Project Settings</h1>
        <p className="text-muted-foreground">
          Manage settings for {project.name}
        </p>
      </div>

      {/* Project Info */}
      <div className="border border-border bg-card p-6 space-y-4">
        <h3 className="font-bold">Project Information</h3>
        
        <div className="space-y-2">
          <Label>Project Name</Label>
          <Input value={project.name} disabled />
        </div>
        
        <div className="space-y-2">
          <Label>Project ID</Label>
          <Input value={project.id} disabled className="font-mono text-xs" />
        </div>
        
        <div className="space-y-2">
          <Label>Created</Label>
          <Input
            value={formatUtcDate(project.createdAt, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
            disabled
          />
        </div>
      </div>

      {/* Integrations */}
      <div className="border border-border bg-card p-6 space-y-4">
        <h3 className="font-bold">Integrations</h3>
        
        {project.integrations && project.integrations.length > 0 ? (
          <div className="space-y-3">
            {project.integrations.map((integration) => (
              <div key={integration.id} className="flex items-center justify-between p-3 border border-border rounded-lg">
                <div>
                  <p className="font-medium">
                    {integration.provider.charAt(0).toUpperCase() + integration.provider.slice(1)}
                  </p>
                  <p className="text-xs text-muted-foreground font-mono">
                    {integration.platformId || 'Connected'}
                  </p>
                </div>
                <div className={`w-2 h-2 rounded-full ${integration.isActive ? 'bg-emerald-500' : 'bg-muted'}`} />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">No integrations connected</p>
        )}
      </div>

      {/* Danger Zone */}
      <div className="border border-destructive/20 bg-destructive/5 p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Trash2 className="h-5 w-5 text-destructive" />
          <h3 className="font-bold text-destructive">Danger Zone</h3>
        </div>
        
        <p className="text-sm text-muted-foreground">
          Deleting this project will permanently remove all associated data including integrations, metrics, and history.
        </p>
        
        <div className="space-y-2">
          <Label>Type &quot;{project.name}&quot; to confirm deletion</Label>
          <Input 
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            placeholder={project.name}
          />
        </div>
        
        <Button 
          variant="destructive" 
          disabled={deleteConfirm !== project.name || isDeleting}
          onClick={handleDelete}
        >
          {isDeleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          Delete Project
        </Button>
      </div>
    </div>
  )
}
