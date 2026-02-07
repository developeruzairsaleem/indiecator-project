'use client'

import { UserMinus } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function ChurnPage() {
  return (
    <ComingSoon 
      title="Churned MRR"
      description="Track revenue lost when customers cancel their subscriptions entirely. Understanding churn patterns helps reduce future cancellations."
      icon={<UserMinus className="h-10 w-10 text-primary" />}
    />
  )
}
