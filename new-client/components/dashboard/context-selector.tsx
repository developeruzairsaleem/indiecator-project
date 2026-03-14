'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { 
  ChevronDown,
  Briefcase, 
  FolderKanban, 
  Plug, 
  Package,
  Check,
  Plus,
  Search,
  X
} from 'lucide-react'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useIntegrationPlans } from '@/lib/hooks/use-metrics'
import { cn } from '@/lib/utils'

interface ContextSelectorProps {
  className?: string
}

export function ContextSelector({ className }: ContextSelectorProps) {
  const router = useRouter()
  const {
    scope,
    setScope,
    selectedProjectId,
    setSelectedProjectId,
    selectedIntegrationId,
    setSelectedIntegrationId,
    selectedPlanId,
    setSelectedPlanId,
    selectedProject,
    selectedIntegration,
    projects,
    isLoading,
  } = useMetricsContext()

  const [isOpen, setIsOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  // Get current selection label (without plan)
  const getCurrentLabel = () => {
    if (scope === 'integration' && selectedIntegration) {
      return `${selectedIntegration.provider.charAt(0).toUpperCase() + selectedIntegration.provider.slice(1)}`
    }
    if ((scope === 'project' || scope === 'plan') && selectedProject) {
      if (selectedIntegration) {
        return `${selectedProject.name} › ${selectedIntegration.provider.charAt(0).toUpperCase() + selectedIntegration.provider.slice(1)}`
      }
      return selectedProject.name
    }
    return 'All Projects'
  }

  // Get icon for current scope
  const getCurrentIcon = () => {
    if (selectedIntegration) return <Plug className="h-4 w-4" />
    if (selectedProject) return <FolderKanban className="h-4 w-4" />
    return <Briefcase className="h-4 w-4" />
  }

  const handleSelect = (type: 'portfolio' | 'project' | 'integration', ids?: { 
    projectId?: string
    integrationId?: string
  }) => {
    setScope(type)
    setSelectedProjectId(ids?.projectId || null)
    setSelectedIntegrationId(ids?.integrationId || null)
    setSelectedPlanId(null) // Clear plan when changing context
    setIsOpen(false)
    setSearchQuery('')
  }

  // Filter items based on search
  const filterItems = (name: string) => {
    if (!searchQuery) return true
    return name.toLowerCase().includes(searchQuery.toLowerCase())
  }

  return (
    <div className={cn("flex items-center gap-2", className)}>
      {/* Main Context Dropdown */}
      <div className="relative">
        {isOpen && (
          <div 
            className="fixed inset-0 z-40" 
            onClick={() => {
              setIsOpen(false)
              setSearchQuery('')
            }}
          />
        )}

        <button
          onClick={() => setIsOpen(!isOpen)}
          disabled={isLoading}
          className={cn(
            "flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-lg border border-border bg-background hover:bg-muted transition-colors min-w-[160px]",
            isOpen && "ring-2 ring-primary/20"
          )}
        >
          {getCurrentIcon()}
          <span className="flex-1 text-left truncate max-w-[200px]">{getCurrentLabel()}</span>
          <ChevronDown className={cn(
            "h-4 w-4 text-muted-foreground transition-transform shrink-0",
            isOpen && "rotate-180"
          )} />
        </button>

        {isOpen && (
          <div className="absolute top-full left-0 mt-2 w-72 bg-popover border border-border rounded-lg shadow-xl z-50 overflow-hidden">
            {/* Search */}
            <div className="p-2 border-b border-border">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-muted/50 border-0 rounded-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                  autoFocus
                />
              </div>
            </div>

            {/* Options */}
            <div className="max-h-80 overflow-y-auto p-2">
              {/* Portfolio */}
              {filterItems('All Projects Portfolio') && (
                <button
                  onClick={() => handleSelect('portfolio')}
                  className={cn(
                    "w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg hover:bg-muted transition-colors",
                    scope === 'portfolio' && !selectedProjectId && "bg-primary/10 text-primary"
                  )}
                >
                  <Briefcase className="h-4 w-4" />
                  <div className="flex-1 text-left">
                    <div className="font-medium">All Projects</div>
                    <div className="text-xs text-muted-foreground">Portfolio view</div>
                  </div>
                  {scope === 'portfolio' && !selectedProjectId && <Check className="h-4 w-4" />}
                </button>
              )}

              {/* Projects & Integrations */}
              {projects.length > 0 && (
                <div className="mt-2 pt-2 border-t border-border">
                  <div className="px-3 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Projects
                  </div>
                  {projects.filter(p => filterItems(p.name)).map((project) => (
                    <div key={project.id}>
                      {/* Project Level */}
                      <button
                        onClick={() => handleSelect('project', { projectId: project.id })}
                        className={cn(
                          "w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg hover:bg-muted transition-colors",
                          scope === 'project' && selectedProjectId === project.id && !selectedIntegrationId && "bg-primary/10 text-primary"
                        )}
                      >
                        <FolderKanban className="h-4 w-4" />
                        <div className="flex-1 text-left">
                          <div className="font-medium">{project.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {project.integrations?.length || 0} integration{(project.integrations?.length || 0) !== 1 ? 's' : ''}
                          </div>
                        </div>
                        {scope === 'project' && selectedProjectId === project.id && !selectedIntegrationId && <Check className="h-4 w-4" />}
                      </button>

                      {/* Integrations under this project */}
                      {project.integrations?.filter(i => filterItems(i.provider)).map((integration) => (
                        <button
                          key={integration.id}
                          onClick={() => handleSelect('integration', { 
                            projectId: project.id, 
                            integrationId: integration.id 
                          })}
                          className={cn(
                            "w-full flex items-center gap-3 pl-8 pr-3 py-2 text-sm rounded-lg hover:bg-muted transition-colors",
                            selectedIntegrationId === integration.id && "bg-primary/10 text-primary"
                          )}
                        >
                          <div className={cn(
                            "w-2 h-2 rounded-full shrink-0",
                            integration.isActive ? "bg-emerald-500" : "bg-muted-foreground"
                          )} />
                          <Plug className="h-3.5 w-3.5 shrink-0" />
                          <div className="flex-1 text-left">
                            <span className="capitalize">{integration.provider}</span>
                          </div>
                          {selectedIntegrationId === integration.id && <Check className="h-4 w-4" />}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {/* No results */}
              {searchQuery && projects.filter(p => filterItems(p.name)).length === 0 && !filterItems('All Projects') && (
                <div className="px-3 py-4 text-sm text-center text-muted-foreground">
                  No results found
                </div>
              )}
            </div>

            <div className="p-2 border-t border-border">
              {selectedProjectId && (
                <button
                  onClick={() => {
                    router.push(`/dashboard/projects/${selectedProjectId}/integrations`)
                    setIsOpen(false)
                  }}
                  className="mb-1 w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg hover:bg-muted transition-colors"
                >
                  <Plug className="h-4 w-4" />
                  <span className="font-medium">Manage Integrations</span>
                </button>
              )}
              <button
                onClick={() => {
                  router.push('/dashboard/projects/new')
                  setIsOpen(false)
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg hover:bg-muted transition-colors text-primary"
              >
                <Plus className="h-4 w-4" />
                <span className="font-medium">Create Project</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Plan Selector - Only visible when integration is selected */}
      {selectedIntegrationId && (
        <PlanSelector />
      )}
    </div>
  )
}

// Separate Plan Selector Component
function PlanSelector() {
  const {
    scope,
    setScope,
    selectedProjectId,
    selectedIntegrationId,
    selectedPlanId,
    setSelectedPlanId,
  } = useMetricsContext()

  const [isOpen, setIsOpen] = useState(false)
  const { plans, isLoading } = useIntegrationPlans(selectedIntegrationId || '')

  const selectedPlan = selectedPlanId ? plans.find(p => p.id === selectedPlanId) : null

  const formatMrr = (amount: number) => {
    if (amount >= 100000) {
      return `$${(amount / 100000).toFixed(1)}k`
    }
    return `$${Math.round(amount / 100)}`
  }

  const handleSelectPlan = (planId: string | null) => {
    if (planId) {
      setScope('plan')
      setSelectedPlanId(planId)
    } else {
      setScope('integration')
      setSelectedPlanId(null)
    }
    setIsOpen(false)
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
        <Package className="h-4 w-4 animate-pulse" />
        <span>Loading plans...</span>
      </div>
    )
  }

  if (plans.length === 0) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground border border-dashed border-border rounded-lg">
        <Package className="h-4 w-4" />
        <span>No plans found</span>
      </div>
    )
  }

  return (
    <div className="relative">
      {isOpen && (
        <div 
          className="fixed inset-0 z-40" 
          onClick={() => setIsOpen(false)}
        />
      )}

      <button
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-lg border transition-colors min-w-[140px]",
          selectedPlan 
            ? "border-primary/50 bg-primary/5 text-primary hover:bg-primary/10" 
            : "border-border bg-background hover:bg-muted",
          isOpen && "ring-2 ring-primary/20"
        )}
      >
        <Package className="h-4 w-4" />
        <span className="flex-1 text-left truncate">
          {selectedPlan ? selectedPlan.name : 'All Plans'}
        </span>
        {selectedPlan && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              handleSelectPlan(null)
            }}
            className="p-0.5 hover:bg-primary/20 rounded"
          >
            <X className="h-3 w-3" />
          </button>
        )}
        <ChevronDown className={cn(
          "h-4 w-4 text-muted-foreground transition-transform shrink-0",
          isOpen && "rotate-180"
        )} />
      </button>

      {isOpen && (
        <div className="absolute top-full left-0 mt-2 w-64 bg-popover border border-border rounded-lg shadow-xl z-50 overflow-hidden">
          <div className="p-2">
            {/* All Plans option */}
            <button
              onClick={() => handleSelectPlan(null)}
              className={cn(
                "w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg hover:bg-muted transition-colors",
                !selectedPlanId && "bg-primary/10 text-primary"
              )}
            >
              <Package className="h-4 w-4" />
              <div className="flex-1 text-left">
                <div className="font-medium">All Plans</div>
                <div className="text-xs text-muted-foreground">Integration level</div>
              </div>
              {!selectedPlanId && <Check className="h-4 w-4" />}
            </button>

            {/* Divider */}
            <div className="my-2 border-t border-border" />

            {/* Plan list */}
            <div className="max-h-60 overflow-y-auto space-y-1">
              {plans.map((plan) => (
                <button
                  key={plan.id}
                  onClick={() => handleSelectPlan(plan.id)}
                  className={cn(
                    "w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg hover:bg-muted transition-colors",
                    selectedPlanId === plan.id && "bg-primary/10 text-primary"
                  )}
                >
                  <div className="flex-1 text-left">
                    <div className="font-medium">{plan.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatMrr(plan.mrr)} MRR · {plan.subscriptionCount} subs
                    </div>
                  </div>
                  {selectedPlanId === plan.id && <Check className="h-4 w-4" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Time Period Selector Component
interface TimePeriodSelectorProps {
  className?: string
}

export function TimePeriodSelector({ className }: TimePeriodSelectorProps) {
  const { period, setPeriod } = useMetricsContext()
  
  const periods = [
    { value: '7d', label: '7D' },
    { value: '30d', label: '30D' },
    { value: '90d', label: '90D' },
    { value: '1y', label: '1Y' },
  ] as const

  return (
    <div className={cn("flex items-center", className)}>
      {periods.map((p, i) => (
        <button
          key={p.value}
          onClick={() => setPeriod(p.value)}
          className={cn(
            "px-3 py-1.5 text-xs font-medium transition-colors",
            i === 0 && "rounded-l-lg",
            i === periods.length - 1 && "rounded-r-lg",
            period === p.value 
              ? "bg-primary text-primary-foreground" 
              : "bg-muted text-muted-foreground hover:text-foreground"
          )}
        >
          {p.label}
        </button>
      ))}
    </div>
  )
}
