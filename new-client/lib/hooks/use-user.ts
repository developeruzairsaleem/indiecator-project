'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { syncUser, type User } from '@/lib/api'
import type { User as SupabaseUser } from '@supabase/supabase-js'

interface UseUserReturn {
  user: User | null
  supabaseUser: SupabaseUser | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
  isTrialExpired: boolean
  isSubscriptionActive: boolean
  trialDaysRemaining: number | null
}

export function useUser(): UseUserReturn {
  const [user, setUser] = useState<User | null>(null)
  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchUser = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { user: sbUser }, error: sbError } = await supabase.auth.getUser()

      if (sbError || !sbUser) {
        setUser(null)
        setSupabaseUser(null)
        return
      }

      setSupabaseUser(sbUser)

      const { data: { session } } = await supabase.auth.getSession()

      if (session) {
        const syncedUser = await syncUser(session.access_token, {
          supabaseId: sbUser.id,
          email: sbUser.email!,
          name: sbUser.user_metadata?.full_name || sbUser.user_metadata?.name,
          avatarUrl: sbUser.user_metadata?.avatar_url,
        })

        setUser(syncedUser)
      }
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch user'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [])

  useEffect(() => {
    fetchUser()

    const supabase = createClient()
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event) => {
        if (event === 'SIGNED_OUT') {
          setUser(null)
          setSupabaseUser(null)
        } else if (event === 'SIGNED_IN') {
          fetchUser()
        }
        // Don't refetch on TOKEN_REFRESHED — it causes cascading syncs
      }
    )

    return () => {
      subscription.unsubscribe()
    }
  }, [fetchUser])

  // Calculate trial status
  const isTrialExpired = (() => {
    if (!user) return false
    if (user.subscriptionStatus === 'active') return false
    if (!user.trialEndsAt) return true
    return new Date(user.trialEndsAt) < new Date()
  })()

  const isSubscriptionActive = user?.subscriptionStatus === 'active' ||
    (user?.subscriptionStatus === 'trialing' && !isTrialExpired)

  const trialDaysRemaining = (() => {
    if (!user?.trialEndsAt) return null
    if (user.subscriptionStatus !== 'trialing') return null
    const diff = new Date(user.trialEndsAt).getTime() - Date.now()
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)))
  })()

  return {
    user,
    supabaseUser,
    isLoading,
    error,
    refresh: fetchUser,
    isTrialExpired,
    isSubscriptionActive,
    trialDaysRemaining,
  }
}
