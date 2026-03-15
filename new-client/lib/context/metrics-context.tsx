'use client'

import { createContext, useContext, useState, useCallback, ReactNode } from 'react'
import { useProjects } from '@/lib/hooks/use-projects'
import type { Project, Integration } from '@/lib/api'
import {
  createCustomDateRange,
  createPresetDateRange,
  formatDateRangeButtonLabel,
  formatDateRangeLabel,
  type MetricsDateQuery,
  type MetricsDateRange,
  type PresetPeriod,
  type TimePeriod,
} from '@/lib/date-range'

// Scope types for the metrics context
export type MetricsScope = 'portfolio' | 'project' | 'integration' | 'plan'

interface MetricsContextState {
  // Current scope
  scope: MetricsScope
  setScope: (scope: MetricsScope) => void
  
  // Selected entities
  selectedProjectId: string | null
  setSelectedProjectId: (id: string | null) => void
  
  selectedIntegrationId: string | null
  setSelectedIntegrationId: (id: string | null) => void
  
  selectedPlanId: string | null
  setSelectedPlanId: (id: string | null) => void
  selectedPlanName: string | null
  setSelectedPlanName: (name: string | null) => void
  
  // Time period
  period: TimePeriod
  dateRange: MetricsDateRange
  setPeriod: (period: PresetPeriod) => void
  applyCustomDateRange: (startDate: string, endDate: string) => void
  getDateQuery: () => MetricsDateQuery
  getDateRangeLabel: (options?: { lowercase?: boolean }) => string
  getDateRangeButtonLabel: () => string
  
  // Computed values
  selectedProject: Project | null
  selectedIntegration: Integration | null
  
  // Available options
  projects: Project[]
  isLoading: boolean
  
  // Helper to get display label for current context
  getContextLabel: () => string
  
  // Helper to select a context by type and id
  selectContext: (scope: MetricsScope, ids?: { projectId?: string; integrationId?: string; planId?: string }) => void
}

const MetricsContext = createContext<MetricsContextState | null>(null)

interface MetricsProviderProps {
  children: ReactNode
}

export function MetricsProvider({ children }: MetricsProviderProps) {
  const { projects, isLoading } = useProjects()
  
  // Core state
  const [scope, setScope] = useState<MetricsScope>('portfolio')
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const [selectedIntegrationId, setSelectedIntegrationId] = useState<string | null>(null)
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null)
  const [selectedPlanName, setSelectedPlanName] = useState<string | null>(null)
  const [dateRange, setDateRange] = useState<MetricsDateRange>(() =>
    createPresetDateRange('1y')
  )
  const period = dateRange.period

  const setPeriod = useCallback((nextPeriod: PresetPeriod) => {
    setDateRange(createPresetDateRange(nextPeriod))
  }, [])

  const applyCustomDateRange = useCallback((startDate: string, endDate: string) => {
    setDateRange(createCustomDateRange(startDate, endDate))
  }, [])

  const getDateQuery = useCallback(() => {
    if (dateRange.period === 'custom' && dateRange.startDate && dateRange.endDate) {
      return {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      }
    }

    return {
      period: dateRange.period === 'custom' ? '1y' : dateRange.period,
    }
  }, [dateRange])

  const getDateRangeLabel = useCallback(
    (options?: { lowercase?: boolean }) => formatDateRangeLabel(dateRange, options),
    [dateRange]
  )

  const getDateRangeButtonLabel = useCallback(
    () => formatDateRangeButtonLabel(dateRange),
    [dateRange]
  )
  
  // Computed: selected project
  const selectedProject = selectedProjectId 
    ? projects.find(p => p.id === selectedProjectId) || null 
    : null
  
  // Computed: selected integration
  const selectedIntegration = selectedProject && selectedIntegrationId
    ? selectedProject.integrations?.find(i => i.id === selectedIntegrationId) || null
    : null
  
  // Get human-readable context label
  const getContextLabel = useCallback(() => {
    switch (scope) {
      case 'portfolio':
        return 'Portfolio'
      case 'project':
        return selectedProject?.name || 'Select Project'
      case 'integration':
        if (selectedIntegration) {
          return `${selectedProject?.name} / ${selectedIntegration.provider.charAt(0).toUpperCase() + selectedIntegration.provider.slice(1)}`
        }
        return 'Select Integration'
      case 'plan':
        if (selectedPlanName && selectedIntegration) {
          return `${selectedProject?.name} / ${selectedIntegration.provider.charAt(0).toUpperCase() + selectedIntegration.provider.slice(1)} / ${selectedPlanName}`
        }
        return selectedPlanName || 'Select Plan'
      default:
        return 'Portfolio'
    }
  }, [scope, selectedProject, selectedIntegration, selectedPlanName])
  
  // Helper to select context
  const selectContext = useCallback((
    newScope: MetricsScope, 
    ids?: { projectId?: string; integrationId?: string; planId?: string }
  ) => {
    setScope(newScope)

    setSelectedProjectId(ids?.projectId || null)
    setSelectedIntegrationId(ids?.integrationId || null)
    setSelectedPlanId(ids?.planId || null)
    if (!ids?.planId) {
      setSelectedPlanName(null)
    }
  }, [])
  
  const value: MetricsContextState = {
    scope,
    setScope,
    selectedProjectId,
    setSelectedProjectId,
    selectedIntegrationId,
    setSelectedIntegrationId,
    selectedPlanId,
    setSelectedPlanId,
    selectedPlanName,
    setSelectedPlanName,
    period,
    dateRange,
    setPeriod,
    applyCustomDateRange,
    getDateQuery,
    getDateRangeLabel,
    getDateRangeButtonLabel,
    selectedProject,
    selectedIntegration,
    projects,
    isLoading,
    getContextLabel,
    selectContext,
  }
  
  return (
    <MetricsContext.Provider value={value}>
      {children}
    </MetricsContext.Provider>
  )
}

export function useMetricsContext() {
  const context = useContext(MetricsContext)
  if (!context) {
    throw new Error('useMetricsContext must be used within a MetricsProvider')
  }
  return context
}

// Hook that returns the appropriate metrics based on current context
export function useContextualMetrics() {
  const { scope, selectedProjectId, selectedIntegrationId, dateRange } = useMetricsContext()
  
  // This will be used by pages to fetch the right metrics
  return {
    scope,
    projectId: selectedProjectId,
    integrationId: selectedIntegrationId,
    dateRange,
  }
}
