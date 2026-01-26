'use client'

import { useEffect, useState, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { 
  getPortfolioMetrics, 
  getProjectMetrics, 
  getIntegrationMetrics,
  type MetricsSummary,
  type MrrMovementSummary,
  type DailySnapshot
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

export function usePortfolioMetrics(initialPeriod = '30d'): UseMetricsReturn {
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const [period, setPeriod] = useState(initialPeriod)

  const supabase = createClient()

  const fetchMetrics = useCallback(async () => {
    try {
      setIsLoading(true)
      setError(null)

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
    }
  }, [supabase.auth, period])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
    setPeriod,
    period,
  }
}

export function useProjectMetrics(projectId: string, initialPeriod = '30d'): UseMetricsReturn {
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const [period, setPeriod] = useState(initialPeriod)

  const supabase = createClient()

  const fetchMetrics = useCallback(async () => {
    try {
      setIsLoading(true)
      setError(null)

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
    }
  }, [supabase.auth, projectId, period])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
    setPeriod,
    period,
  }
}

export function useIntegrationMetrics(integrationId: string, initialPeriod = '30d'): UseMetricsReturn {
  const [data, setData] = useState<MetricsData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const [period, setPeriod] = useState(initialPeriod)

  const supabase = createClient()

  const fetchMetrics = useCallback(async () => {
    try {
      setIsLoading(true)
      setError(null)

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
    }
  }, [supabase.auth, integrationId, period])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics])

  return {
    data,
    isLoading,
    error,
    refresh: fetchMetrics,
    setPeriod,
    period,
  }
}
