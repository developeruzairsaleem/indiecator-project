'use client'

import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { useTheme } from 'next-themes'
import { 
  TrendingUp, 
  DollarSign, 
  Users, 
  CreditCard, 
  Settings, 
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  Wallet,
  Loader2,
  BarChart3,
  ArrowUpRight,
  ArrowDownRight,
  UserPlus,
  UserMinus,
  RefreshCw,
  Percent,
  Activity,
  Target,
  Calculator
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { useUser } from '@/lib/hooks/use-user'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { MetricsProvider } from '@/lib/context/metrics-context'
import { ContextSelector, TimePeriodSelector } from '@/components/dashboard/context-selector'

// Metrics navigation structure - like Baremetrics
const revenueLinks = [
  { name: 'MRR', href: '/dashboard/mrr', icon: TrendingUp },
  { name: 'ARR', href: '/dashboard/arr', icon: BarChart3 },
  { name: 'Cashflow', href: '/dashboard/cashflow', icon: DollarSign },
  { name: 'Fees', href: '/dashboard/fees', icon: Calculator },
]

const movementLinks = [
  { name: 'New MRR', href: '/dashboard/new-mrr', icon: UserPlus },
  { name: 'Expansion', href: '/dashboard/expansion', icon: ArrowUpRight },
  { name: 'Contraction', href: '/dashboard/contraction', icon: ArrowDownRight },
  { name: 'Churn', href: '/dashboard/churn', icon: UserMinus },
  { name: 'Reactivation', href: '/dashboard/reactivation', icon: RefreshCw },
]

const customerLinks = [
  { name: 'Active Customers', href: '/dashboard/customers', icon: Users },
  { name: 'ARPU', href: '/dashboard/arpu', icon: Target },
  { name: 'LTV', href: '/dashboard/ltv', icon: Activity },
  { name: 'Subscriptions', href: '/dashboard/subscriptions', icon: CreditCard },
]

const churnLinks = [
  { name: 'User Churn Rate', href: '/dashboard/user-churn', icon: Percent },
  { name: 'Revenue Churn', href: '/dashboard/revenue-churn', icon: Percent },
]

function DashboardLayoutContent({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  
  const { user, isLoading: userLoading, trialDaysRemaining, isTrialExpired, isSubscriptionActive } = useUser()
  
  const supabase = createClient()

  useEffect(() => {
    setMounted(true)
  }, [])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    window.location.href = '/'
  }

  const isActive = (href: string) => pathname === href

  if (userLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={cn(
        "fixed top-0 left-0 z-50 h-full w-56 border-r border-border bg-sidebar transform transition-transform duration-200 ease-in-out lg:translate-x-0",
        sidebarOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        <div className="flex flex-col h-full">
          {/* Logo */}
          <div className="h-14 flex items-center justify-between px-4 border-b border-border">
            <Link href="/dashboard" className="flex items-center gap-2 group">
              <div className="font-mono text-lg font-bold tracking-tighter flex items-center gap-0.5">
                <span className="text-primary group-hover:animate-pulse">/</span>
                <span className="text-foreground group-hover:text-primary transition-colors">Indiecator</span>
              </div>
            </Link>
            <Button 
              variant="ghost" 
              size="icon" 
              className="lg:hidden h-8 w-8"
              onClick={() => setSidebarOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          {/* Trial Banner */}
          {user && trialDaysRemaining !== null && trialDaysRemaining > 0 && (
            <div className="mx-3 mt-3 p-2 bg-primary/10 border border-primary/20 rounded-lg">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-primary">Trial</p>
                  <p className="text-[10px] text-muted-foreground">{trialDaysRemaining} days left</p>
                </div>
                <Link href="/dashboard/settings/billing">
                  <Button size="sm" className="h-6 text-[10px] px-2">Upgrade</Button>
                </Link>
              </div>
            </div>
          )}

          {/* Navigation */}
          <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
            {/* Overview Link */}
            <Link
              href="/dashboard"
              className={cn(
                "flex items-center gap-3 px-3 py-2 text-sm rounded-md transition-colors mb-2",
                isActive('/dashboard') 
                  ? "bg-primary/10 text-primary font-medium" 
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              <BarChart3 className="h-4 w-4" />
              Overview
            </Link>

            <Separator className="my-3" />

            {/* Revenue Section */}
            <div className="mb-4">
              <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Revenue
              </p>
              <div className="mt-1 space-y-0.5">
                {revenueLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      "flex items-center gap-3 px-3 py-1.5 text-sm rounded-md transition-colors",
                      isActive(link.href) 
                        ? "bg-primary/10 text-primary font-medium" 
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                    )}
                  >
                    <link.icon className="h-4 w-4" />
                    {link.name}
                  </Link>
                ))}
              </div>
            </div>

            {/* MRR Movements Section */}
            <div className="mb-4">
              <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                MRR Movements
              </p>
              <div className="mt-1 space-y-0.5">
                {movementLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      "flex items-center gap-3 px-3 py-1.5 text-sm rounded-md transition-colors",
                      isActive(link.href) 
                        ? "bg-primary/10 text-primary font-medium" 
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                    )}
                  >
                    <link.icon className="h-4 w-4" />
                    {link.name}
                  </Link>
                ))}
              </div>
            </div>

            {/* Customer Section */}
            <div className="mb-4">
              <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Customer
              </p>
              <div className="mt-1 space-y-0.5">
                {customerLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      "flex items-center gap-3 px-3 py-1.5 text-sm rounded-md transition-colors",
                      isActive(link.href) 
                        ? "bg-primary/10 text-primary font-medium" 
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                    )}
                  >
                    <link.icon className="h-4 w-4" />
                    {link.name}
                  </Link>
                ))}
              </div>
            </div>

            {/* Churn Section */}
            <div className="mb-4">
              <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Churn
              </p>
              <div className="mt-1 space-y-0.5">
                {churnLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      "flex items-center gap-3 px-3 py-1.5 text-sm rounded-md transition-colors",
                      isActive(link.href) 
                        ? "bg-primary/10 text-primary font-medium" 
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                    )}
                  >
                    <link.icon className="h-4 w-4" />
                    {link.name}
                  </Link>
                ))}
              </div>
            </div>
          </nav>

          {/* Bottom Section */}
          <div className="border-t border-border p-3 space-y-1">
            <Link
              href="/dashboard/settings"
              className={cn(
                "flex items-center gap-3 px-3 py-2 text-sm rounded-md transition-colors",
                isActive('/dashboard/settings')
                  ? "bg-primary/10 text-primary font-medium"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              <Settings className="h-4 w-4" />
              Settings
            </Link>
            <Link
              href="/dashboard/settings/billing"
              className={cn(
                "flex items-center gap-3 px-3 py-2 text-sm rounded-md transition-colors",
                isActive('/dashboard/settings/billing')
                  ? "bg-primary/10 text-primary font-medium"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              <Wallet className="h-4 w-4" />
              Billing
            </Link>
            
            <Separator className="my-2" />
            
            {/* User Info */}
            <div className="flex items-center gap-3 px-3 py-2">
              <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold">
                {user?.name?.charAt(0) || user?.email?.charAt(0) || '?'}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{user?.name || 'User'}</p>
                <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
              </div>
              <div className="flex items-center gap-1">
                {mounted && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                  >
                    {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  onClick={handleSignOut}
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="lg:pl-56">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="flex h-full items-center justify-between px-4 lg:px-6 gap-4">
            {/* Left side - Mobile Menu + Context Selector */}
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden h-8 w-8"
                onClick={() => setSidebarOpen(true)}
              >
                <Menu className="h-5 w-5" />
              </Button>

              {/* Context Selector */}
              <ContextSelector />
            </div>

            {/* Right side - Time Period + Actions */}
            <div className="flex items-center gap-3">
              {/* Time Period Selector */}
              <TimePeriodSelector className="hidden sm:flex" />

              {isTrialExpired && !isSubscriptionActive && (
                <Link href="/dashboard/settings/billing">
                  <Button size="sm" className="glow-primary">
                    Upgrade Now
                  </Button>
                </Link>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="p-4 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  )
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <MetricsProvider>
      <DashboardLayoutContent>
        {children}
      </DashboardLayoutContent>
    </MetricsProvider>
  )
}
