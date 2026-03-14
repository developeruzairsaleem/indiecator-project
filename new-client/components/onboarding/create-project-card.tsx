'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { FolderPlus, Loader2, ArrowRight } from 'lucide-react'
import { useProjects } from '@/lib/hooks/use-projects'

interface CreateProjectCardProps {
  onSuccess?: (projectId: string) => void
}

export function CreateProjectCard({ onSuccess }: CreateProjectCardProps) {
  const router = useRouter()
  const { create } = useProjects()
  const [name, setName] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return

    setIsLoading(true)
    setError(null)

    try {
      const project = await create(name.trim())
      if (onSuccess) {
        onSuccess(project.id)
      } else {
        router.push(`/dashboard/projects/${project.id}/integrations/connect`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="max-w-md mx-auto">
      <div className="border border-border bg-card p-8 relative">
        {/* Decorative corners */}
        <div className="absolute top-2 left-2 w-2 h-2 border-l border-t border-primary/30" />
        <div className="absolute top-2 right-2 w-2 h-2 border-r border-t border-primary/30" />
        <div className="absolute bottom-2 left-2 w-2 h-2 border-l border-b border-primary/30" />
        <div className="absolute bottom-2 right-2 w-2 h-2 border-r border-b border-primary/30" />

        <div className="flex items-center gap-4 mb-6">
          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
            <FolderPlus className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h3 className="text-lg font-bold">Create Your First Project</h3>
            <p className="text-sm text-muted-foreground">Give your business a name to start tracking</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm font-mono rounded">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="project-name" className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
              Project Name
            </Label>
            <Input
              id="project-name"
              type="text"
              placeholder="My SaaS App"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-12 font-mono"
              autoFocus
              required
            />
            <p className="text-xs text-muted-foreground">
              You can always change this later
            </p>
          </div>

          <Button
            type="submit"
            className="w-full h-12 font-bold glow-primary"
            disabled={isLoading || !name.trim()}
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                Create Project
                <ArrowRight className="ml-2 h-4 w-4" />
              </>
            )}
          </Button>
        </form>
      </div>
    </div>
  )
}
