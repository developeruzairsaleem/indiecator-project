'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  getPortfolioMetrics,
  getProjectMetrics,
  getIntegrationMetrics,
  getPlanMetrics,
  getIntegrationPlans,
  type MetricsSummary,
  type MrrMovementSummary,
  type DailySnapshot,
  type Plan,
  type PlanMetrics
} from '@/lib/api'

interface MetricsData {
  summary: MetricsSummary
  movement: MrrMovementSummary
  history: DailySnapshot[]
}

interface UseMetricsReturn {
  data: MetricsData | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
  setPeriod: (period: string) => void
  period: string
}

export function usePortfolioMetrics(period: string = '30d'): UseMetricsReturn {
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const currentPeriodRef = useRef(period)

  const supabase = createClient()

  // Update ref when period changes
  currentPeriodRef.current = period

  const fetchMetrics = useCallback(async () => {
    try {
      setIsLoading(true)
      setError(null)

      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      const metricsData = await getPortfolioMetrics(session.access_token, currentPeriodRef.current)
      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch metrics'))
    } finally {
      setIsLoading(false)
    }
  }, [supabase.auth])

  // Refetch when period changes
  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics, period])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
    setPeriod: () => { }, // No-op since period comes from context
    period,
  }
}

export function useProjectMetrics(projectId: string, period: string = '30d'): UseMetricsReturn {
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const currentPeriodRef = useRef(period)

  const supabase = createClient()

  currentPeriodRef.current = period

  const fetchMetrics = useCallback(async () => {
    if (!projectId) {
      setData(null)
      setIsLoading(false)
      return
    }

    try {
      setIsLoading(true)
      setError(null)

      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      const metricsData = await getProjectMetrics(session.access_token, projectId, currentPeriodRef.current)
      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch metrics'))
    } finally {
      setIsLoading(false)
    }
  }, [supabase.auth, projectId])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics, period])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
    setPeriod: () => { },
    period,
  }
}

export function useIntegrationMetrics(integrationId: string, period: string = '30d'): UseMetricsReturn {
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const currentPeriodRef = useRef(period)

  const supabase = createClient()

  currentPeriodRef.current = period

  const fetchMetrics = useCallback(async () => {
    if (!integrationId) {
      setData(null)
      setIsLoading(false)
      return
    }

    try {
      setIsLoading(true)
      setError(null)

      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      const metricsData = await getIntegrationMetrics(session.access_token, integrationId, currentPeriodRef.current)
      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch metrics'))
    } finally {
      setIsLoading(false)
    }
  }, [supabase.auth, integrationId])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics, period])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
    setPeriod: () => { },
    period,
  }
}

// ============================================================================
// Plan Metrics Hook
// ============================================================================

interface PlanMetricsData {
  plan: PlanMetrics['plan']
  summary: MetricsSummary
  movement: MrrMovementSummary
  history: DailySnapshot[]
}

interface UsePlanMetricsReturn {
  data: PlanMetricsData | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
  setPeriod: (period: string) => void
  period: string
}

export function usePlanMetrics(priceId: string, period: string = '30d'): UsePlanMetricsReturn {
  const [data, setData] = useState<PlanMetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const currentPeriodRef = useRef(period)

  const supabase = createClient()

  currentPeriodRef.current = period

  const fetchMetrics = useCallback(async () => {
    if (!priceId) {
      setData(null)
      setIsLoading(false)
      return
    }

    try {
      setIsLoading(true)
      setError(null)

      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      const metricsData = await getPlanMetrics(session.access_token, priceId, currentPeriodRef.current)
      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch plan metrics'))
    } finally {
      setIsLoading(false)
    }
  }, [supabase.auth, priceId])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics, period])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
    setPeriod: () => { },
    period,
  }
}

// ============================================================================
// Integration Plans Hook
// ============================================================================

