'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  getProjectIntegrationOverview,
  type ProjectIntegrationOverviewResponse,
} from '@/lib/api'

interface UseProjectIntegrationOverviewReturn {
  overview: ProjectIntegrationOverviewResponse | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

export function useProjectIntegrationOverview(projectId: string): UseProjectIntegrationOverviewReturn {
  const [overview, setOverview] = useState<ProjectIntegrationOverviewResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchOverview = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading((current) => (overview ? current : true))
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setOverview(null)
        return
      }

      const data = await getProjectIntegrationOverview(session.access_token, projectId)
      setOverview(data)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch integration overview'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [overview, projectId])

  useEffect(() => {
    fetchOverview()
  }, [fetchOverview])

  useEffect(() => {
    if (!overview?.integrations.some((integration) => integration.sync.status === 'running')) {
      return
    }

    const intervalId = window.setInterval(() => {
      fetchOverview()
    }, 4000)

    return () => window.clearInterval(intervalId)
  }, [fetchOverview, overview])

  return {
    overview,
    isLoading,
    error,
    refresh: fetchOverview,
  }
}
