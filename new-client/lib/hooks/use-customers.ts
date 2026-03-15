'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  getPortfolioCustomers,
  getProjectCustomers,
  getIntegrationCustomers,
  getPlanCustomers,
  type Customer,
  type CustomerStateFilter,
} from '@/lib/api'
import type { MetricsScope } from '@/lib/context/metrics-context'

interface UseCustomersParams {
  scope: MetricsScope
  projectId?: string | null
  integrationId?: string | null
  planId?: string | null
  page: number
  limit?: number
  search?: string
  status?: 'active' | 'churned' | 'all'
  state?: CustomerStateFilter
  paying?: boolean
  trialing?: boolean
  atRisk?: boolean
  country?: string
  minMrr?: number
  maxMrr?: number
  minLtv?: number
  maxLtv?: number
  sort?: 'mrr_desc' | 'mrr_asc' | 'ltv_desc' | 'ltv_asc' | 'name_asc' | 'name_desc' | 'recent_desc'
  membership?: 'current' | 'ever'
}

interface UseCustomersReturn {
  customers: Customer[]
  total: number
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

export function useCustomers({
  scope,
  projectId,
  integrationId,
  planId,
  page,
  limit = 20,
  search,
  status = 'all',
  state = 'all',
  paying,
  trialing,
  atRisk,
  country,
  minMrr,
  maxMrr,
  minLtv,
  maxLtv,
  sort = 'mrr_desc',
  membership = 'current',
}: UseCustomersParams): UseCustomersReturn {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [total, setTotal] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchCustomers = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setCustomers([])
        setTotal(0)
        setIsLoading(false)
        fetchingRef.current = false
        return
      }

      const options = {
        page,
        limit,
        search,
        status,
        state,
        paying,
        trialing,
        atRisk,
        country,
        minMrr,
        maxMrr,
        minLtv,
        maxLtv,
        sort,
        membership,
      }
      let result: { customers: Customer[]; total: number }

      switch (scope) {
        case 'plan':
          if (integrationId && planId) {
            result = await getPlanCustomers(session.access_token, integrationId, planId, options)
          } else {
            result = { customers: [], total: 0 }
          }
          break
        case 'integration':
          if (integrationId) {
            result = await getIntegrationCustomers(session.access_token, integrationId, options)
          } else {
            result = { customers: [], total: 0 }
          }
          break
        case 'project':
          if (projectId) {
            result = await getProjectCustomers(session.access_token, projectId, options)
          } else {
            result = { customers: [], total: 0 }
          }
          break
        case 'portfolio':
        default:
          result = await getPortfolioCustomers(session.access_token, options)
          break
      }

      setCustomers(result.customers)
      setTotal(result.total)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch customers'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [
    scope,
    projectId,
    integrationId,
    planId,
    page,
    limit,
    search,
    status,
    state,
    paying,
    trialing,
    atRisk,
    country,
    minMrr,
    maxMrr,
    minLtv,
    maxLtv,
    sort,
    membership,
  ])

  useEffect(() => {
    fetchCustomers()
  }, [fetchCustomers])

  return {
    customers,
    total,
    isLoading,
    error,
    refresh: fetchCustomers,
  }
}
