import type { MetricsDateInput, TimePeriod } from '@/lib/date-range'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

interface FetchOptions extends RequestInit {
  token?: string
}

async function fetchAPI<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { token, ...fetchOptions } = options

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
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
  reportingCurrency: string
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

export async function updateUserPreferences(token: string, data: {
  name?: string
  reportingCurrency?: string
}): Promise<User> {
  return fetchAPI<User>('/api/auth/me/preferences', {
    method: 'PATCH',
    token,
    body: JSON.stringify(data),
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

export interface IntegrationDbCounts {
  products: number
  prices: number
  customers: number
  subscriptions: number
  invoices: number
  charges: number
  movements: number
  snapshots: number
}

export interface IntegrationCoverage {
  firstSnapshotAt: string | null
  lastSnapshotAt: string | null
}

export interface ProjectIntegrationOverview extends Integration {
  sync: BackfillStatus
  dbCounts: IntegrationDbCounts
  coverage: IntegrationCoverage
  flags: {
    hasBackfilledData: boolean
    needsInitialBackfill: boolean
    isSyncing: boolean
    syncFailed: boolean
  }
}

export interface ProjectIntegrationOverviewResponse {
  project: {
    id: string
    name: string
  }
  summary: {
    totalIntegrations: number
    activeIntegrations: number
    backfilledIntegrations: number
    syncingIntegrations: number
    failedIntegrations: number
    pendingBackfills: number
    totalCustomers: number
    totalSubscriptions: number
    totalInvoices: number
    totalSnapshots: number
    lastSyncedAt: string | null
  }
  integrations: ProjectIntegrationOverview[]
}

export async function getProjects(token: string): Promise<Project[]> {
  return fetchAPI<Project[]>('/api/projects', { token })
}

export async function getProject(token: string, projectId: string): Promise<Project> {
  return fetchAPI<Project>(`/api/projects/${projectId}`, { token })
}

export async function getProjectIntegrations(token: string, projectId: string): Promise<Integration[]> {
  return fetchAPI<Integration[]>(`/api/projects/${projectId}/integrations`, { token })
}

export async function getProjectIntegrationOverview(token: string, projectId: string): Promise<ProjectIntegrationOverviewResponse> {
  return fetchAPI<ProjectIntegrationOverviewResponse>(`/api/projects/${projectId}/integrations/overview`, { token })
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

export interface SyncJobStep {
  key: string
  label: string
  order: number
  unit: string | null
  status: 'pending' | 'running' | 'completed' | 'failed'
  count: number
  startedAt: string | null
  endedAt: string | null
  error: string | null
}

export interface SyncJobSummary {
  products?: number
  prices?: number
  customers?: number
  subscriptions?: number
  invoices?: number
  invoiceMovements?: number
  churnMovements?: number
  charges?: number
  snapshots?: number
}

export interface BackfillStatus {
  status: 'pending' | 'running' | 'completed' | 'failed'
  jobType: 'backfill' | 'restate' | 'daily'
  currentStep: {
    key: string
    label: string
    order: number
    count: number
    unit: string | null
  } | null
  steps: SyncJobStep[]
  summary: SyncJobSummary
  startedAt: string | null
  updatedAt: string | null
  lastHeartbeatAt: string | null
  lastSyncAt: string | null
  error?: string | null
  integration?: {
    id: string
    provider: string
    platformId: string | null
    isActive: boolean
  }
  lastInvoiceCursorAt?: string | null
  lastChargeCursorAt?: string | null
  cursorLagHours?: number | null
}

export async function getIntegrationStatus(token: string, integrationId: string): Promise<BackfillStatus> {
  return fetchAPI<BackfillStatus>(`/api/integrations/${integrationId}/status`, { token })
}

export async function getProjectIntegrationStatuses(token: string, projectId: string): Promise<BackfillStatus[]> {
  return fetchAPI<BackfillStatus[]>(`/api/projects/${projectId}/integrations/statuses`, { token })
}

export async function startIntegrationBackfill(token: string, integrationId: string): Promise<{ message: string; integrationId: string }> {
  return fetchAPI<{ message: string; integrationId: string }>(`/api/integrations/${integrationId}/backfill`, {
    method: 'POST',
    token,
  })
}

export async function startIntegrationSync(token: string, integrationId: string): Promise<{ message: string; integrationId: string }> {
  return fetchAPI<{ message: string; integrationId: string }>(`/api/integrations/${integrationId}/sync`, {
    method: 'POST',
    token,
  })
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
  payingCustomers: number
  trialingCustomers: number
  atRiskCustomers: number
  payingSubscriptions: number
  trialingSubscriptions: number
  atRiskSubscriptions: number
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
  billingSuspendedMrr?: number
  billingResumedMrr?: number
  fxAdjustmentMrr?: number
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
  payingCustomers?: number
  trialingCustomers?: number
  atRiskCustomers?: number
  payingSubscriptions?: number
  trialingSubscriptions?: number
  atRiskSubscriptions?: number
  grossRevenue: number
  netRevenue: number
  fees: number
  refunds: number
  newMrr: number
  expansionMrr: number
  contractionMrr: number
  churnedMrr: number
  reactivationMrr: number
  billingSuspendedMrr?: number
  billingResumedMrr?: number
  fxAdjustmentMrr?: number
  newSubscriptions?: number
  newCustomers?: number
  churnedCustomers?: number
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
  churnRate?: number
  currency?: string
}

export interface MetricsMeta {
  reportingCurrency: string
  sourceCurrencies: string[]
  missingConversionCurrencies: string[]
  conversionSource: string
  conversionDatePolicy: string
}

export interface MetricsDrilldownMovementItem {
  id: string
  type: string
  reason: string | null
  churnReason: string | null
  date: string
  currency: string
  nativeAmount: number
  reportingAmount: number
  reportingRate: number | null
  previousMrr: number
  newMrr: number
  previousReportingMrr: number
  newReportingMrr: number
  customer: {
    id: string
    platformId: string
    name: string | null
    email: string | null
  } | null
  subscription: {
    id: string
    platformId: string
  } | null
  fromPlan: {
    id: string
    platformId: string
    name: string | null
    nickname: string | null
    productName: string | null
  } | null
  toPlan: {
    id: string
    platformId: string
    name: string | null
    nickname: string | null
    productName: string | null
  } | null
}

export interface MetricsDrilldownFxCurrencyRow {
  currency: string
  reportingAmount: number
}

export interface MetricsDrilldownResponse {
  range: {
    startDate: string
    endDate: string
  }
  meta: MetricsMeta
  movementItems: MetricsDrilldownMovementItem[]
  fx: {
    totalAdjustmentMrr: number
    byCurrency: MetricsDrilldownFxCurrencyRow[]
  }
}

export type CustomerPopulationMetric = 'active_customers' | 'new_customers' | 'churned_customers'

export interface CustomerPopulationRow {
  id: string
  platformId: string | null
  name: string | null
  email: string | null
  detailPath: string | null
  status: string | null
  isPaying?: boolean
  isTrialing?: boolean
  isAtRisk?: boolean
  planName: string | null
  planNames: string[]
  reportingAmount: number
  subscriptionCount: number
  payingSubscriptionCount?: number
  trialingSubscriptionCount?: number
  atRiskSubscriptionCount?: number
  movementCount: number
  eventDate: string | null
  churnReasons: string[]
  nativeTotals: Array<{
    currency: string
    amount: number
  }>
}

export interface CustomerPopulationSummary {
  count: number
  reportingAmount: number
  subscriptionCount: number
  movementCount: number
  payingCustomers: number
  trialingCustomers: number
  atRiskCustomers: number
}

export interface CustomerPopulationDrilldownResponse {
  range: {
    startDate: string
    endDate: string
  }
  meta: MetricsMeta
  metric: CustomerPopulationMetric
  summary: CustomerPopulationSummary
  customers: CustomerPopulationRow[]
}

export type MetricsScopeParams =
  | { scope: 'portfolio' }
  | { scope: 'project'; projectId: string }
  | { scope: 'integration'; integrationId: string }
  | { scope: 'plan'; planId: string }

type DateRangeInput = MetricsDateInput | undefined

function buildDateRangeParams(input?: DateRangeInput): string {
  const params = new URLSearchParams()

  if (typeof input === 'string') {
    params.set('period', input)
  } else if (input) {
    if (input.startDate && input.endDate) {
      params.set('startDate', input.startDate)
      params.set('endDate', input.endDate)
    } else if (input.period) {
      params.set('period', input.period)
    }
  }

  const query = params.toString()
  return query ? `?${query}` : ''
}

export async function getPortfolioMetrics(token: string, period?: DateRangeInput): Promise<{
  summary: MetricsSummary
  movement: MrrMovementSummary
  history: DailySnapshot[]
  meta: MetricsMeta
}> {
  return fetchAPI(`/api/metrics/portfolio${buildDateRangeParams(period)}`, { token })
}

export async function getProjectMetrics(token: string, projectId: string, period?: DateRangeInput): Promise<{
  summary: MetricsSummary
  movement: MrrMovementSummary
  history: DailySnapshot[]
  meta: MetricsMeta
}> {
  return fetchAPI(`/api/metrics/project/${projectId}${buildDateRangeParams(period)}`, { token })
}

export async function getIntegrationMetrics(token: string, integrationId: string, period?: DateRangeInput): Promise<{
  summary: MetricsSummary
  movement: MrrMovementSummary
  history: DailySnapshot[]
  meta: MetricsMeta
}> {
  return fetchAPI(`/api/metrics/integration/${integrationId}${buildDateRangeParams(period)}`, { token })
}

export async function getMetricsDrilldown(
  token: string,
  scope: MetricsScopeParams,
  period?: DateRangeInput
): Promise<MetricsDrilldownResponse> {
  let endpoint = '/api/metrics/portfolio/drilldown'

  if (scope.scope === 'project') {
    endpoint = `/api/metrics/project/${scope.projectId}/drilldown`
  } else if (scope.scope === 'integration') {
    endpoint = `/api/metrics/integration/${scope.integrationId}/drilldown`
  } else if (scope.scope === 'plan') {
    endpoint = `/api/metrics/plan/${scope.planId}/drilldown`
  }

  return fetchAPI<MetricsDrilldownResponse>(`${endpoint}${buildDateRangeParams(period)}`, { token })
}

export async function getCustomerPopulationDrilldown(
  token: string,
  scope: MetricsScopeParams,
  metric: CustomerPopulationMetric,
  period?: DateRangeInput
): Promise<CustomerPopulationDrilldownResponse> {
  let endpoint = '/api/metrics/portfolio/customer-population-drilldown'

  if (scope.scope === 'project') {
    endpoint = `/api/metrics/project/${scope.projectId}/customer-population-drilldown`
  } else if (scope.scope === 'integration') {
    endpoint = `/api/metrics/integration/${scope.integrationId}/customer-population-drilldown`
  } else if (scope.scope === 'plan') {
    endpoint = `/api/metrics/plan/${scope.planId}/customer-population-drilldown`
  }

  const query = new URLSearchParams()
  query.set('metric', metric)

  if (typeof period === 'string') {
    query.set('period', period)
  } else if (period) {
    if (period.startDate && period.endDate) {
      query.set('startDate', period.startDate)
      query.set('endDate', period.endDate)
    } else if (period.period) {
      query.set('period', period.period)
    }
  }

  const qs = query.toString()
  return fetchAPI<CustomerPopulationDrilldownResponse>(`${endpoint}?${qs}`, { token })
}

export interface ArpuAnalyticsSummary {
  mrr: number
  activeCustomers: number
  payingCustomers: number
  trialingCustomers: number
  arpu: number
  arppu: number
}

export interface ArpuAnalyticsComparison {
  previousPeriodArpu: number
  previousPeriodArppu: number
  arpuDeltaPct: number
  arppuDeltaPct: number
  previousPeriodMrr: number
  mrrDeltaPct: number
}

export interface ArpuAnalyticsPoint extends ArpuAnalyticsSummary {
  date: string
}

export interface ArpuAnalyticsResponse {
  summary: ArpuAnalyticsSummary
  comparison: ArpuAnalyticsComparison
  history: ArpuAnalyticsPoint[]
  meta: MetricsMeta
}

export async function getPortfolioArpu(token: string, period?: DateRangeInput): Promise<ArpuAnalyticsResponse> {
  return fetchAPI<ArpuAnalyticsResponse>(`/api/metrics/portfolio/arpu${buildDateRangeParams(period)}`, { token })
}

export async function getProjectArpu(token: string, projectId: string, period?: DateRangeInput): Promise<ArpuAnalyticsResponse> {
  return fetchAPI<ArpuAnalyticsResponse>(`/api/metrics/project/${projectId}/arpu${buildDateRangeParams(period)}`, { token })
}

export async function getIntegrationArpu(token: string, integrationId: string, period?: DateRangeInput): Promise<ArpuAnalyticsResponse> {
  return fetchAPI<ArpuAnalyticsResponse>(`/api/metrics/integration/${integrationId}/arpu${buildDateRangeParams(period)}`, { token })
}

export async function getPlanArpu(token: string, priceId: string, period?: DateRangeInput): Promise<ArpuAnalyticsResponse> {
  return fetchAPI<ArpuAnalyticsResponse>(`/api/metrics/plan/${priceId}/arpu${buildDateRangeParams(period)}`, { token })
}

export interface LtvAnalyticsSummary {
  averageLtv: number
  medianLtv: number
  p90Ltv: number
  totalLtv: number
  customersWithRevenue: number
  top10SharePct: number
}

export interface LtvAnalyticsComparison {
  previousPeriodAverageLtv: number
  averageLtvDeltaPct: number
  previousPeriodTotalLtv: number
  totalLtvDeltaPct: number
}

export interface LtvAnalyticsTrendPoint {
  bucket: string
  newCustomers: number
  cohortAverageLtv: number
  cohortMedianLtv: number
  cohortTotalLtv: number
}

export interface LtvAnalyticsDistributionBand {
  band: string
  min: number | null
  max: number | null
  customers: number
  totalLtv: number
}

export interface LtvTopCustomer {
  id: string
  platformId: string
  name: string | null
  email: string | null
  ltv: number
  totalLtv?: number
  mrr: number
  status: 'paying' | 'trialing' | 'at_risk' | 'churned'
  isPaying: boolean
  isTrialing: boolean
  firstChargeAt: string | null
  lastChargeAt: string | null
}

export interface LtvAnalyticsResponse {
  summary: LtvAnalyticsSummary
  comparison: LtvAnalyticsComparison
  trend: LtvAnalyticsTrendPoint[]
  distribution: LtvAnalyticsDistributionBand[]
  topCustomers: {
    items: LtvTopCustomer[]
    page: number
    limit: number
    total: number
  }
  meta: MetricsMeta
}

type LtvQueryOptions = {
  period?: TimePeriod
  startDate?: string | null
  endDate?: string | null
  bucket?: 'day' | 'week' | 'month'
  page?: number
  limit?: number
  membership?: 'current' | 'ever'
}

function buildLtvQueryParams(options?: LtvQueryOptions): string {
  const params = new URLSearchParams()
  if (options?.startDate && options?.endDate) {
    params.set('startDate', options.startDate)
    params.set('endDate', options.endDate)
  } else if (options?.period) {
    params.set('period', options.period)
  }
  if (options?.bucket) params.set('bucket', options.bucket)
  if (options?.page) params.set('page', String(options.page))
  if (options?.limit) params.set('limit', String(options.limit))
  if (options?.membership) params.set('membership', options.membership)
  const query = params.toString()
  return query ? `?${query}` : ''
}

export async function getPortfolioLtv(token: string, options?: LtvQueryOptions): Promise<LtvAnalyticsResponse> {
  return fetchAPI<LtvAnalyticsResponse>(`/api/metrics/portfolio/ltv${buildLtvQueryParams(options)}`, { token })
}

export async function getProjectLtv(token: string, projectId: string, options?: LtvQueryOptions): Promise<LtvAnalyticsResponse> {
  return fetchAPI<LtvAnalyticsResponse>(`/api/metrics/project/${projectId}/ltv${buildLtvQueryParams(options)}`, { token })
}

export async function getIntegrationLtv(token: string, integrationId: string, options?: LtvQueryOptions): Promise<LtvAnalyticsResponse> {
  return fetchAPI<LtvAnalyticsResponse>(`/api/metrics/integration/${integrationId}/ltv${buildLtvQueryParams(options)}`, { token })
}

export async function getPlanLtv(token: string, priceId: string, options?: LtvQueryOptions): Promise<LtvAnalyticsResponse> {
  return fetchAPI<LtvAnalyticsResponse>(`/api/metrics/plan/${priceId}/ltv${buildLtvQueryParams(options)}`, { token })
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
  platformCreatedAt: string | null
  mrr: number
  totalMrr?: number
  ltv: number
  subscriptionCount: number
  payingSubscriptionCount?: number
  trialingSubscriptionCount?: number
  atRiskSubscriptionCount?: number
  isPaying?: boolean
  isTrialing?: boolean
  isAtRisk?: boolean
  hasLedgerGap?: boolean
  hasBillingSuspended?: boolean
  billingSuspendedSubscriptionCount?: number
  hasStaleBilling?: boolean
  staleBillingSubscriptionCount?: number
  planName: string | null
  status: 'active' | 'churned' | 'needs_review'
}

export type CustomerStateFilter =
  | 'all'
  | 'paying'
  | 'trialing'
  | 'at_risk'
  | 'churned'
  | 'needs_review'

export interface CustomerSubscription {
  id: string
  platformId: string
  status: string
  countsTowardMrr?: boolean
  hasBillingSuspended?: boolean
  hasStaleBilling?: boolean
  billingState?: string
  pauseCollectionBehavior?: string | null
  pauseCollectionResumesAt?: string | null
  mrr: number
  amount: number
  reportingAmount?: number
  currency: string
  interval: string
  intervalCount: number
  quantity: number
  planName: string | null
  startedAt: string | null
  canceledAt: string | null
  endedAt: string | null
  trialStart: string | null
  trialEnd: string | null
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  updatedAt?: string | null
  statusHistory?: Array<{
    status: string
    pauseCollectionBehavior?: string | null
    pauseCollectionResumesAt?: string | null
    effectiveAt: string | null
    createdAt: string | null
    source: string | null
    sourceId: string | null
  }>
}

export interface CustomerCharge {
  id: string
  type: 'charge' | 'refund'
  grossAmount: number
  fee: number
  netAmount: number
  reportingGrossAmount?: number
  reportingFee?: number
  reportingNetAmount?: number
  currency: string
  status: string
  date: string
  description: string | null
  periodStart: string | null
  periodEnd: string | null
  planName: string | null
  subscriptionPlatformId: string | null
}

export interface CustomerMrrMovement {
  id: string
  date: string
  type: 'NEW' | 'EXPANSION' | 'CONTRACTION' | 'CHURN' | 'REACTIVATION'
  amount: number
  previousMrr: number
  newMrr: number
  currency?: string
  reason: string | null
  source?: string | null
  planName: string | null
  subscriptionId: string
  previousPlanName: string | null
  newPlanName: string | null
  chargeId: string | null
}

export interface CustomerInvoice {
  id: string
  platformId: string
  billingReason: string | null
  subscriptionPlatformId: string | null
  total: number
  amountPaid: number
  nativeTotal?: number
  nativeAmountPaid?: number
  currency: string
  status: string
  platformCreatedAt?: string | null
  invoiceDate: string | null
  periodStart: string | null
  periodEnd: string | null
  paidAt?: string | null
  planName: string | null
  hostedInvoiceUrl: string | null
  lineItems: CustomerInvoiceLineItem[]
}

export interface CustomerInvoiceLineItem {
  id: string
  description: string | null
  amount: number
  currency?: string
  isProration: boolean
  isSubscription: boolean
  periodStart: string | null
  periodEnd: string | null
  planName: string | null
}

export interface CustomerDetail {
  customer: Customer
  subscriptions: CustomerSubscription[]
  charges: CustomerCharge[]
  mrrMovements: CustomerMrrMovement[]
  invoices: CustomerInvoice[]
  meta?: {
    reportingCurrency: string
  }
  cursors?: {
    subscriptions: string | null
    charges: string | null
    mrrMovements: string | null
    invoices: string | null
  }
}

type CustomerListOptions = {
  page?: number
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

type CustomerListResponse = { customers: Customer[]; total: number; page: number; limit: number }

function buildCustomerParams(options?: CustomerListOptions): URLSearchParams {
  const params = new URLSearchParams()
  if (options?.page) params.set('page', options.page.toString())
  if (options?.limit) params.set('limit', options.limit.toString())
  if (options?.search) params.set('search', options.search)
  if (options?.status) params.set('status', options.status)
  if (options?.state) params.set('state', options.state)
  if (options?.paying !== undefined) params.set('paying', String(options.paying))
  if (options?.trialing !== undefined) params.set('trialing', String(options.trialing))
  if (options?.atRisk !== undefined) params.set('atRisk', String(options.atRisk))
  if (options?.country) params.set('country', options.country)
  if (options?.minMrr !== undefined) params.set('minMrr', String(options.minMrr))
  if (options?.maxMrr !== undefined) params.set('maxMrr', String(options.maxMrr))
  if (options?.minLtv !== undefined) params.set('minLtv', String(options.minLtv))
  if (options?.maxLtv !== undefined) params.set('maxLtv', String(options.maxLtv))
  if (options?.sort) params.set('sort', options.sort)
  if (options?.membership) params.set('membership', options.membership)
  return params
}

export async function getPortfolioCustomers(token: string, options?: CustomerListOptions): Promise<CustomerListResponse> {
  return fetchAPI(`/api/metrics/portfolio/customers?${buildCustomerParams(options)}`, { token })
}

export async function getProjectCustomers(token: string, projectId: string, options?: CustomerListOptions): Promise<CustomerListResponse> {
  return fetchAPI(`/api/metrics/project/${projectId}/customers?${buildCustomerParams(options)}`, { token })
}

export async function getIntegrationCustomers(token: string, integrationId: string, options?: CustomerListOptions): Promise<CustomerListResponse> {
  return fetchAPI(`/api/metrics/integration/${integrationId}/customers?${buildCustomerParams(options)}`, { token })
}

export async function getPlanCustomers(token: string, integrationId: string, planId: string, options?: CustomerListOptions): Promise<CustomerListResponse> {
  return fetchAPI(`/api/metrics/plan/${integrationId}/${planId}/customers?${buildCustomerParams(options)}`, { token })
}

export async function getCustomerDetail(token: string, customerId: string): Promise<CustomerDetail> {
  return fetchAPI(`/api/metrics/customer/${customerId}`, { token })
}

export type CursorPage<T> = {
  items: T[]
  nextCursor: string | null
}

export type CustomerActivityItem = {
  type: 'movement' | 'charge' | 'invoice'
  date: string
  payload: Record<string, unknown>
}

export async function getCustomerSubscriptionsPage(
  token: string,
  customerId: string,
  options?: { limit?: number; cursor?: string }
): Promise<CursorPage<CustomerSubscription>> {
  const params = new URLSearchParams()
  if (options?.limit) params.set('limit', String(options.limit))
  if (options?.cursor) params.set('cursor', options.cursor)
  return fetchAPI(`/api/metrics/customer/${customerId}/subscriptions?${params}`, { token })
}

export async function getCustomerChargesPage(
  token: string,
  customerId: string,
  options?: { limit?: number; cursor?: string }
): Promise<CursorPage<CustomerCharge>> {
  const params = new URLSearchParams()
  if (options?.limit) params.set('limit', String(options.limit))
  if (options?.cursor) params.set('cursor', options.cursor)
  return fetchAPI(`/api/metrics/customer/${customerId}/charges?${params}`, { token })
}

export async function getCustomerInvoicesPage(
  token: string,
  customerId: string,
  options?: { limit?: number; cursor?: string }
): Promise<CursorPage<CustomerInvoice>> {
  const params = new URLSearchParams()
  if (options?.limit) params.set('limit', String(options.limit))
  if (options?.cursor) params.set('cursor', options.cursor)
  return fetchAPI(`/api/metrics/customer/${customerId}/invoices?${params}`, { token })
}

export async function getCustomerActivitiesPage(
  token: string,
  customerId: string,
  options?: { limit?: number; cursor?: string }
): Promise<CursorPage<CustomerActivityItem>> {
  const params = new URLSearchParams()
  if (options?.limit) params.set('limit', String(options.limit))
  if (options?.cursor) params.set('cursor', options.cursor)
  return fetchAPI(`/api/metrics/customer/${customerId}/activities?${params}`, { token })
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
  isActive?: boolean
  integrationId?: string
  integrationProvider?: string
  projectId?: string
  projectName?: string
}

export interface PlanLookupOptions {
  projectId?: string | null
  integrationId?: string | null
}

function buildPlanLookupParams(options?: PlanLookupOptions): string {
  const params = new URLSearchParams()
  if (options?.projectId) params.set('projectId', options.projectId)
  if (options?.integrationId) params.set('integrationId', options.integrationId)
  const query = params.toString()
  return query ? `?${query}` : ''
}

export async function getAvailablePlans(token: string, options?: PlanLookupOptions): Promise<{ plans: Plan[] }> {
  return fetchAPI<{ plans: Plan[] }>(`/api/metrics/plans${buildPlanLookupParams(options)}`, { token })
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
  meta: MetricsMeta
}

export async function getPlanMetrics(token: string, priceId: string, period?: DateRangeInput): Promise<PlanMetrics> {
  return fetchAPI<PlanMetrics>(`/api/metrics/plan/${priceId}${buildDateRangeParams(period)}`, { token })
}

// ============================================================================
// Cashflow Breakdown API
// ============================================================================

export interface MonthlyCashflow {
  month: string
  yearlyGross: number
  monthlyGross: number
  onetimeGross: number
  grossRevenue?: number
  fees: number
  refunds: number
  netCash: number
}

export interface CashflowBreakdownResponse {
  monthly: MonthlyCashflow[]
}

export interface CashflowDrilldownItem {
  id: string
  category: 'YEARLY_GROSS' | 'MONTHLY_GROSS' | 'ONETIME_GROSS' | 'GROSS_REVENUE' | 'FEES' | 'REFUNDS'
  date: string
  currency: string
  nativeAmount: number
  reportingAmount: number
  grossNativeAmount: number
  feeNativeAmount: number
  netNativeAmount: number
  grossReportingAmount: number
  feeReportingAmount: number
  netReportingAmount: number
  interval: string | null
  customer: {
    id: string
    platformId: string
    name: string | null
    email: string | null
  } | null
  plan: {
    id: string
    platformId: string
    name: string | null
    nickname: string | null
    productName: string | null
  } | null
  charge: {
    id: string
    platformId: string
    description: string | null
    subscriptionPlatformId: string | null
    isRefund: boolean
  }
}

export interface CashflowDrilldownResponse {
  range: {
    startDate: string
    endDate: string
  }
  meta: MetricsMeta
  summary: {
    grossRevenue: number
    yearlyGross: number
    monthlyGross: number
    onetimeGross: number
    fees: number
    refunds: number
    netCash: number
  }
  items: CashflowDrilldownItem[]
}

export async function getPortfolioCashflowBreakdown(token: string, period?: DateRangeInput): Promise<CashflowBreakdownResponse> {
  return fetchAPI<CashflowBreakdownResponse>(`/api/metrics/portfolio/cashflow-breakdown${buildDateRangeParams(period)}`, { token })
}

export async function getProjectCashflowBreakdown(token: string, projectId: string, period?: DateRangeInput): Promise<CashflowBreakdownResponse> {
  return fetchAPI<CashflowBreakdownResponse>(`/api/metrics/project/${projectId}/cashflow-breakdown${buildDateRangeParams(period)}`, { token })
}

export async function getIntegrationCashflowBreakdown(token: string, integrationId: string, period?: DateRangeInput): Promise<CashflowBreakdownResponse> {
  return fetchAPI<CashflowBreakdownResponse>(`/api/metrics/integration/${integrationId}/cashflow-breakdown${buildDateRangeParams(period)}`, { token })
}

export async function getPlanCashflowBreakdown(token: string, planId: string, period?: DateRangeInput): Promise<CashflowBreakdownResponse> {
  return fetchAPI<CashflowBreakdownResponse>(`/api/metrics/plan/${planId}/cashflow-breakdown${buildDateRangeParams(period)}`, { token })
}

export async function getCashflowDrilldown(
  token: string,
  scope: MetricsScopeParams,
  period?: DateRangeInput
): Promise<CashflowDrilldownResponse> {
  let endpoint = '/api/metrics/portfolio/cashflow-drilldown'

  if (scope.scope === 'project') {
    endpoint = `/api/metrics/project/${scope.projectId}/cashflow-drilldown`
  } else if (scope.scope === 'integration') {
    endpoint = `/api/metrics/integration/${scope.integrationId}/cashflow-drilldown`
  } else if (scope.scope === 'plan') {
    endpoint = `/api/metrics/plan/${scope.planId}/cashflow-drilldown`
  }

  return fetchAPI<CashflowDrilldownResponse>(`${endpoint}${buildDateRangeParams(period)}`, { token })
}
