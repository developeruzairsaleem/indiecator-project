'use client'

import { Target } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function ArpuPage() {
  return (
    <ComingSoon 
      title="ARPU"
      description="Average Revenue Per User measures how much revenue each customer generates on average. Increasing ARPU often drives faster growth than adding customers."
      icon={<Target className="h-10 w-10 text-primary" />}
    />
  )
}
