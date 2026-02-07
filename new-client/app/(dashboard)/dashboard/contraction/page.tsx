'use client'

import { ArrowDownRight } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function ContractionPage() {
  return (
    <ComingSoon 
      title="Contraction MRR"
      description="Track revenue lost when existing customers downgrade to a lower-priced plan. Monitor this to understand if customers are finding less value."
      icon={<ArrowDownRight className="h-10 w-10 text-primary" />}
    />
  )
}
