'use client'

import Link from 'next/link'
import { useUser } from '@/lib/hooks/use-user'
import { Button } from '@/components/ui/button'
import { X, Zap, Clock } from 'lucide-react'
import { useState } from 'react'

export function TrialBanner() {
  const { user, trialDaysRemaining, isSubscriptionActive } = useUser()
  const [dismissed, setDismissed] = useState(false)

  // Don't show if paid, no trial, or dismissed
  if (isSubscriptionActive || !trialDaysRemaining || trialDaysRemaining <= 0 || dismissed) {
    return null
  }

  const isUrgent = trialDaysRemaining <= 3

  return (
    <div className={`relative border-b ${isUrgent ? 'bg-amber-500/10 border-amber-500/20' : 'bg-primary/5 border-primary/10'}`}>
      <div className="max-w-7xl mx-auto px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          {isUrgent ? (
            <Clock className="h-4 w-4 text-amber-500" />
          ) : (
            <Zap className="h-4 w-4 text-primary" />
          )}
          <p className="text-sm">
            <span className={`font-bold ${isUrgent ? 'text-amber-500' : 'text-primary'}`}>
              {trialDaysRemaining} day{trialDaysRemaining !== 1 ? 's' : ''} left
            </span>
            <span className="text-muted-foreground ml-1">
              in your free trial
            </span>
          </p>
        </div>
        
        <div className="flex items-center gap-2">
          <Link href="/dashboard/settings/billing">
            <Button size="sm" className={`h-7 text-xs ${isUrgent ? 'bg-amber-500 hover:bg-amber-600' : ''}`}>
              Upgrade Now
            </Button>
          </Link>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setDismissed(true)}
          >
            <X className="h-3 w-3" />
          </Button>
        </div>
      </div>
    </div>
  )
}
