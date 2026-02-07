'use client'

import { Percent } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function UserChurnPage() {
  return (
    <ComingSoon 
      title="User Churn Rate"
      description="The percentage of customers who cancel their subscription in a given period. A healthy SaaS typically has less than 5% monthly churn."
      icon={<Percent className="h-10 w-10 text-primary" />}
    />
  )
}
