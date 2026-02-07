'use client'

import { RefreshCw } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function ReactivationPage() {
  return (
    <ComingSoon 
      title="Reactivation MRR"
      description="Track revenue from customers who previously churned but came back. This shows the effectiveness of your win-back campaigns."
      icon={<RefreshCw className="h-10 w-10 text-primary" />}
    />
  )
}
