'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { MetricsDateInput } from '@/lib/date-range'
import {
  getIntegrationArpu,
  getPlanArpu,
  getPortfolioArpu,
  getProjectArpu,
  type ArpuAnalyticsResponse,
} from '@/lib/api'

export type MetricsScope = 'portfolio' | 'project' | 'integration' | 'plan'

interface UseArpuParams {
  scope: MetricsScope
  projectId: string | null
  integrationId: string | null
  planId: string | null
  dateRange: MetricsDateInput
}

interface UseArpuReturn {
  data: ArpuAnalyticsResponse | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

export function useArpuAnalytics({
  scope,
  projectId,
  integrationId,
  planId,
  dateRange,
}: UseArpuParams): UseArpuReturn {
  const [data, setData] = useState<ArpuAnalyticsResponse | null>(null)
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
      const {
        data: { session },
      } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setData(null)
        return
      }

      let result: ArpuAnalyticsResponse | null = null

      switch (scope) {
        case 'plan':
          if (planId) {
            result = await getPlanArpu(session.access_token, planId, dateRange)
          }
          break
        case 'integration':
          if (integrationId) {
            result = await getIntegrationArpu(session.access_token, integrationId, dateRange)
          }
          break
        case 'project':
          if (projectId) {
            result = await getProjectArpu(session.access_token, projectId, dateRange)
          }
          break
        case 'portfolio':
        default:
          result = await getPortfolioArpu(session.access_token, dateRange)
          break
      }

      setData(result)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch ARPU analytics'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [scope, projectId, integrationId, planId, dateRange])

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
