'use client'

import { ArrowUpRight } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function ExpansionPage() {
  return (
    <ComingSoon 
      title="Expansion MRR"
      description="Track additional revenue from existing customers who upgraded their plans or added more seats/usage. Expansion is often cheaper than acquisition."
      icon={<ArrowUpRight className="h-10 w-10 text-primary" />}
    />
  )
}
