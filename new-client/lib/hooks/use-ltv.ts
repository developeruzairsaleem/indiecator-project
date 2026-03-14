'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { MetricsDateInput } from '@/lib/date-range'
import {
  getIntegrationLtv,
  getPlanLtv,
  getPortfolioLtv,
  getProjectLtv,
  type LtvAnalyticsResponse,
} from '@/lib/api'

export type MetricsScope = 'portfolio' | 'project' | 'integration' | 'plan'
export type LtvBucket = 'day' | 'week' | 'month'

interface UseLtvParams {
  scope: MetricsScope
  projectId: string | null
  integrationId: string | null
  planId: string | null
  dateRange: MetricsDateInput
  bucket?: LtvBucket
  page?: number
  limit?: number
  membership?: 'current' | 'ever'
}

interface UseLtvReturn {
  data: LtvAnalyticsResponse | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

export function useLtvAnalytics({
  scope,
  projectId,
  integrationId,
  planId,
  dateRange,
  bucket = 'month',
  page = 1,
  limit = 20,
  membership = 'current',
}: UseLtvParams): UseLtvReturn {
  const [data, setData] = useState<LtvAnalyticsResponse | null>(null)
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

      const query = {
        ...(typeof dateRange === 'string'
          ? { period: dateRange }
          : dateRange.startDate && dateRange.endDate
            ? {
              startDate: dateRange.startDate,
              endDate: dateRange.endDate,
            }
            : {
              period: dateRange.period,
            }),
        bucket,
        page,
        limit,
        membership,
      } as const

      let result: LtvAnalyticsResponse | null = null

      switch (scope) {
        case 'plan':
          if (planId) {
            result = await getPlanLtv(session.access_token, planId, query)
          }
          break
        case 'integration':
          if (integrationId) {
            result = await getIntegrationLtv(session.access_token, integrationId, query)
          }
          break
        case 'project':
          if (projectId) {
            result = await getProjectLtv(session.access_token, projectId, query)
          }
          break
        case 'portfolio':
        default:
          result = await getPortfolioLtv(session.access_token, query)
          break
      }

      setData(result)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch LTV analytics'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [scope, projectId, integrationId, planId, dateRange, bucket, page, limit, membership])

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
