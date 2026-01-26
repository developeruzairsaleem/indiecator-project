'use client'

import { useState } from 'react'
import { useUser } from '@/lib/hooks/use-user'
import { createCheckoutSession, createBillingPortalSession } from '@/lib/api'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { 
  Loader2, 
  CreditCard, 
  Check, 
  Zap,
  ExternalLink,
  Calendar
} from 'lucide-react'

export default function BillingPage() {
  const { user, isLoading, trialDaysRemaining, isSubscriptionActive } = useUser()
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'yearly'>('monthly')
  const [isCheckoutLoading, setIsCheckoutLoading] = useState(false)
  const [isPortalLoading, setIsPortalLoading] = useState(false)
  
  const supabase = createClient()

  const handleCheckout = async () => {
    setIsCheckoutLoading(true)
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
      setIsCheckoutLoading(false)
    }
  }

  const handleManageBilling = async () => {
    setIsPortalLoading(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Not authenticated')
      
      const { url } = await createBillingPortalSession(session.access_token)
      window.location.href = url
    } catch (error) {
      console.error('Portal error:', error)
    } finally {
      setIsPortalLoading(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const isPaid = user?.subscriptionStatus === 'active'
  const isTrial = user?.subscriptionStatus === 'trialing'

  return (
    <div className="max-w-3xl space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Billing & Subscription</h1>
        <p className="text-muted-foreground">
          Manage your subscription and billing information
        </p>
      </div>

      {/* Current Plan */}
      <div className="border border-border bg-card p-6">
        <div className="flex items-start justify-between mb-6">
          <div>
            <h3 className="font-bold mb-1">Current Plan</h3>
            <div className="flex items-center gap-2">
              {isPaid ? (
                <Badge className="bg-primary/10 text-primary border-primary/20">
                  <Zap className="h-3 w-3 mr-1" />
                  Pro Plan
                </Badge>
              ) : isTrial ? (
                <Badge className="bg-amber-500/10 text-amber-500 border-amber-500/20">
                  <Calendar className="h-3 w-3 mr-1" />
                  Trial ({trialDaysRemaining} days left)
                </Badge>
              ) : (
                <Badge variant="secondary">
                  Free
                </Badge>
              )}
            </div>
          </div>
          
          {isPaid && (
            <Button variant="outline" onClick={handleManageBilling} disabled={isPortalLoading}>
              {isPortalLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  Manage Billing
                  <ExternalLink className="h-4 w-4 ml-2" />
                </>
              )}
            </Button>
          )}
        </div>

        {isPaid && user?.currentPeriodEnd && (
          <div className="p-4 bg-muted/50 rounded-lg">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Next billing date</p>
                <p className="text-xs text-muted-foreground">
                  Your subscription will renew automatically
                </p>
              </div>
              <p className="font-mono font-bold">
                {new Date(user.currentPeriodEnd).toLocaleDateString('en-US', {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Upgrade Section (only show if not paid) */}
      {!isPaid && (
        <div className="border border-primary/20 bg-primary/5 p-6 relative overflow-hidden">
          {/* Decorative */}
          <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-full blur-3xl -z-10" />
          
          <div className="flex items-center gap-2 mb-4">
            <Zap className="h-5 w-5 text-primary" />
            <h3 className="font-bold">Upgrade to Pro</h3>
          </div>
          
          <p className="text-muted-foreground mb-6">
            Get access to all features and unlimited projects
          </p>

          {/* Pricing Toggle */}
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
              Yearly <span className="text-emerald-500 text-xs font-bold ml-1">-20%</span>
            </span>
          </div>

          {/* Price */}
          <div className="text-center mb-6">
            <div className="flex items-baseline justify-center gap-1">
              <span className="text-4xl font-bold">
                ${billingPeriod === 'monthly' ? '29' : '24'}
              </span>
              <span className="text-muted-foreground">/month</span>
            </div>
            {billingPeriod === 'yearly' && (
              <p className="text-xs text-muted-foreground mt-1">
                Billed annually (${24 * 12}/year)
              </p>
            )}
          </div>

          {/* Features */}
          <ul className="space-y-3 mb-6">
            {[
              'Portfolio, project & integration metrics',
              'Revenue recognition (earned vs deferred)',
              'Take-home revenue after fees',
              'Diligence-ready exports',
              'FX normalization',
              'Unlimited projects & integrations',
            ].map((feature) => (
              <li key={feature} className="flex items-center gap-2 text-sm">
                <div className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center">
                  <Check className="w-3 h-3" />
                </div>
                {feature}
              </li>
            ))}
          </ul>

          <Button 
            className="w-full glow-primary" 
            size="lg"
            onClick={handleCheckout}
            disabled={isCheckoutLoading}
          >
            {isCheckoutLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <CreditCard className="h-4 w-4 mr-2" />
                {isTrial ? 'Upgrade Now' : 'Start Free Trial'}
              </>
            )}
          </Button>
          
          <p className="text-center text-xs text-muted-foreground mt-4">
            {isTrial ? 'Cancel anytime. No questions asked.' : '14-day free trial. No credit card required.'}
          </p>
        </div>
      )}

      {/* Payment Method (only show if paid) */}
      {isPaid && (
        <div className="border border-border bg-card p-6">
          <h3 className="font-bold mb-4">Payment Method</h3>
          
          <div className="flex items-center justify-between p-4 bg-muted/50 rounded-lg">
            <div className="flex items-center gap-3">
              <div className="w-10 h-6 bg-gradient-to-r from-blue-600 to-blue-400 rounded flex items-center justify-center">
                <span className="text-white text-xs font-bold">VISA</span>
              </div>
              <div>
                <p className="text-sm font-medium">•••• •••• •••• 4242</p>
                <p className="text-xs text-muted-foreground">Expires 12/24</p>
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={handleManageBilling}>
              Update
            </Button>
          </div>
        </div>
      )}

      {/* Billing History */}
      <div className="border border-border bg-card overflow-hidden">
        <div className="p-6 border-b border-border">
          <h3 className="font-bold">Billing History</h3>
        </div>
        
        <div className="p-6 text-center text-muted-foreground">
          <CreditCard className="h-8 w-8 mx-auto mb-3 opacity-50" />
          <p>No billing history yet</p>
        </div>
      </div>
    </div>
  )
}
