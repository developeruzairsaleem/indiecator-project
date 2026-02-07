'use client'

import { Activity } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function LtvPage() {
  return (
    <ComingSoon 
      title="Customer Lifetime Value"
      description="LTV estimates the total revenue you can expect from a customer over their entire relationship with your business. Compare this to Customer Acquisition Cost (CAC)."
      icon={<Activity className="h-10 w-10 text-primary" />}
    />
  )
}
