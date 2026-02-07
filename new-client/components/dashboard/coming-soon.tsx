'use client'

import { Construction, ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useMetricsContext } from '@/lib/context/metrics-context'

interface ComingSoonProps {
  title: string
  description?: string
  icon?: React.ReactNode
}

export function ComingSoon({ title, description, icon }: ComingSoonProps) {
  const { getContextLabel } = useMetricsContext()
  
  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            <Badge variant="secondary" className="text-xs">
              {getContextLabel()}
            </Badge>
          </div>
        </div>
      </div>

      {/* Coming Soon Content */}
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mb-6">
          {icon || <Construction className="h-10 w-10 text-primary" />}
        </div>
        
        <h2 className="text-2xl font-bold mb-2">Coming Soon</h2>
        
        <p className="text-muted-foreground max-w-md mb-6">
          {description || `The ${title} page is currently under development. Check back soon for detailed analytics and insights.`}
        </p>
        
        <div className="flex items-center gap-4">
          <Link href="/dashboard">
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Overview
            </Button>
          </Link>
          <Link href="/dashboard/mrr">
            <Button>
              View MRR
            </Button>
          </Link>
        </div>
      </div>
    </div>
  )
}
