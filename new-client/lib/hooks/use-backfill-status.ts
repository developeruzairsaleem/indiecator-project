'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  getIntegrationStatus,
  getProjectIntegrationStatuses,
  type BackfillStatus,
} from '@/lib/api'

interface UseBackfillStatusReturn {
  status: BackfillStatus | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
  startPolling: () => void
  stopPolling: () => void
  isPolling: boolean
}

interface UseProjectIntegrationStatusesReturn {
  statuses: BackfillStatus[]
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
  isPolling: boolean
}

const POLL_INTERVAL = 3000

function isTerminalStatus(status: BackfillStatus | null) {
  return status?.status === 'completed' || status?.status === 'failed'
}

function hasRunningJob(status: BackfillStatus | null) {
  return status?.status === 'running' || status?.status === 'pending'
}

export function useBackfillStatus(integrationId: string | null): UseBackfillStatusReturn {
  const [status, setStatus] = useState<BackfillStatus | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [isPolling, setIsPolling] = useState(false)

  const intervalRef = useRef<NodeJS.Timeout | null>(null)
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
      setIsPolling(hasRunningJob(data))
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch status'))
    } finally {
      setIsLoading(false)
    }
  }, [integrationId, supabase.auth])

  const startPolling = useCallback(() => {
    setIsPolling(true)
  }, [])

  const stopPolling = useCallback(() => {
    setIsPolling(false)
  }, [])

  useEffect(() => {
    if (!integrationId) return
    fetchStatus()
  }, [integrationId, fetchStatus])

  useEffect(() => {
    if (!isPolling || !integrationId) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
      return
    }

    intervalRef.current = setInterval(fetchStatus, POLL_INTERVAL)
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [fetchStatus, integrationId, isPolling])

  useEffect(() => {
    if (isTerminalStatus(status)) {
      setIsPolling(false)
    }
  }, [status])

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

export function useProjectIntegrationStatuses(projectId: string | null): UseProjectIntegrationStatusesReturn {
  const [statuses, setStatuses] = useState<BackfillStatus[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [isPolling, setIsPolling] = useState(false)
  const intervalRef = useRef<NodeJS.Timeout | null>(null)
  const supabase = createClient()

  const fetchStatuses = useCallback(async () => {
    if (!projectId) {
      setStatuses([])
      return
    }

    try {
      setIsLoading(true)
      setError(null)

      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) {
        setStatuses([])
        return
      }

      const data = await getProjectIntegrationStatuses(session.access_token, projectId)
      setStatuses(data)
      setIsPolling(data.some(hasRunningJob))
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch integration statuses'))
    } finally {
      setIsLoading(false)
    }
  }, [projectId, supabase.auth])

  useEffect(() => {
    if (!projectId) return
    fetchStatuses()
  }, [projectId, fetchStatuses])

  useEffect(() => {
    if (!isPolling || !projectId) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
      return
    }

    intervalRef.current = setInterval(fetchStatuses, POLL_INTERVAL)
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [fetchStatuses, isPolling, projectId])

  return {
    statuses,
    isLoading,
    error,
    refresh: fetchStatuses,
    isPolling,
  }
}
