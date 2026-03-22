'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useReportingCurrency } from '@/lib/hooks/use-reporting-currency'
import type { MetricsDateInput, PresetPeriod } from '@/lib/date-range'
import {
  getPortfolioMetrics,
  getProjectMetrics,
  getIntegrationMetrics,
  getPlanMetrics,
  getAvailablePlans,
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
  setPeriod: (period: PresetPeriod) => void
  period: PresetPeriod
}

export function usePortfolioMetrics(period: PresetPeriod = '1y'): UseMetricsReturn {
  const reportingCurrency = useReportingCurrency()
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchMetrics = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      const metricsData = await getPortfolioMetrics(session.access_token, period)
      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch metrics'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [period])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics, reportingCurrency])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
    setPeriod: () => { },
    period,
  }
}

export function useProjectMetrics(projectId: string, period: PresetPeriod = '1y'): UseMetricsReturn {
  const reportingCurrency = useReportingCurrency()
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchMetrics = useCallback(async () => {
    if (!projectId) {
      setData(null)
      setIsLoading(false)
      return
    }
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      const metricsData = await getProjectMetrics(session.access_token, projectId, period)
      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch metrics'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [projectId, period])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics, reportingCurrency])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
    setPeriod: () => { },
    period,
  }
}

export function useIntegrationMetrics(integrationId: string, period: PresetPeriod = '1y'): UseMetricsReturn {
  const reportingCurrency = useReportingCurrency()
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchMetrics = useCallback(async () => {
    if (!integrationId) {
      setData(null)
      setIsLoading(false)
      return
    }
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      const metricsData = await getIntegrationMetrics(session.access_token, integrationId, period)
      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch metrics'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [integrationId, period])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics, reportingCurrency])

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
  setPeriod: (period: PresetPeriod) => void
  period: PresetPeriod
}

export function usePlanMetrics(priceId: string, period: PresetPeriod = '1y'): UsePlanMetricsReturn {
  const reportingCurrency = useReportingCurrency()
  const [data, setData] = useState<PlanMetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchMetrics = useCallback(async () => {
    if (!priceId) {
      setData(null)
      setIsLoading(false)
      return
    }
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      const metricsData = await getPlanMetrics(session.access_token, priceId, period)
      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch plan metrics'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [priceId, period])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics, reportingCurrency])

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
  const fetchingRef = useRef(false)

  const fetchPlans = useCallback(async () => {
    if (!integrationId) {
      setPlans([])
      setIsLoading(false)
      return
    }
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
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
      fetchingRef.current = false
    }
  }, [integrationId])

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

interface UseAvailablePlansReturn {
  plans: Plan[]
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

export function useAvailablePlans(): UseAvailablePlansReturn {
  const [plans, setPlans] = useState<Plan[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchPlans = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setPlans([])
        return
      }

      const result = await getAvailablePlans(session.access_token)
      setPlans(result.plans)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch plans'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [])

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
  dateRange?: MetricsDateInput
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
  dateRange = '1y',
}: UseContextMetricsParams): UseContextMetricsReturn {
  const reportingCurrency = useReportingCurrency()
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchMetrics = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        setIsLoading(false)
        fetchingRef.current = false
        return
      }

      let metricsData: MetricsData | null = null

      switch (scope) {
        case 'plan':
          if (planId) {
            const planData = await getPlanMetrics(session.access_token, planId, dateRange)
            metricsData = {
              summary: planData.summary,
              movement: planData.movement,
              history: planData.history,
            }
          }
          break
        case 'integration':
          if (integrationId) {
            metricsData = await getIntegrationMetrics(session.access_token, integrationId, dateRange)
          }
          break
        case 'project':
          if (projectId) {
            metricsData = await getProjectMetrics(session.access_token, projectId, dateRange)
          }
          break
        case 'portfolio':
        default:
          metricsData = await getPortfolioMetrics(session.access_token, dateRange)
          break
      }

      setData(metricsData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch metrics'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [scope, projectId, integrationId, planId, dateRange])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics, reportingCurrency])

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
  dateRange?: MetricsDateInput
}

interface CashflowBreakdownData {
  monthly: Array<{
    month: string
    yearlyGross: number
    monthlyGross: number
    onetimeGross: number
    grossRevenue?: number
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
  dateRange = '1y',
}: UseCashflowBreakdownParams): UseCashflowBreakdownReturn {
  const reportingCurrency = useReportingCurrency()
  const [data, setData] = useState<CashflowBreakdownData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchData = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      const {
        getPortfolioCashflowBreakdown,
        getProjectCashflowBreakdown,
        getIntegrationCashflowBreakdown,
        getPlanCashflowBreakdown
      } = await import('@/lib/api')

      let breakdownData: CashflowBreakdownData | null = null

      switch (scope) {
        case 'integration':
          if (integrationId) {
            breakdownData = await getIntegrationCashflowBreakdown(session.access_token, integrationId, dateRange)
          }
          break
        case 'plan':
          if (planId) {
            breakdownData = await getPlanCashflowBreakdown(session.access_token, planId, dateRange)
          }
          break
        case 'project':
          if (projectId) {
            breakdownData = await getProjectCashflowBreakdown(session.access_token, projectId, dateRange)
          }
          break
        case 'portfolio':
        default:
          breakdownData = await getPortfolioCashflowBreakdown(session.access_token, dateRange)
          break
      }

      setData(breakdownData)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch cashflow breakdown'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [scope, projectId, integrationId, planId, dateRange])

  useEffect(() => {
    fetchData()
  }, [fetchData, reportingCurrency])

  return {
    data,
    isLoading,
    error,
    refresh: fetchData,
  }
}
