'use client'

import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { useTheme } from 'next-themes'
import { 
  LayoutDashboard, 
  TrendingUp, 
  DollarSign, 
  Users, 
  CreditCard, 
  Settings, 
  Plus, 
  ChevronDown, 
  ChevronRight,
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  Building2,
  Wallet,
  FolderKanban,
  Loader2
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { useUser } from '@/lib/hooks/use-user'
import { useProjects } from '@/lib/hooks/use-projects'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

const portfolioLinks = [
  { name: 'Overview', href: '/dashboard', icon: LayoutDashboard },
  { name: 'MRR', href: '/dashboard/mrr', icon: TrendingUp },
  { name: 'Revenue', href: '/dashboard/revenue', icon: DollarSign },
  { name: 'Customers', href: '/dashboard/customers', icon: Users },
  { name: 'Subscriptions', href: '/dashboard/subscriptions', icon: CreditCard },
]

const projectLinks = [
  { name: 'Overview', href: '', icon: LayoutDashboard },
  { name: 'MRR', href: '/mrr', icon: TrendingUp },
  { name: 'Revenue', href: '/revenue', icon: DollarSign },
  { name: 'Customers', href: '/customers', icon: Users },
  { name: 'Subscriptions', href: '/subscriptions', icon: CreditCard },
]

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [portfolioExpanded, setPortfolioExpanded] = useState(true)
  const [projectsExpanded, setProjectsExpanded] = useState(true)
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({})
  
  const { user, supabaseUser, isLoading: userLoading, trialDaysRemaining, isTrialExpired, isSubscriptionActive } = useUser()
  const { projects, isLoading: projectsLoading, refresh: refreshProjects } = useProjects()
  
  const supabase = createClient()

  useEffect(() => {
    setMounted(true)
  }, [])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    window.location.href = '/'
  }

  const toggleProjectExpanded = (projectId: string) => {
    setExpandedProjects(prev => ({ ...prev, [projectId]: !prev[projectId] }))
  }

  const isActive = (href: string) => pathname === href
  const isProjectActive = (projectId: string) => pathname.includes(`/projects/${projectId}`)

  // Calculate total MRR across all projects (simplified for now)
  const getTotalMrr = () => {
    // This would be calculated from actual metrics
    return null
  }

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
        "fixed top-0 left-0 z-50 h-full w-64 border-r border-border bg-sidebar transform transition-transform duration-200 ease-in-out lg:translate-x-0",
        sidebarOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        <div className="flex flex-col h-full">
          {/* Logo */}
          <div className="h-16 flex items-center justify-between px-4 border-b border-border">
            <Link href="/dashboard" className="flex items-center gap-2 group">
              <div className="font-mono text-lg font-bold tracking-tighter flex items-center gap-0.5">
                <span className="text-primary group-hover:animate-pulse">/</span>
                <span className="text-foreground group-hover:text-primary transition-colors">Indiecator</span>
              </div>
            </Link>
            <Button 
              variant="ghost" 
              size="icon" 
              className="lg:hidden"
              onClick={() => setSidebarOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          {/* Trial Banner */}
          {user && trialDaysRemaining !== null && trialDaysRemaining > 0 && (
            <div className="mx-3 mt-3 p-3 bg-primary/10 border border-primary/20 rounded-lg">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-primary">Trial</p>
                  <p className="text-[10px] text-muted-foreground">{trialDaysRemaining} days left</p>
                </div>
                <Link href="/dashboard/settings/billing">
                  <Button size="sm" className="h-7 text-xs">Upgrade</Button>
                </Link>
              </div>
            </div>
          )}

          {/* Navigation */}
          <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
            {/* Portfolio Section */}
            <div className="mb-4">
              <button
                onClick={() => setPortfolioExpanded(!portfolioExpanded)}
                className="w-full flex items-center justify-between px-2 py-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors"
              >
                <span className="flex items-center gap-2">
                  <FolderKanban className="h-3 w-3" />
                  Portfolio
                </span>
                {portfolioExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              </button>
              
              {portfolioExpanded && (
                <div className="mt-1 space-y-0.5">
                  {portfolioLinks.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={cn(
                        "flex items-center gap-3 px-3 py-2 text-sm rounded-md transition-colors",
                        isActive(link.href) 
                          ? "bg-primary/10 text-primary font-medium" 
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                      )}
                    >
                      <link.icon className="h-4 w-4" />
                      {link.name}
                      {isActive(link.href) && (
                        <div className="ml-auto w-1.5 h-1.5 rounded-full bg-primary" />
                      )}
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <Separator className="my-3" />

            {/* Projects Section */}
            <div>
              <button
                onClick={() => setProjectsExpanded(!projectsExpanded)}
                className="w-full flex items-center justify-between px-2 py-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Building2 className="h-3 w-3" />
                  Projects
                </span>
                {projectsExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              </button>
              
              {projectsExpanded && (
                <div className="mt-1 space-y-1">
                  {projectsLoading ? (
                    <div className="flex items-center justify-center py-4">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : projects.length === 0 ? (
                    <p className="text-xs text-muted-foreground px-3 py-2">No projects yet</p>
                  ) : (
                    projects.map((project) => (
                      <div key={project.id}>
                        <button
                          onClick={() => toggleProjectExpanded(project.id)}
                          className={cn(
                            "w-full flex items-center justify-between px-3 py-2 text-sm rounded-md transition-colors",
                            isProjectActive(project.id)
                              ? "bg-muted/50 text-foreground"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                          )}
                        >
                          <span className="flex items-center gap-2 truncate">
                            {expandedProjects[project.id] ? (
                              <ChevronDown className="h-3 w-3 shrink-0" />
                            ) : (
                              <ChevronRight className="h-3 w-3 shrink-0" />
                            )}
                            <span className="truncate">{project.name}</span>
                          </span>
                          {project.integrations?.length > 0 && (
                            <Badge variant="secondary" className="text-[10px] h-4 px-1">
                              {project.integrations.length}
                            </Badge>
                          )}
                        </button>
                        
                        {expandedProjects[project.id] && (
                          <div className="ml-4 mt-1 space-y-0.5 border-l border-border pl-3">
                            {projectLinks.map((link) => (
                              <Link
                                key={link.href}
                                href={`/dashboard/projects/${project.id}${link.href}`}
                                className={cn(
                                  "flex items-center gap-2 px-2 py-1.5 text-xs rounded-md transition-colors",
                                  isActive(`/dashboard/projects/${project.id}${link.href}`)
                                    ? "bg-primary/10 text-primary font-medium"
                                    : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                                )}
                              >
                                <link.icon className="h-3 w-3" />
                                {link.name}
                              </Link>
                            ))}
                            
                            {/* Integrations */}
                            {project.integrations?.map((integration) => (
                              <Link
                                key={integration.id}
                                href={`/dashboard/projects/${project.id}/integrations/${integration.id}`}
                                className={cn(
                                  "flex items-center gap-2 px-2 py-1.5 text-xs rounded-md transition-colors",
                                  isActive(`/dashboard/projects/${project.id}/integrations/${integration.id}`)
                                    ? "bg-primary/10 text-primary font-medium"
                                    : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                                )}
                              >
                                <div className={cn(
                                  "w-1.5 h-1.5 rounded-full",
                                  integration.lastSyncStatus === 'completed' ? "bg-emerald-500" :
                                  integration.lastSyncStatus === 'running' ? "bg-amber-500 animate-pulse" :
                                  integration.lastSyncStatus === 'failed' ? "bg-destructive" :
                                  "bg-muted-foreground"
                                )} />
                                {integration.provider.charAt(0).toUpperCase() + integration.provider.slice(1)}
                              </Link>
                            ))}
                            
                            <Link
                              href={`/dashboard/projects/${project.id}/settings`}
                              className={cn(
                                "flex items-center gap-2 px-2 py-1.5 text-xs rounded-md transition-colors",
                                isActive(`/dashboard/projects/${project.id}/settings`)
                                  ? "bg-primary/10 text-primary font-medium"
                                  : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                              )}
                            >
                              <Settings className="h-3 w-3" />
                              Settings
                            </Link>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                  
                  {/* Add Project Button */}
                  <Link
                    href="/dashboard/projects/new"
                    className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground hover:text-primary hover:bg-primary/5 rounded-md transition-colors"
                  >
                    <Plus className="h-3 w-3" />
                    New Project
                  </Link>
                </div>
              )}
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
      <div className="lg:pl-64">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="flex h-full items-center justify-between px-4 lg:px-6">
            {/* Mobile Menu Button */}
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>

            {/* Breadcrumb - would be dynamic based on route */}
            <div className="hidden lg:flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Portfolio</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
              <span className="font-medium">Overview</span>
            </div>

            {/* Right side actions */}
            <div className="flex items-center gap-2">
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