interface UseIntegrationPlansReturn {
  plans: Plan[]
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

export function useIntegrationPlans(integrationId: string): UseIntegrationPlansReturn {
  const [plans, setPlans] = useState<Plan[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  const supabase = createClient()

  const fetchPlans = useCallback(async () => {
    if (!integrationId) {
      setPlans([])
      setIsLoading(false)
      return
    }

    try {
      setIsLoading(true)
      setError(null)

      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setPlans([])
        return
      }

      const result = await getIntegrationPlans(session.access_token, integrationId)
      setPlans(result.plans)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch plans'))
    } finally {
      setIsLoading(false)
    }
  }, [supabase.auth, integrationId])

  useEffect(() => {
    fetchPlans()
  }, [fetchPlans])

  return {
    plans,
    isLoading,
    error,
    refresh: fetchPlans,
  }
}

// ============================================================================
// Context-Aware Metrics Hook (Optimized - only fetches what's needed)
// ============================================================================

export type MetricsScope = 'portfolio' | 'project' | 'integration' | 'plan'

interface UseContextMetricsParams {
  scope: MetricsScope
  projectId: string | null
  integrationId: string | null
  planId: string | null
  period: string
}

interface UseContextMetricsReturn {
  data: MetricsData | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

/**
 * Optimized hook that fetches metrics based on scope.
 * Only makes ONE API call based on the current scope, instead of calling all 4 hooks.
 */
export function useContextMetrics({
  scope,
  projectId,
  integrationId,
  planId,
  period,
}: UseContextMetricsParams): UseContextMetricsReturn {
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  const supabase = createClient()

  const fetchMetrics = useCallback(async () => {
    try {
      setIsLoading(true)
      setError(null)

      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        setIsLoading(false)
        return
      }

      let metricsData: MetricsData | null = null

      // Fetch only the data needed based on scope
      switch (scope) {
        case 'plan':
          if (planId) {
            const planData = await getPlanMetrics(session.access_token, planId, period)
            metricsData = {
              summary: planData.summary,
              movement: planData.movement,
              history: planData.history,
            }
          }
          break
        case 'integration':
          if (integrationId) {
            metricsData = await getIntegrationMetrics(session.access_token, integrationId, period)
          }
          break
        case 'project':
          if (projectId) {
            metricsData = await getProjectMetrics(session.access_token, projectId, period)
          }
          break
        case 'portfolio':
        default:
          metricsData = await getPortfolioMetrics(session.access_token, period)
          break
      }

      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch metrics'))
    } finally {
      setIsLoading(false)
    }
  }, [supabase.auth, scope, projectId, integrationId, planId, period])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
  }
}

// ============================================================================
// Cashflow Breakdown Hook
// ============================================================================

interface UseCashflowBreakdownParams {
  scope: MetricsScope
  projectId: string | null
  integrationId: string | null
  planId?: string | null
}

interface CashflowBreakdownData {
  monthly: Array<{
    month: string
    yearlyGross: number
    monthlyGross: number
    onetimeGross: number
    fees: number
    refunds: number
    netCash: number
  }>
}

interface UseCashflowBreakdownReturn {
  data: CashflowBreakdownData | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

export function useCashflowBreakdown({
  scope,
  projectId,
  integrationId,
  planId,
}: UseCashflowBreakdownParams): UseCashflowBreakdownReturn {
  const [data, setData] = useState<CashflowBreakdownData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  const supabase = createClient()

  const fetchData = useCallback(async () => {
    console.log('[useCashflowBreakdown] fetchData called with:', { scope, projectId, integrationId })
    try {
      setIsLoading(true)
      setError(null)

      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        console.log('[useCashflowBreakdown] No session token, returning null')
        setData(null)
        return
      }

      // Dynamically import API functions to avoid circular deps
      const {
        getPortfolioCashflowBreakdown,
        getProjectCashflowBreakdown,
        getIntegrationCashflowBreakdown,
        getPlanCashflowBreakdown
      } = await import('@/lib/api')

      let breakdownData: CashflowBreakdownData | null = null

      switch (scope) {
        case 'integration':
          console.log('[useCashflowBreakdown] Using INTEGRATION endpoint with id:', integrationId)
          if (integrationId) {
            breakdownData = await getIntegrationCashflowBreakdown(session.access_token, integrationId)
          }
          break
        case 'plan':
          console.log('[useCashflowBreakdown] Using PLAN endpoint with id:', planId)
          if (planId) {
            breakdownData = await getPlanCashflowBreakdown(session.access_token, planId)
          }
          break
        case 'project':
          console.log('[useCashflowBreakdown] Using PROJECT endpoint with id:', projectId)
          if (projectId) {
            breakdownData = await getProjectCashflowBreakdown(session.access_token, projectId)
          }
          break
        case 'portfolio':
        default:
          console.log('[useCashflowBreakdown] Using PORTFOLIO endpoint')
          breakdownData = await getPortfolioCashflowBreakdown(session.access_token)
          break
      }

      setData(breakdownData)
    } catch (err) {
      console.error('[useCashflowBreakdown] Error fetching data:', err, { scope, projectId, integrationId })
      setError(err instanceof Error ? err : new Error('Failed to fetch cashflow breakdown'))
    } finally {
      setIsLoading(false)
    }
  }, [supabase.auth, scope, projectId, integrationId, planId])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  return {
    data,
    isLoading,
    error,
    refresh: fetchData,
  }
}
