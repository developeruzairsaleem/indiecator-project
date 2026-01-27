'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { getIntegrationStatus, type BackfillStatus } from '@/lib/api'

interface UseBackfillStatusReturn {
  status: BackfillStatus | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
  startPolling: () => void
  stopPolling: () => void
  isPolling: boolean
}

const POLL_INTERVAL = 3000 // 3 seconds for responsive UI

export function useBackfillStatus(integrationId: string | null): UseBackfillStatusReturn {
  const [status, setStatus] = useState<BackfillStatus | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [isPolling, setIsPolling] = useState(false)
  
  const intervalRef = useRef<NodeJS.Timeout | null>(null)
  const hasAutoStartedPolling = useRef(false)
  const supabase = createClient()

  const fetchStatus = useCallback(async () => {
    if (!integrationId) {
      setStatus(null)
      return
    }

    try {
      setIsLoading(true)
      setError(null)

      const { data: { session } } = await supabase.auth.getSession()
      
      if (!session?.access_token) {
        setStatus(null)
        return
      }

      const data = await getIntegrationStatus(session.access_token, integrationId)
      setStatus(data)

      // Auto-start polling if status is pending or running (on initial fetch)
      if (!hasAutoStartedPolling.current && (data.status === 'pending' || data.status === 'running')) {
        hasAutoStartedPolling.current = true
        setIsPolling(true)
      }

      // Auto-stop polling if completed or failed
      if (data.status === 'completed' || data.status === 'failed') {
        setIsPolling(false)
      }
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch status'))
    } finally {
      setIsLoading(false)
    }
  }, [supabase.auth, integrationId])

  const startPolling = useCallback(() => {
    setIsPolling(true)
  }, [])

  const stopPolling = useCallback(() => {
    setIsPolling(false)
  }, [])

  // Handle polling
  useEffect(() => {
    if (isPolling && integrationId) {
      // Fetch immediately
      fetchStatus()

      // Set up interval
      intervalRef.current = setInterval(fetchStatus, POLL_INTERVAL)

      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current)
          intervalRef.current = null
        }
      }
    }
  }, [isPolling, fetchStatus, integrationId])

  // Initial fetch
  useEffect(() => {
    if (integrationId) {
      hasAutoStartedPolling.current = false // Reset on integrationId change
      fetchStatus()
    }
  }, [integrationId, fetchStatus])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
      }
    }
  }, [])

  return {
    status,
    isLoading,
    error,
    refresh: fetchStatus,
    startPolling,
    stopPolling,
    isPolling,
  }
}
