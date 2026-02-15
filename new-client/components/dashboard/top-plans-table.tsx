'use client'

import { cn } from '@/lib/utils'

interface TopPlansTableProps {
  scope: string
  projectId?: string
  integrationId?: string
  period: string
  className?: string
}

function formatCurrency(amount: number): string {
  const absAmount = Math.abs(amount)
  if (absAmount >= 100000000) {
    return `$${(amount / 100000000).toFixed(2)}M`
  }
  if (absAmount >= 100000) {
    return `$${(amount / 100000).toFixed(1)}K`
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount / 100)
}

export function TopPlansTable({
  scope,
  projectId,
  integrationId,
  period,
  className,
}: TopPlansTableProps) {
  // For initial implementation, show a placeholder message
  // This can be enhanced later to fetch and display actual plan-level data from the API

  return (
    <div className={cn("text-center py-8", className)}>
      <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-muted-foreground"
        >
          <path d="M3 3h18v18H3z" />
          <path d="M9 9h6v6H9z" />
        </svg>
      </div>
      <h3 className="text-sm font-semibold mb-2">Plan Breakdown</h3>
      <p className="text-sm text-muted-foreground max-w-sm mx-auto">
        Detailed plan-level breakdown showing which subscription plans are driving new MRR growth.
      </p>
      <p className="text-xs text-muted-foreground mt-2 italic">
        Coming soon - full implementation in progress
      </p>
    </div>
  )
}
