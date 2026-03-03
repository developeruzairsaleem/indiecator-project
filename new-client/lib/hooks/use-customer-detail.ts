'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { getCustomerDetail, type CustomerDetail } from '@/lib/api'

interface UseCustomerDetailReturn {
  data: CustomerDetail | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

export function useCustomerDetail(customerId: string): UseCustomerDetailReturn {
  const [data, setData] = useState<CustomerDetail | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchDetail = useCallback(async () => {
    if (fetchingRef.current || !customerId) return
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

      const detail = await getCustomerDetail(session.access_token, customerId)
      setData(detail)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch customer detail'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [customerId])

  useEffect(() => {
    fetchDetail()
  }, [fetchDetail])

  return {
    data,
    isLoading,
    error,
    refresh: fetchDetail,
  }
}
