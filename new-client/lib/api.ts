const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

interface FetchOptions extends RequestInit {
  token?: string
}

// Decode JWT payload to extract supabaseId (sub claim)
function decodeJwtPayload(token: string): { sub?: string } | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const payload = JSON.parse(atob(parts[1]))
    return payload
  } catch {
    return null
  }
}

async function fetchAPI<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { token, ...fetchOptions } = options

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`

    // Extract supabaseId from JWT and add as header for backend auth
    const payload = decodeJwtPayload(token)
    if (payload?.sub) {
      headers['x-supabase-id'] = payload.sub
    }
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...fetchOptions,
    headers,
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Request failed' }))
    throw new Error(error.message || `HTTP ${response.status}`)
  }

  return response.json()
}

// ============================================================================
// Auth API
// ============================================================================

export interface User {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  supabaseId: string | null
  trialStartedAt: string | null
  trialEndsAt: string | null
  subscriptionStatus: string
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
  currentPeriodEnd: string | null
  createdAt: string
}

export async function getCurrentUser(token: string): Promise<User> {
  return fetchAPI<User>('/api/auth/me', { token })
}

export async function syncUser(token: string, userData: {
  supabaseId: string
  email: string
  name?: string
  avatarUrl?: string
}): Promise<User> {
  return fetchAPI<User>('/api/auth/sync', {
    method: 'POST',
    token,
    body: JSON.stringify(userData),
  })
}

// ============================================================================
// Projects API
// ============================================================================

export interface Project {
  id: string
  name: string
  homeCurrency: string
  timezone: string
  createdAt: string
  integrations: Integration[]
}

export interface Integration {
  id: string
  provider: string
  platformId: string | null
  isActive: boolean
  lastSyncAt: string | null
  lastSyncStatus: string | null
  createdAt: string
}

export async function getProjects(token: string): Promise<Project[]> {
  return fetchAPI<Project[]>('/api/projects', { token })
}

export async function getProject(token: string, projectId: string): Promise<Project> {
  return fetchAPI<Project>(`/api/projects/${projectId}`, { token })
}

export async function createProject(token: string, data: { name: string }): Promise<Project> {
  return fetchAPI<Project>('/api/projects', {
    method: 'POST',
    token,
    body: JSON.stringify(data),
  })
}

export async function updateProject(token: string, projectId: string, data: Partial<Project>): Promise<Project> {
  return fetchAPI<Project>(`/api/projects/${projectId}`, {
    method: 'PUT',
    token,
    body: JSON.stringify(data),
  })
}

export async function deleteProject(token: string, projectId: string): Promise<void> {
  return fetchAPI<void>(`/api/projects/${projectId}`, {
    method: 'DELETE',
    token,
  })
}

// ============================================================================
// Integrations API
// ============================================================================

export async function getStripeConnectUrl(token: string, projectId: string): Promise<{ url: string }> {
  return fetchAPI<{ url: string }>('/api/integrations/stripe/connect', {
    method: 'POST',
    token,
    body: JSON.stringify({ projectId }),
  })
}

export interface BackfillStatus {
  status: 'pending' | 'running' | 'completed' | 'failed'
  progress?: {
    step: string
    current: number
    total: number
    percentage: number
  }
  stats?: {
    products: number
    prices: number
    customers: number
    subscriptions: number
    invoices: number
    charges: number
  }
  error?: string
}

export async function getIntegrationStatus(token: string, integrationId: string): Promise<BackfillStatus> {
  return fetchAPI<BackfillStatus>(`/api/integrations/${integrationId}/status`, { token })
}

export async function disconnectIntegration(token: string, integrationId: string): Promise<void> {
  return fetchAPI<void>(`/api/integrations/${integrationId}`, {
    method: 'DELETE',
    token,
  })
}

// ============================================================================
// Metrics API
// ============================================================================

export interface MetricsSummary {
  mrr: number
  arr: number
  activeCustomers: number
  activeSubscriptions: number
  churnRate: number
  mrrChurnRate: number
  arpu: number
  netRevenue: number
  grossRevenue: number
  fees: number
  refunds: number
}

export interface MrrMovementSummary {
  newMrr: number
  expansionMrr: number
  contractionMrr: number
  churnedMrr: number
  reactivationMrr: number
  netMrr: number
  expansionToMrr?: number
  expansionFromMrr?: number
  expansionToSubscriptions?: number
  expansionFromSubscriptions?: number
  contractionToMrr?: number
  contractionFromMrr?: number
  contractionToSubscriptions?: number
  contractionFromSubscriptions?: number
  reactivationSubscriptions?: number
}

export interface DailySnapshot {
  date: string
  mrr: number
  arr: number
  activeCustomers: number
  activeSubscriptions: number
  grossRevenue: number
  netRevenue: number
  fees: number
  refunds: number
  newMrr: number
  expansionMrr: number
  contractionMrr: number
  churnedMrr: number
  reactivationMrr: number
  newSubscriptions?: number
  newCustomers?: number
  churnedSubscriptions?: number
  expansionSubscriptions?: number
  expansionToMrr?: number
  expansionFromMrr?: number
  expansionToSubscriptions?: number
  expansionFromSubscriptions?: number
  contractionSubscriptions?: number
  contractionToMrr?: number
  contractionFromMrr?: number
  contractionToSubscriptions?: number
  contractionFromSubscriptions?: number
  reactivationSubscriptions?: number
  mrrChurnRate?: number
}

export async function getPortfolioMetrics(token: string, period?: string): Promise<{
  summary: MetricsSummary
  movement: MrrMovementSummary
  history: DailySnapshot[]
}> {
  const params = period ? `?period=${period}` : ''
  return fetchAPI(`/api/metrics/portfolio${params}`, { token })
}

export async function getProjectMetrics(token: string, projectId: string, period?: string): Promise<{
  summary: MetricsSummary
  movement: MrrMovementSummary
  history: DailySnapshot[]
}> {
  const params = period ? `?period=${period}` : ''
  return fetchAPI(`/api/metrics/project/${projectId}${params}`, { token })
}

export async function getIntegrationMetrics(token: string, integrationId: string, period?: string): Promise<{
  summary: MetricsSummary
  movement: MrrMovementSummary
  history: DailySnapshot[]
}> {
  const params = period ? `?period=${period}` : ''
  return fetchAPI(`/api/metrics/integration/${integrationId}${params}`, { token })
}

// ============================================================================
// Customers API
// ============================================================================

export interface Customer {
  id: string
  platformId: string
  email: string | null
  name: string | null
  country: string | null
  firstChargeAt: string | null
  lastChargeAt: string | null
  churnedAt: string | null
  mrr: number
  ltv: number
  subscriptionCount: number
}

export async function getPortfolioCustomers(token: string, options?: {
  page?: number
  limit?: number
  search?: string
  status?: 'active' | 'churned' | 'all'
}): Promise<{ customers: Customer[]; total: number; page: number; limit: number }> {
  const params = new URLSearchParams()
  if (options?.page) params.set('page', options.page.toString())
  if (options?.limit) params.set('limit', options.limit.toString())
  if (options?.search) params.set('search', options.search)
  if (options?.status) params.set('status', options.status)
  return fetchAPI(`/api/metrics/portfolio/customers?${params}`, { token })
}

// ============================================================================
// Subscriptions API
// ============================================================================

export interface SubscriptionData {
  id: string
  platformId: string
  status: string
  mrr: number
  amount: number
  currency: string
  interval: string
  customerEmail: string | null
  customerName: string | null
  planName: string | null
  startedAt: string | null
  canceledAt: string | null
}

export async function getPortfolioSubscriptions(token: string, options?: {
  page?: number
  limit?: number
  status?: string
}): Promise<{ subscriptions: SubscriptionData[]; total: number; page: number; limit: number }> {
  const params = new URLSearchParams()
  if (options?.page) params.set('page', options.page.toString())
  if (options?.limit) params.set('limit', options.limit.toString())
  if (options?.status) params.set('status', options.status)
  return fetchAPI(`/api/metrics/portfolio/subscriptions?${params}`, { token })
}

// ============================================================================
// Billing API
// ============================================================================

export async function createCheckoutSession(token: string, priceId: string): Promise<{ url: string }> {
  return fetchAPI<{ url: string }>('/api/billing/checkout', {
    method: 'POST',
    token,
    body: JSON.stringify({ priceId }),
  })
}

export async function createBillingPortalSession(token: string): Promise<{ url: string }> {
  return fetchAPI<{ url: string }>('/api/billing/portal', {
    method: 'POST',
    token,
  })
}

// ============================================================================
// Plans API
// ============================================================================

export interface Plan {
  id: string
  name: string
  productName: string | null
  amount: number
  currency: string
  interval: string
  mrr: number
  subscriptionCount: number
}

export async function getIntegrationPlans(token: string, integrationId: string): Promise<{ plans: Plan[] }> {
  return fetchAPI<{ plans: Plan[] }>(`/api/metrics/plans/${integrationId}`, { token })
}

export interface PlanMetrics {
  plan: {
    id: string
    name: string
    productName: string | null
    amount: number
    currency: string
    interval: string
  }
  summary: MetricsSummary
  movement: MrrMovementSummary
  history: DailySnapshot[]
}

export async function getPlanMetrics(token: string, priceId: string, period?: string): Promise<PlanMetrics> {
  const params = period ? `?period=${period}` : ''
  return fetchAPI<PlanMetrics>(`/api/metrics/plan/${priceId}${params}`, { token })
}

// ============================================================================
// Cashflow Breakdown API
// ============================================================================

export interface MonthlyCashflow {
  month: string
  yearlyGross: number
  monthlyGross: number
  onetimeGross: number
  fees: number
  refunds: number
  netCash: number
}

export interface CashflowBreakdownResponse {
  monthly: MonthlyCashflow[]
}

export async function getPortfolioCashflowBreakdown(token: string): Promise<CashflowBreakdownResponse> {
  return fetchAPI<CashflowBreakdownResponse>('/api/metrics/portfolio/cashflow-breakdown', { token })
}

export async function getProjectCashflowBreakdown(token: string, projectId: string): Promise<CashflowBreakdownResponse> {
  return fetchAPI<CashflowBreakdownResponse>(`/api/metrics/project/${projectId}/cashflow-breakdown`, { token })
}

export async function getIntegrationCashflowBreakdown(token: string, integrationId: string): Promise<CashflowBreakdownResponse> {
  return fetchAPI<CashflowBreakdownResponse>(`/api/metrics/integration/${integrationId}/cashflow-breakdown`, { token })
}

export async function getPlanCashflowBreakdown(token: string, planId: string): Promise<CashflowBreakdownResponse> {
  return fetchAPI<CashflowBreakdownResponse>(`/api/metrics/plan/${planId}/cashflow-breakdown`, { token })
}
