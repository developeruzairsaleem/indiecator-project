'use client'

import { useEffect, useState, useCallback } from 'react'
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

  const supabase = createClient()

  const fetchUser = useCallback(async () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/fd8cb10e-1dfa-4c2e-9cd4-fc085b619f72',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'use-user.ts:fetchUser:start',message:'fetchUser called',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'S'})}).catch(()=>{});
    // #endregion
    try {
      setIsLoading(true)
      setError(null)

      const { data: { user: sbUser }, error: sbError } = await supabase.auth.getUser()
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/fd8cb10e-1dfa-4c2e-9cd4-fc085b619f72',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'use-user.ts:fetchUser:getUser',message:'getUser result',data:{hasUser:!!sbUser,userId:sbUser?.id,error:sbError?.message},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'S'})}).catch(()=>{});
      // #endregion

      if (sbError || !sbUser) {
        setUser(null)
        setSupabaseUser(null)
        return
      }

      setSupabaseUser(sbUser)

      // Get session for access token
      const { data: { session } } = await supabase.auth.getSession()

      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/fd8cb10e-1dfa-4c2e-9cd4-fc085b619f72',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'use-user.ts:fetchUser:getSession',message:'getSession result',data:{hasSession:!!session,userId:session?.user?.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'S'})}).catch(()=>{});
      // #endregion

      if (session) {
        // Sync user with our backend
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
    }
  }, [supabase])

  useEffect(() => {
    fetchUser()

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (event === 'SIGNED_OUT') {
          setUser(null)
          setSupabaseUser(null)
        } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
          fetchUser()
        }
      }
    )

    return () => {
      subscription.unsubscribe()
    }
  }, [fetchUser, supabase])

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
