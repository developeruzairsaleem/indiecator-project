'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Briefcase,
  Check,
  ChevronDown,
  FolderKanban,
  Package,
  Plus,
  Plug,
  X,
} from 'lucide-react'
import { DateRangePicker } from '@/components/dashboard/date-range-picker'
import { useMetricsContext } from '@/lib/context/metrics-context'
import { useAvailablePlans } from '@/lib/hooks/use-metrics'
import { cn } from '@/lib/utils'
import { formatMinorCurrencyCompact } from '@/lib/format-money'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'

interface ContextSelectorProps {
  className?: string
}

type FilterKey = 'project' | 'integration' | 'plan'

type IntegrationOption = {
  id: string
  provider: string
  isActive: boolean
  projectId: string
  projectName: string
}

function formatProvider(provider: string) {
  return provider.charAt(0).toUpperCase() + provider.slice(1)
}

function formatPlanMrr(amount: number, currency: string) {
  return formatMinorCurrencyCompact(amount, currency)
}

function FilterButton({
  icon,
  title,
  value,
  isActive,
  isOpen,
  onToggle,
  onClear,
}: {
  icon: React.ReactNode
  title: string
  value: string
  isActive: boolean
  isOpen: boolean
  onToggle: () => void
  onClear?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        'flex h-10 min-w-0 max-w-full items-center gap-3 rounded-xl border px-3 text-left transition-colors sm:min-w-[168px] sm:max-w-[240px]',
        isOpen
          ? 'border-primary/40 bg-primary/5 shadow-sm'
          : isActive
            ? 'border-primary/25 bg-primary/5 hover:bg-primary/10'
            : 'border-border bg-background hover:bg-muted'
      )}
    >
      <div
        className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
          isActive || isOpen
            ? 'border-primary/20 bg-primary/10 text-primary'
            : 'border-border bg-muted/60 text-muted-foreground'
        )}
      >
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {title}
        </p>
        <p className="truncate text-sm font-medium text-foreground">{value}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {isActive && onClear && (
          <span
            role="button"
            tabIndex={0}
            onClick={(event) => {
              event.stopPropagation()
              onClear()
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                onClear()
              }
            }}
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={`Clear ${title.toLowerCase()} filter`}
          >
            <X className="h-3.5 w-3.5" />
          </span>
        )}
        <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
      </div>
    </button>
  )
}

function DropdownContainer({
  widthClassName,
  children,
}: {
  widthClassName?: string
  children: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'absolute left-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-border bg-popover shadow-2xl',
        widthClassName || 'w-[min(92vw,360px)]'
      )}
    >
      {children}
    </div>
  )
}

function MenuSectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 pb-2 pt-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
      {children}
    </div>
  )
}

function MenuItem({
  active,
  onClick,
  title,
  subtitle,
  leading,
  trailing,
}: {
  active?: boolean
  onClick: () => void
  title: string
  subtitle?: string | null
  leading?: React.ReactNode
  trailing?: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
        active ? 'bg-primary/10 text-primary' : 'hover:bg-muted'
      )}
    >
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{title}</div>
        {subtitle ? (
          <div className="truncate text-xs text-muted-foreground">{subtitle}</div>
        ) : null}
      </div>
      <div className="shrink-0">{active ? <Check className="h-4 w-4" /> : trailing}</div>
    </button>
  )
}

