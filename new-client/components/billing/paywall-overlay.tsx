'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useUser } from '@/lib/hooks/use-user'
import { createCheckoutSession } from '@/lib/api'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Lock, Zap, Check, Loader2, CreditCard } from 'lucide-react'

export function PaywallOverlay() {
  const { user, isTrialExpired, isSubscriptionActive } = useUser()
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'yearly'>('monthly')
  const [isLoading, setIsLoading] = useState(false)
  
  const supabase = createClient()

  // Don't show if subscription is active or trial not expired
  if (isSubscriptionActive || !isTrialExpired) {
    return null
  }

  const handleCheckout = async () => {
    setIsLoading(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Not authenticated')
      
      const priceId = billingPeriod === 'monthly' 
        ? process.env.NEXT_PUBLIC_STRIPE_PRICE_MONTHLY 
        : process.env.NEXT_PUBLIC_STRIPE_PRICE_YEARLY
      
      const { url } = await createCheckoutSession(session.access_token, priceId || 'price_default')
      window.location.href = url
    } catch (error) {
      console.error('Checkout error:', error)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop with blur */}
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" />
      
      {/* Content */}
      <div className="relative w-full max-w-lg border border-border bg-card shadow-2xl">
        {/* Header */}
        <div className="p-8 text-center border-b border-border">
          <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
            <Lock className="h-8 w-8 text-primary" />
          </div>
          <h2 className="text-2xl font-bold mb-2">Your Trial Has Ended</h2>
          <p className="text-muted-foreground">
            Subscribe to continue accessing your metrics and data.
          </p>
        </div>

        {/* Pricing */}
        <div className="p-8">
          {/* Toggle */}
          <div className="flex items-center justify-center gap-4 mb-6">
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
              Yearly <Badge variant="secondary" className="ml-1 text-xs bg-emerald-500/10 text-emerald-500 border-emerald-500/20">Save 20%</Badge>
            </span>
          </div>

          {/* Price */}
          <div className="text-center mb-8">
            <div className="flex items-baseline justify-center gap-1">
              <span className="text-5xl font-bold">
                ${billingPeriod === 'monthly' ? '29' : '24'}
              </span>
              <span className="text-muted-foreground">/mo</span>
            </div>
            {billingPeriod === 'yearly' && (
              <p className="text-sm text-muted-foreground mt-2">
                Billed annually at ${24 * 12}
              </p>
            )}
          </div>

          {/* Features */}
          <ul className="space-y-3 mb-8">
            {[
              'Full access to all metrics',
              'Unlimited projects & integrations',
              'Revenue recognition & take-home',
              'Diligence-ready exports',
            ].map((feature) => (
              <li key={feature} className="flex items-center gap-2 text-sm">
                <div className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center">
                  <Check className="w-3 h-3" />
                </div>
                {feature}
              </li>
            ))}
          </ul>

          {/* CTA */}
          <Button 
            className="w-full h-12 font-bold glow-primary" 
            size="lg"
            onClick={handleCheckout}
            disabled={isLoading}
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <CreditCard className="h-4 w-4 mr-2" />
                Subscribe Now
              </>
            )}
          </Button>

          <p className="text-center text-xs text-muted-foreground mt-4">
            Your data is safe and will be available after payment.
          </p>
        </div>
      </div>
    </div>
  )
}
