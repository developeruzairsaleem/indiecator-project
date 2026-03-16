'use client'

import { useUser } from '@/lib/hooks/use-user'

export function useReportingCurrency(): string {
  const { user } = useUser()
  return user?.reportingCurrency || 'USD'
}
