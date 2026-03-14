'use client'

import { useRouter } from 'next/navigation'
import { CreateProjectCard } from '@/components/onboarding/create-project-card'
import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'

export default function NewProjectPage() {
  const router = useRouter()

  return (
    <div className="max-w-4xl mx-auto py-8">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-8"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Dashboard
      </Link>

      <div className="text-center mb-12">
        <h1 className="text-2xl font-bold tracking-tight mb-2">Create a New Project</h1>
        <p className="text-muted-foreground">
          Add another product or business to track
        </p>
      </div>

      <CreateProjectCard
        onSuccess={(projectId) => {
          router.push(`/dashboard/projects/${projectId}/integrations/connect`)
        }}
      />
    </div>
  )
}
