'use client'

import { Percent } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function RevenueChurnPage() {
  return (
    <ComingSoon 
      title="Revenue Churn Rate"
      description="The percentage of MRR lost to churn and contraction in a given period. Net negative churn (expansion > churn) is the holy grail of SaaS."
      icon={<Percent className="h-10 w-10 text-primary" />}
    />
  )
}