export function ContextSelector({ className }: ContextSelectorProps) {
  const reportingCurrency = useReportingCurrency()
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
    setSelectedPlanName,
    selectedProject,
    selectedIntegration,
    projects,
  } = useMetricsContext()
  const { plans, isLoading: plansLoading } = useAvailablePlans()

  const [openFilter, setOpenFilter] = useState<FilterKey | null>(null)

  const integrations = useMemo<IntegrationOption[]>(
    () =>
      projects.flatMap((project) =>
        (project.integrations || []).map((integration) => ({
          id: integration.id,
          provider: integration.provider,
          isActive: integration.isActive,
          projectId: project.id,
          projectName: project.name,
        }))
      ),
    [projects]
  )

  const selectedPlan = useMemo(
    () => (selectedPlanId ? plans.find((plan) => plan.id === selectedPlanId) || null : null),
    [plans, selectedPlanId]
  )

  const visibleIntegrations = useMemo(
    () =>
      integrations.filter((integration) =>
        !selectedProjectId || integration.projectId === selectedProjectId
      ),
    [integrations, selectedProjectId]
  )

  const visiblePlans = useMemo(
    () =>
      plans.filter((plan) => {
        if (selectedProjectId && plan.projectId !== selectedProjectId) return false
        if (selectedIntegrationId && plan.integrationId !== selectedIntegrationId) return false
        return true
      }),
    [plans, selectedIntegrationId, selectedProjectId]
  )

  const groupedIntegrations = useMemo(() => {
    const groups = new Map<string, { label: string; items: IntegrationOption[] }>()

    for (const integration of visibleIntegrations) {
      const key = selectedProjectId ? 'current-project' : integration.projectId
      const label = selectedProjectId ? 'Project integrations' : integration.projectName

      if (!groups.has(key)) {
        groups.set(key, { label, items: [] })
      }

      groups.get(key)?.items.push(integration)
    }

    return Array.from(groups.values())
  }, [selectedProjectId, visibleIntegrations])

  const groupedPlans = useMemo(() => {
    const groups = new Map<string, { label: string; items: typeof plans }>()

    for (const plan of visiblePlans) {
      const label = selectedIntegrationId
        ? 'Plans'
        : `${plan.projectName || 'Unknown project'} · ${plan.integrationProvider ? formatProvider(plan.integrationProvider) : 'Integration'}`
      const key = selectedIntegrationId
        ? 'current-integration'
        : `${plan.projectId || 'project'}:${plan.integrationId || 'integration'}`

      if (!groups.has(key)) {
        groups.set(key, { label, items: [] })
      }

      groups.get(key)?.items.push(plan)
    }

    return Array.from(groups.values())
  }, [selectedIntegrationId, visiblePlans])

  const projectLabel = selectedProject?.name || 'All projects'
  const integrationLabel = selectedIntegration
    ? formatProvider(selectedIntegration.provider)
    : selectedProject
      ? 'All integrations'
      : 'Any integration'
  const planLabel = selectedPlan?.name || (selectedIntegration ? 'All plans' : 'All workspace plans')

  function closeDropdowns() {
    setOpenFilter(null)
  }

  function toggleDropdown(filter: FilterKey) {
    setOpenFilter((current) => (current === filter ? null : filter))
  }

  function handleProjectSelect(projectId: string | null) {
    if (!projectId) {
      setScope('portfolio')
      setSelectedProjectId(null)
      setSelectedIntegrationId(null)
      setSelectedPlanId(null)
      setSelectedPlanName(null)
      closeDropdowns()
      return
    }

    setScope('project')
    setSelectedProjectId(projectId)
    setSelectedIntegrationId(null)
    setSelectedPlanId(null)
    setSelectedPlanName(null)
    closeDropdowns()
  }

  function handleIntegrationSelect(integration: IntegrationOption | null) {
    if (!integration) {
      setSelectedIntegrationId(null)
      setSelectedPlanId(null)
      setSelectedPlanName(null)
      setScope(selectedProjectId ? 'project' : 'portfolio')
      closeDropdowns()
      return
    }

    setScope('integration')
    setSelectedProjectId(integration.projectId)
    setSelectedIntegrationId(integration.id)
    setSelectedPlanId(null)
    setSelectedPlanName(null)
    closeDropdowns()
  }

  function handlePlanSelect(plan: (typeof plans)[number] | null) {
    if (!plan) {
      setSelectedPlanId(null)
      setSelectedPlanName(null)
      setScope(selectedIntegrationId ? 'integration' : selectedProjectId ? 'project' : 'portfolio')
      closeDropdowns()
      return
    }

    setScope('plan')
    setSelectedProjectId(plan.projectId || null)
    setSelectedIntegrationId(plan.integrationId || null)
    setSelectedPlanId(plan.id)
    setSelectedPlanName(plan.name)
    closeDropdowns()
  }

  return (
    <div className={cn('relative min-w-0', className)}>
      {openFilter && (
        <div className="fixed inset-0 z-40" onClick={closeDropdowns} />
      )}

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="relative z-50">
          <FilterButton
            icon={<FolderKanban className="h-4 w-4" />}
            title="Project"
            value={projectLabel}
            isActive={Boolean(selectedProjectId)}
            isOpen={openFilter === 'project'}
            onToggle={() => toggleDropdown('project')}
            onClear={selectedProjectId ? () => handleProjectSelect(null) : undefined}
          />

          {openFilter === 'project' && (
            <DropdownContainer widthClassName="w-[min(92vw,340px)]">
              <div className="border-b border-border px-4 py-3">
                <p className="text-sm font-semibold">Projects</p>
                <p className="text-xs text-muted-foreground">
                  Switch between your portfolio view and project-level reporting.
                </p>
              </div>

              <div className="max-h-[26rem] overflow-y-auto p-2">
                <MenuItem
                  active={scope === 'portfolio' && !selectedProjectId}
                  onClick={() => handleProjectSelect(null)}
                  title="All projects"
                  subtitle="Portfolio-wide view"
                  leading={
                    <div className="rounded-lg border border-border bg-muted/60 p-1.5 text-muted-foreground">
                      <Briefcase className="h-4 w-4" />
                    </div>
                  }
                />

                <MenuSectionTitle>Projects</MenuSectionTitle>

                {projects.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                    No projects yet.
                  </p>
                ) : (
                  projects.map((project) => (
                    <MenuItem
                      key={project.id}
                      active={scope === 'project' && selectedProjectId === project.id && !selectedIntegrationId}
                      onClick={() => handleProjectSelect(project.id)}
                      title={project.name}
                      subtitle={`${project.integrations?.length || 0} integration${(project.integrations?.length || 0) === 1 ? '' : 's'}`}
                      leading={
                        <div className="rounded-lg border border-border bg-muted/60 p-1.5 text-muted-foreground">
                          <FolderKanban className="h-4 w-4" />
                        </div>
                      }
                    />
                  ))
                )}
              </div>

              <div className="border-t border-border p-2">
                <button
                  type="button"
                  onClick={() => {
                    closeDropdowns()
                    router.push('/dashboard/projects/new')
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-primary transition-colors hover:bg-muted"
                >
                  <Plus className="h-4 w-4" />
                  Create project
                </button>
              </div>
            </DropdownContainer>
          )}
        </div>

        <div className="relative z-50">
          <FilterButton
            icon={<Plug className="h-4 w-4" />}
            title="Integration"
            value={integrationLabel}
            isActive={Boolean(selectedIntegrationId)}
            isOpen={openFilter === 'integration'}
            onToggle={() => toggleDropdown('integration')}
            onClear={selectedIntegrationId ? () => handleIntegrationSelect(null) : undefined}
          />

          {openFilter === 'integration' && (
            <DropdownContainer widthClassName="w-[min(92vw,360px)]">
              <div className="border-b border-border px-4 py-3">
                <p className="text-sm font-semibold">Integrations</p>
                <p className="text-xs text-muted-foreground">
                  {selectedProject
                    ? `Showing integrations inside ${selectedProject.name}.`
                    : 'Showing integrations across all projects.'}
                </p>
              </div>

              <div className="max-h-[26rem] overflow-y-auto p-2">
                <MenuItem
                  active={!selectedIntegrationId && Boolean(selectedProjectId ? scope === 'project' : scope === 'portfolio')}
                  onClick={() => handleIntegrationSelect(null)}
                  title={selectedProject ? 'All integrations in project' : 'Any integration'}
                  subtitle={selectedProject ? selectedProject.name : 'No integration filter'}
                  leading={
                    <div className="rounded-lg border border-border bg-muted/60 p-1.5 text-muted-foreground">
                      <Plug className="h-4 w-4" />
                    </div>
                  }
                />

                {groupedIntegrations.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                    No integrations found.
                  </p>
                ) : (
                  groupedIntegrations.map((group) => (
                    <div key={group.label}>
                      <MenuSectionTitle>{group.label}</MenuSectionTitle>
                      {group.items.map((integration) => (
                        <MenuItem
                          key={integration.id}
                          active={selectedIntegrationId === integration.id}
                          onClick={() => handleIntegrationSelect(integration)}
                          title={formatProvider(integration.provider)}
                          subtitle={selectedProject ? 'Current project' : integration.projectName}
                          leading={
                            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/60 px-2 py-1 text-muted-foreground">
                              <span
                                className={cn(
                                  'h-2 w-2 rounded-full',
                                  integration.isActive ? 'bg-emerald-500' : 'bg-zinc-400'
                                )}
                              />
                              <Plug className="h-3.5 w-3.5" />
                            </div>
                          }
                        />
                      ))}
                    </div>
                  ))
                )}
              </div>

              {selectedProjectId && (
                <div className="border-t border-border p-2">
                  <button
                    type="button"
                    onClick={() => {
                      closeDropdowns()
                      router.push(`/dashboard/projects/${selectedProjectId}/integrations`)
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors hover:bg-muted"
                  >
                    <Plug className="h-4 w-4" />
                    Manage integrations
                  </button>
                </div>
              )}
            </DropdownContainer>
          )}
        </div>

        <div className="relative z-50">
          <FilterButton
            icon={<Package className="h-4 w-4" />}
            title="Plan"
            value={planLabel}
            isActive={Boolean(selectedPlanId)}
            isOpen={openFilter === 'plan'}
            onToggle={() => toggleDropdown('plan')}
            onClear={selectedPlanId ? () => handlePlanSelect(null) : undefined}
          />

          {openFilter === 'plan' && (
            <DropdownContainer widthClassName="w-[min(92vw,420px)]">
              <div className="border-b border-border px-4 py-3">
                <p className="text-sm font-semibold">Plans</p>
                <p className="text-xs text-muted-foreground">
                  {selectedIntegration
                    ? `Showing plans inside ${formatProvider(selectedIntegration.provider)}.`
                    : selectedProject
                      ? `Showing plans inside ${selectedProject.name}.`
                      : 'Showing plans across all projects and integrations.'}
                </p>
              </div>

              <div className="max-h-[28rem] overflow-y-auto p-2">
                <MenuItem
                  active={!selectedPlanId && (selectedIntegrationId ? scope === 'integration' : selectedProjectId ? scope === 'project' : scope === 'portfolio')}
                  onClick={() => handlePlanSelect(null)}
                  title={selectedIntegration ? 'All plans in integration' : selectedProject ? 'All plans in project' : 'All plans'}
                  subtitle={
                    selectedIntegration
                      ? formatProvider(selectedIntegration.provider)
                      : selectedProject
                        ? selectedProject.name
                        : 'Workspace-wide plan view'
                  }
                  leading={
                    <div className="rounded-lg border border-border bg-muted/60 p-1.5 text-muted-foreground">
                      <Package className="h-4 w-4" />
                    </div>
                  }
                />

                {plansLoading ? (
                  <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                    Loading plans…
                  </p>
                ) : groupedPlans.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                    No plans found.
                  </p>
                ) : (
                  groupedPlans.map((group) => (
                    <div key={group.label}>
                      <MenuSectionTitle>{group.label}</MenuSectionTitle>
                      {group.items.map((plan) => (
                        <MenuItem
                          key={plan.id}
                          active={selectedPlanId === plan.id}
                          onClick={() => handlePlanSelect(plan)}
                          title={plan.name}
                          subtitle={[
                            plan.productName && plan.productName !== plan.name ? plan.productName : null,
                            `${formatPlanMrr(plan.mrr, reportingCurrency)} MRR`,
                            `${plan.subscriptionCount} sub${plan.subscriptionCount === 1 ? '' : 's'}`,
                            plan.isActive === false ? 'Archived' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          leading={
                            <div className="rounded-lg border border-border bg-muted/60 p-1.5 text-muted-foreground">
                              <Package className="h-4 w-4" />
                            </div>
                          }
                        />
                      ))}
                    </div>
                  ))
                )}
              </div>
            </DropdownContainer>
          )}
        </div>
      </div>

    </div>
  )
}

interface TimePeriodSelectorProps {
  className?: string
}

export function TimePeriodSelector({ className }: TimePeriodSelectorProps) {
  const { dateRange, setPeriod, applyCustomDateRange } = useMetricsContext()

  return (
    <DateRangePicker
      className={className}
      value={dateRange}
      onPresetSelect={setPeriod}
      onCustomApply={applyCustomDateRange}
    />
  )
}
