'use client'

import { UserPlus } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function NewMrrPage() {
  return (
    <ComingSoon 
      title="New MRR"
      description="Track revenue from brand new customers who just started their first subscription. This is the growth driver for your business."
      icon={<UserPlus className="h-10 w-10 text-primary" />}
    />
  )
}
