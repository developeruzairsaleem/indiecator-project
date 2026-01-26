'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Check, Zap, Loader2 } from 'lucide-react'

interface PricingCardProps {
  onCheckout?: (priceId: string) => Promise<void>
}

export function PricingCard({ onCheckout }: PricingCardProps) {
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'yearly'>('monthly')
  const [isLoading, setIsLoading] = useState(false)

  const handleClick = async () => {
    if (!onCheckout) return
    setIsLoading(true)
    try {
      const priceId = billingPeriod === 'monthly' 
        ? process.env.NEXT_PUBLIC_STRIPE_PRICE_MONTHLY 
        : process.env.NEXT_PUBLIC_STRIPE_PRICE_YEARLY
      await onCheckout(priceId || 'price_default')
    } finally {
      setIsLoading(false)
    }
  }

  const features = [
    'Portfolio, app, & gateway metrics',
    'Revenue recognition (earned vs deferred)',
    'Take-home revenue after fees',
    'Diligence-ready exports',
    'FX normalization',
    'Audit trail & reconciliation',
    'Unlimited projects',
    'Unlimited integrations',
  ]

  return (
    <div className="border border-border bg-card shadow-sm overflow-hidden flex flex-col md:flex-row relative group hover:border-border/80 transition-colors">
      {/* Left: Value & Price */}
      <div className="flex-1 p-8 md:p-12 flex flex-col justify-center relative">
        <div className="mb-6">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-bold uppercase tracking-wider mb-4">
            <Zap className="w-3 h-3" />
            Pro Plan
          </div>
          <h3 className="text-2xl font-bold mb-2">Portfolio License</h3>
          <p className="text-muted-foreground text-sm leading-relaxed">
            Regular price will be $59/month. Lock in early access pricing now.
          </p>
        </div>

        <div className="flex items-baseline gap-1 mb-8">
          <span className="text-5xl font-bold tracking-tighter">
            ${billingPeriod === 'monthly' ? '29' : '24'}
          </span>
          <span className="text-muted-foreground font-medium">/mo</span>
        </div>

        {/* Billing Toggle */}
        <div className="flex items-center gap-4">
          <span className={`text-sm font-medium ${billingPeriod === 'monthly' ? 'text-foreground' : 'text-muted-foreground'}`}>
            Monthly
          </span>
          <button
            onClick={() => setBillingPeriod(billingPeriod === 'monthly' ? 'yearly' : 'monthly')}
            className={`relative w-12 h-6 border border-border transition-colors rounded-full ${billingPeriod === 'yearly' ? 'bg-primary' : 'bg-muted'}`}
          >
            <div className={`absolute top-0.5 w-5 h-5 bg-background border border-border transition-transform rounded-full ${billingPeriod === 'yearly' ? 'translate-x-6' : 'translate-x-0.5'}`} />
          </button>
          <span className={`text-sm font-medium ${billingPeriod === 'yearly' ? 'text-foreground' : 'text-muted-foreground'}`}>
            Yearly <span className="text-emerald-500 text-xs font-bold ml-1">-20%</span>
          </span>
        </div>
      </div>

      {/* Divider */}
      <div className="w-full h-px md:w-px md:h-auto border-t md:border-t-0 md:border-l border-dashed border-border" />

      {/* Right: Features & CTA */}
      <div className="md:w-[40%] bg-muted/30 p-8 md:p-12 flex flex-col justify-between border-l border-dashed border-border/50">
        <ul className="space-y-4 mb-8">
          {features.map((feat) => (
            <li key={feat} className="flex items-center gap-3 text-sm">
              <div className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center">
                <Check className="w-3 h-3" />
              </div>
              <span className="text-foreground/80">{feat}</span>
            </li>
          ))}
        </ul>
        
        <div>
          <Button 
            size="lg" 
            className="w-full h-12 font-bold glow-primary"
            onClick={handleClick}
            disabled={isLoading}
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              'Start 14-day trial'
            )}
          </Button>
          <p className="text-center text-[10px] text-muted-foreground mt-4">
            No credit card required.
          </p>
        </div>
      </div>
    </div>
  )
}
