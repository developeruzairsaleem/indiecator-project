'use client'

import Link from 'next/link'
import { useTheme } from 'next-themes'
import { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Check, Zap, Sun, Moon } from 'lucide-react'

export default function PricingPage() {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'yearly'>('monthly')

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      setMounted(true)
    })

    return () => window.cancelAnimationFrame(frameId)
  }, [])

  const features = [
    'Portfolio, app, & gateway metrics',
    'Revenue recognition (earned vs deferred)',
    'Take-home revenue after fees',
    'Diligence-ready exports',
    'FX normalization',
    'Audit trail & reconciliation',
    'Unlimited projects',
    'Unlimited integrations',
    'Priority support',
  ]

  return (
    <div className="min-h-screen bg-background">
      {/* Grid Background */}
      <div className="fixed inset-0 -z-10 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:14px_24px]">
        <div className="absolute left-0 right-0 top-0 -z-10 m-auto h-[310px] w-[310px] rounded-full bg-primary/20 opacity-20 blur-[100px]" />
      </div>

      {/* Header */}
      <header className="border-b border-border/40 bg-background/70 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2 group">
              <div className="font-mono text-lg font-bold tracking-tighter flex items-center gap-0.5">
                <span className="text-primary group-hover:animate-pulse">/</span>
                <span className="text-foreground group-hover:text-primary transition-colors">Indiecator</span>
              </div>
            </Link>
          </div>
          
          <div className="flex items-center gap-3">
            {mounted && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                className="h-8 w-8"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>
            )}
            <Link href="/login">
              <Button variant="ghost" size="sm">Sign In</Button>
            </Link>
            <Link href="/signup">
              <Button size="sm" className="glow-primary">Get Started</Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="py-24">
        <div className="max-w-4xl mx-auto px-6">
          {/* Header */}
          <div className="text-center mb-16">
            <Badge variant="outline" className="mb-4">
              <Zap className="h-3 w-3 mr-1" />
              Simple Pricing
            </Badge>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-4">
              Accuracy for your entire portfolio
            </h1>
            <p className="text-xl text-muted-foreground">
              14-day free trial. No credit card required.
            </p>
          </div>

          {/* Pricing Card */}
          <div className="border border-border bg-card shadow-sm overflow-hidden flex flex-col lg:flex-row relative">
            {/* Left: Price */}
            <div className="flex-1 p-8 lg:p-12 flex flex-col justify-center">
              <div className="mb-6">
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-bold uppercase tracking-wider mb-4">
                  <Zap className="w-3 h-3" />
                  Pro Plan
                </div>
                <h2 className="text-2xl font-bold mb-2">Portfolio License</h2>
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
            <div className="w-full h-px lg:w-px lg:h-auto border-t lg:border-t-0 lg:border-l border-dashed border-border" />

            {/* Right: Features & CTA */}
            <div className="lg:w-[45%] bg-muted/30 p-8 lg:p-12 flex flex-col justify-between">
              <ul className="space-y-4 mb-8">
                {features.map((feat) => (
                  <li key={feat} className="flex items-center gap-3 text-sm">
                    <div className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </div>
                    <span className="text-foreground/80">{feat}</span>
                  </li>
                ))}
              </ul>
              
              <div>
                <Link href="/signup">
                  <Button size="lg" className="w-full h-12 font-bold glow-primary">
                    Start 14-day trial
                  </Button>
                </Link>
                <p className="text-center text-[10px] text-muted-foreground mt-4">
                  No credit card required. Cancel anytime.
                </p>
              </div>
            </div>
          </div>

          {/* FAQ Link */}
          <p className="text-center text-sm text-muted-foreground mt-12">
            Have questions?{' '}
            <Link href="/#faq" className="text-primary hover:underline">
              Check our FAQ
            </Link>
            {' '}or{' '}
            <a href="mailto:support@indiecator.com" className="text-primary hover:underline">
              contact us
            </a>
          </p>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-border/30 py-8">
        <div className="max-w-6xl mx-auto px-6 text-center">
          <p className="text-xs text-muted-foreground">
            © 2024 Indiecator. Built for indie hackers, by indie hackers.
          </p>
        </div>
      </footer>
    </div>
  )
}
