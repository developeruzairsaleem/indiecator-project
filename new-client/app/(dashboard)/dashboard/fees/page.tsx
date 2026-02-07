'use client'

import { Calculator } from 'lucide-react'
import { ComingSoon } from '@/components/dashboard/coming-soon'

export default function FeesPage() {
  return (
    <ComingSoon 
      title="Fees"
      description="Track payment processing fees from Stripe and other providers. Understand how much you're paying in transaction costs over time."
      icon={<Calculator className="h-10 w-10 text-primary" />}
    />
  )
}
