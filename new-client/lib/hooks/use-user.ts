'use client'

import { useUserContext } from '@/lib/context/user-context'

export function useUser() {
  return useUserContext()
}
