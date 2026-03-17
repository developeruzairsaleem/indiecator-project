'use client'

import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CreditCard,
  ExternalLink,
  FileText,
  RefreshCw,
  RotateCcw,
  UserMinus,
  UserPlus,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { formatMinorCurrency } from '@/lib/format-money'
import type {
  CustomerCharge,
  CustomerInvoice,
  CustomerInvoiceLineItem,
  CustomerMrrMovement,
  CustomerSubscription,
} from '@/lib/api'

type ActivityTone = 'positive' | 'negative' | 'warning' | 'neutral' | 'accent'

type ActivityStep = {
  id: string
  kind: 'movement' | 'invoice' | 'payment' | 'status'
  title: string
  detail?: string | null
  timestamp?: string | null
  amount?: number | null
  nativeAmount?: number | null
  nativeCurrency?: string | null
  tone: ActivityTone
  lineItems?: CustomerInvoiceLineItem[]
  linkUrl?: string | null
}

type ActivityCard = {
  id: string
  occurredAt: string
  title: string
  headline?: string | null
  badge?: string | null
  tone: ActivityTone
  icon: LucideIcon
  amount?: number | null
  steps: ActivityStep[]
}

type ActivitySection = {
  key: string
  label: string
  items: ActivityCard[]
}

const toneClasses: Record<ActivityTone, { iconBg: string; iconText: string; amount: string; dot: string }> = {
  positive: {
    iconBg: 'bg-emerald-500/10',
    iconText: 'text-emerald-600 dark:text-emerald-400',
    amount: 'text-emerald-600 dark:text-emerald-400',
    dot: 'bg-emerald-500',
  },
  negative: {
    iconBg: 'bg-red-500/10',
    iconText: 'text-red-600 dark:text-red-400',
    amount: 'text-red-600 dark:text-red-400',
    dot: 'bg-red-500',
  },
  warning: {
    iconBg: 'bg-amber-500/10',
    iconText: 'text-amber-600 dark:text-amber-400',
    amount: 'text-amber-600 dark:text-amber-400',
    dot: 'bg-amber-500',
  },
  neutral: {
    iconBg: 'bg-zinc-500/10',
    iconText: 'text-zinc-600 dark:text-zinc-400',
    amount: 'text-foreground',
    dot: 'bg-zinc-500',
  },
  accent: {
    iconBg: 'bg-blue-500/10',
    iconText: 'text-blue-600 dark:text-blue-400',
    amount: 'text-blue-600 dark:text-blue-400',
    dot: 'bg-blue-500',
  },
}

function formatCurrency(amount: number, currency: string): string {
  return formatMinorCurrency(amount, currency)
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—'
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function formatDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '—'
  return `${new Date(dateStr).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  })} UTC`
}

function formatMonthYear(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function toTimestamp(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null
  const time = new Date(dateStr).getTime()
  return Number.isNaN(time) ? null : time
}

function daysBetween(a: string | null | undefined, b: string | null | undefined): number {
  const aTime = toTimestamp(a)
  const bTime = toTimestamp(b)
  if (aTime === null || bTime === null) return Number.POSITIVE_INFINITY
  return Math.abs(aTime - bTime) / (24 * 60 * 60 * 1000)
}

function normalizeString(value: string | null | undefined): string | null {
  if (!value) return null
  return value.trim().toLowerCase()
}

function periodsMatch(
  leftStart: string | null | undefined,
  leftEnd: string | null | undefined,
  rightStart: string | null | undefined,
  rightEnd: string | null | undefined,
): boolean {
  return Boolean(leftStart && leftEnd && rightStart && rightEnd && leftStart === rightStart && leftEnd === rightEnd)
}

function getInvoiceOccurredAt(invoice: CustomerInvoice): string {
  return invoice.platformCreatedAt || invoice.invoiceDate || invoice.periodStart || invoice.periodEnd || new Date(0).toISOString()
}

function getInvoiceDisplayPeriod(invoice: CustomerInvoice): { start: string | null; end: string | null } {
  const periodBounds = invoice.lineItems
    .filter((lineItem) => lineItem.isSubscription && !lineItem.isProration)
    .reduce<{ start: number | null; end: number | null }>((acc, lineItem) => {
      const startTime = lineItem.periodStart ? new Date(lineItem.periodStart).getTime() : null
      const endTime = lineItem.periodEnd ? new Date(lineItem.periodEnd).getTime() : null

      return {
        start:
          startTime !== null && !Number.isNaN(startTime)
            ? acc.start === null ? startTime : Math.min(acc.start, startTime)
            : acc.start,
        end:
          endTime !== null && !Number.isNaN(endTime)
            ? acc.end === null ? endTime : Math.max(acc.end, endTime)
            : acc.end,
      }
    }, { start: null, end: null })

  if (periodBounds.start !== null || periodBounds.end !== null) {
    return {
      start: periodBounds.start !== null ? new Date(periodBounds.start).toISOString() : null,
      end: periodBounds.end !== null ? new Date(periodBounds.end).toISOString() : null,
    }
  }

  return {
    start: invoice.periodStart,
    end: invoice.periodEnd,
  }
}

function describePeriod(start: string | null | undefined, end: string | null | undefined): string | null {
  if (!start && !end) return null
  if (start && end) return `${formatDate(start)} – ${formatDate(end)}`
  return formatDate(start || end)
}

function describeInvoiceStatus(invoice: CustomerInvoice): string {
  switch (invoice.status) {
    case 'paid':
      return 'Paid'
    case 'open':
      return 'Open'
    case 'void':
      return 'Voided'
    case 'uncollectible':
      return 'Uncollectible'
    case 'draft':
      return 'Draft'
    default:
      return invoice.status
  }
}

function describeBillingReason(reason: string | null | undefined): string | null {
  switch (reason) {
    case 'subscription_create':
      return 'Initial subscription invoice'
    case 'subscription_update':
      return 'Subscription update invoice'
    case 'subscription_cycle':
      return 'Recurring renewal invoice'
    case 'manual':
      return 'Manual invoice'
    default:
      return reason ? reason.replace(/_/g, ' ') : null
  }
}

function getSubscriptionStatusOccurredAt(subscription: CustomerSubscription, status: string): string | null {
  const now = Date.now()
  const historyEntry = subscription.statusHistory?.find((entry) => entry.status === status)
  if (historyEntry?.effectiveAt) {
    const effectiveAt = new Date(historyEntry.effectiveAt).getTime()
    if (!Number.isNaN(effectiveAt) && effectiveAt <= now + 24 * 60 * 60 * 1000) {
      return historyEntry.effectiveAt
    }
  }

  if (status === 'past_due') {
    return subscription.currentPeriodStart || subscription.updatedAt || subscription.currentPeriodEnd || null
  }

  if (status === 'trialing') {
    return subscription.trialStart || subscription.updatedAt || null
  }

  return subscription.updatedAt || subscription.currentPeriodStart || null
}

function movementTone(type: CustomerMrrMovement['type']): ActivityTone {
  switch (type) {
    case 'NEW':
    case 'EXPANSION':
    case 'REACTIVATION':
      return 'positive'
    case 'CHURN':
      return 'negative'
    case 'CONTRACTION':
      return 'warning'
    default:
      return 'neutral'
  }
}

function movementTitle(type: CustomerMrrMovement['type']): string {
  switch (type) {
    case 'NEW':
      return 'Subscription created'
    case 'EXPANSION':
      return 'Plan upgraded'
    case 'CONTRACTION':
      return 'Plan downgraded'
    case 'CHURN':
      return 'Subscription churned'
    case 'REACTIVATION':
      return 'Subscription reactivated'
    default:
      return 'Subscription updated'
  }
}

function invoiceTone(invoice: CustomerInvoice, movement?: CustomerMrrMovement | null, charge?: CustomerCharge | null): ActivityTone {
  if (movement && movement.type !== 'NEW') return movementTone(movement.type)
  if (charge?.type === 'refund') return 'negative'
  if (invoice.status === 'open') return 'warning'
  if (invoice.status === 'paid') return 'neutral'
  return 'neutral'
}

function invoiceTitle(invoice: CustomerInvoice, movement?: CustomerMrrMovement | null, charge?: CustomerCharge | null): string {
  if (movement?.type === 'EXPANSION' || movement?.type === 'CONTRACTION') {
    return invoice.status === 'open' ? 'Plan change awaiting payment' : 'Plan change'
  }
  if (movement?.type === 'REACTIVATION') {
    return invoice.status === 'open' ? 'Reactivation awaiting payment' : 'Subscription reactivated'
  }
  if (movement?.type === 'NEW') {
    return invoice.status === 'open' ? 'Subscription awaiting payment' : 'Subscription started'
  }
  if (charge?.type === 'refund') return 'Refund issued'

  if (invoice.billingReason === 'subscription_create') {
    return invoice.status === 'paid' ? 'Subscription started' : 'Subscription awaiting payment'
  }

  if (invoice.billingReason === 'subscription_update') {
    return invoice.status === 'paid' ? 'Plan change' : 'Plan change awaiting payment'
  }

  if (invoice.billingReason === 'subscription_cycle') {
    return invoice.status === 'paid' ? 'Renewal' : 'Renewal awaiting payment'
  }

  return invoice.status === 'paid' ? 'Invoice' : 'Invoice awaiting payment'
}

function invoiceHeadline(invoice: CustomerInvoice, movement?: CustomerMrrMovement | null): string | null {
  if (movement?.previousPlanName && movement?.newPlanName && movement.previousPlanName !== movement.newPlanName) {
    return `${movement.previousPlanName} → ${movement.newPlanName}`
  }
  return movement?.newPlanName || movement?.previousPlanName || invoice.planName || null
}

function getCardIcon(title: string): LucideIcon {
  switch (title) {
    case 'Subscription created':
    case 'Subscription started':
    case 'Subscription awaiting payment':
      return UserPlus
    case 'Plan upgraded':
    case 'Plan change':
    case 'Plan change awaiting payment':
      return ArrowUpRight
    case 'Plan downgraded':
      return ArrowDownRight
    case 'Subscription churned':
      return UserMinus
    case 'Subscription reactivated':
    case 'Reactivation awaiting payment':
      return RefreshCw
    case 'Refund issued':
      return RotateCcw
    case 'Renewal awaiting payment':
    case 'Invoice awaiting payment':
      return AlertTriangle
    case 'Invoice issued':
      return FileText
    default:
      return CreditCard
  }
}

function buildMovementStep(movement: CustomerMrrMovement): ActivityStep {
  const planTransition = movement.previousPlanName && movement.newPlanName && movement.previousPlanName !== movement.newPlanName
    ? `${movement.previousPlanName} → ${movement.newPlanName}`
    : movement.newPlanName || movement.previousPlanName || movement.planName

  const detailParts = [
    `${formatCurrency(movement.previousMrr, movement.currency || 'USD')} → ${formatCurrency(movement.newMrr, movement.currency || 'USD')} MRR`,
    planTransition,
    movement.reason,
  ].filter(Boolean)

  return {
    id: `movement-${movement.id}`,
    kind: 'movement',
    title: movementTitle(movement.type),
    detail: detailParts.join(' · '),
    timestamp: movement.date,
    amount: movement.amount,
    tone: movementTone(movement.type),
  }
}

function buildInvoiceStep(invoice: CustomerInvoice): ActivityStep {
  const period = describePeriod(getInvoiceDisplayPeriod(invoice).start, getInvoiceDisplayPeriod(invoice).end)
  const detailParts = [
    describeBillingReason(invoice.billingReason),
    period,
    invoice.status === 'open' ? 'Awaiting payment' : null,
    invoice.status !== 'open' && invoice.status !== 'paid' ? describeInvoiceStatus(invoice) : null,
  ].filter(Boolean)

  return {
    id: `invoice-${invoice.id}`,
    kind: 'invoice',
    title: 'Invoice issued',
    detail: detailParts.join(' · '),
    timestamp: getInvoiceOccurredAt(invoice),
    nativeAmount: invoice.nativeTotal,
    nativeCurrency: invoice.currency,
    tone: invoice.status === 'open' ? 'warning' : 'neutral',
    lineItems: invoice.lineItems,
    linkUrl: invoice.hostedInvoiceUrl,
  }
}

function buildChargeStep(
  charge: CustomerCharge,
  reportingCurrency: string,
  options?: { nestedInInvoice?: boolean },
): ActivityStep {
  const isRefund = charge.type === 'refund'
  const isFailed = charge.status === 'failed'
  const nestedInInvoice = options?.nestedInInvoice ?? false
  const normalizedDescription = normalizeString(charge.description)
  const genericDescription =
    normalizedDescription === 'subscription update' ||
    normalizedDescription === 'subscription creation' ||
    normalizedDescription === 'subscription cycle'
  const title = isRefund
    ? 'Refund issued'
    : isFailed
      ? 'Payment failed'
      : charge.status === 'succeeded'
        ? 'Payment collected'
        : 'Payment recorded'

  const detailParts = [
    genericDescription ? null : charge.description,
    nestedInInvoice ? null : describePeriod(charge.periodStart, charge.periodEnd),
    isFailed ? `Attempted ${formatCurrency(charge.reportingGrossAmount ?? charge.grossAmount, reportingCurrency)}` : null,
    !isFailed && charge.fee > 0
      ? `Fee ${formatCurrency(charge.reportingFee ?? charge.fee, reportingCurrency)} · Net ${formatCurrency(charge.reportingNetAmount ?? charge.netAmount, reportingCurrency)}`
      : null,
  ].filter(Boolean)

  return {
    id: `charge-${charge.id}`,
    kind: 'payment',
    title,
    detail: detailParts.join(' · '),
    timestamp: charge.date,
    amount: isFailed
      ? null
      : isRefund
        ? -Math.abs(charge.reportingGrossAmount ?? charge.grossAmount)
        : (charge.reportingGrossAmount ?? charge.grossAmount),
    nativeAmount: isRefund ? -Math.abs(charge.grossAmount) : charge.grossAmount,
    nativeCurrency: charge.currency,
    tone: isRefund ? 'negative' : isFailed ? 'warning' : 'neutral',
  }
}

function buildStatusCard(subscription: CustomerSubscription, invoices: CustomerInvoice[]): ActivityCard | null {
  if (subscription.status !== 'past_due') return null
  const hasOpenInvoice = invoices.some(
    (invoice) =>
      normalizeString(invoice.subscriptionPlatformId) === normalizeString(subscription.platformId) &&
      invoice.status === 'open'
  )
  if (hasOpenInvoice) return null

  const occurredAt = getSubscriptionStatusOccurredAt(subscription, subscription.status)
  if (!occurredAt) return null

  const period = describePeriod(subscription.currentPeriodStart, subscription.currentPeriodEnd)

  return {
    id: `status-card-${subscription.id}-${subscription.status}`,
    occurredAt,
    title: 'Subscription became past due',
    headline: subscription.planName || null,
    badge: null,
    tone: 'warning',
    icon: AlertTriangle,
    amount: subscription.mrr,
    steps: [
      {
        id: `status-step-${subscription.id}-${subscription.status}`,
        kind: 'status',
        title: 'Past due status',
        detail: [
          'Stripe now considers this subscription past due.',
          period ? `Current period ${period}` : null,
        ].filter(Boolean).join(' · '),
        timestamp: occurredAt,
        amount: subscription.mrr,
        tone: 'warning',
      },
    ],
  }
}

function buildPastDueStatusStep(subscription: CustomerSubscription): ActivityStep | null {
  const occurredAt = getSubscriptionStatusOccurredAt(subscription, 'past_due')
  if (!occurredAt) return null

  const period = describePeriod(subscription.currentPeriodStart, subscription.currentPeriodEnd)

  return {
    id: `status-step-${subscription.id}-past_due`,
    kind: 'status',
    title: 'Subscription is past due',
    detail: [
      'Stripe currently marks this subscription as past due.',
      period ? `Current period ${period}` : null,
    ].filter(Boolean).join(' · '),
    timestamp: occurredAt,
    tone: 'warning',
  }
}

function buildStandaloneMovementCard(movement: CustomerMrrMovement): ActivityCard {
  const headline = movement.previousPlanName && movement.newPlanName && movement.previousPlanName !== movement.newPlanName
    ? `${movement.previousPlanName} → ${movement.newPlanName}`
    : movement.newPlanName || movement.previousPlanName || movement.planName || null

  return {
    id: `movement-card-${movement.id}`,
    occurredAt: movement.date,
    title: movementTitle(movement.type),
    headline,
    tone: movementTone(movement.type),
    icon: getCardIcon(movementTitle(movement.type)),
    amount: movement.amount,
    steps: [buildMovementStep(movement)],
  }
}

function buildStandaloneChargeCard(charge: CustomerCharge, reportingCurrency: string): ActivityCard {
  const step = buildChargeStep(charge, reportingCurrency)
  return {
    id: `charge-card-${charge.id}`,
    occurredAt: charge.date,
    title: step.title,
    headline: charge.planName,
    tone: step.tone,
    icon: getCardIcon(step.title),
    amount: step.amount,
    steps: [step],
  }
}

function selectBestMovementForInvoice(
  invoice: CustomerInvoice,
  movements: CustomerMrrMovement[],
  subscriptionsById: Map<string, CustomerSubscription>,
  consumedMovementIds: Set<string>,
): CustomerMrrMovement | null {
  const invoiceSubscriptionId = normalizeString(invoice.subscriptionPlatformId)
  const invoiceDate = getInvoiceOccurredAt(invoice)

  let best: CustomerMrrMovement | null = null
  let bestScore = -Infinity

  for (const movement of movements) {
    if (consumedMovementIds.has(movement.id)) continue

    const subscription = subscriptionsById.get(movement.subscriptionId)
    if (!subscription) continue
    if (normalizeString(subscription.platformId) !== invoiceSubscriptionId) continue

    if (movement.source === 'status') continue

    let score = 0
    const distanceDays = daysBetween(movement.date, invoiceDate)
    if (distanceDays <= 5) {
      score += Math.max(0, 10 - distanceDays)
    } else {
      continue
    }

    if (invoice.billingReason === 'subscription_create' && movement.type === 'NEW') score += 12
    if (invoice.billingReason === 'subscription_update' && ['EXPANSION', 'CONTRACTION'].includes(movement.type)) score += 12
    if (invoice.billingReason === 'subscription_cycle' && movement.type === 'REACTIVATION') score += 8
    if (movement.type === 'CHURN') score -= 10
    if (movement.chargeId) score += 1

    if (score > bestScore) {
      best = movement
      bestScore = score
    }
  }

  return best
}

function selectRelatedChargesForInvoice(
  invoice: CustomerInvoice,
  charges: CustomerCharge[],
  consumedChargeIds: Set<string>,
  matchedMovement: CustomerMrrMovement | null,
): CustomerCharge[] {
  const matches: Array<{ charge: CustomerCharge; score: number }> = []

  if (matchedMovement?.chargeId) {
    const direct = charges.find((charge) => charge.id === matchedMovement.chargeId && !consumedChargeIds.has(charge.id))
    if (direct) {
      matches.push({ charge: direct, score: 1000 })
    }
  }

  const invoiceSubscriptionId = normalizeString(invoice.subscriptionPlatformId)
  const invoiceOccurredAt = getInvoiceOccurredAt(invoice)

  for (const charge of charges) {
    if (consumedChargeIds.has(charge.id)) continue
    if (normalizeString(charge.subscriptionPlatformId) !== invoiceSubscriptionId) continue

    let score = 0
    if (invoice.paidAt) {
      const paidDistance = daysBetween(charge.date, invoice.paidAt)
      if (paidDistance <= 2) score += 30
    }

    if (periodsMatch(invoice.periodStart, invoice.periodEnd, charge.periodStart, charge.periodEnd)) {
      score += 12
    }

    const distanceDays = daysBetween(charge.date, invoiceOccurredAt)
    if (distanceDays <= 45) {
      score += Math.max(0, 12 - distanceDays / 4)
    } else if (score === 0) {
      continue
    }

    const nativeInvoiceTotal = invoice.nativeAmountPaid || invoice.nativeTotal || null
    if (nativeInvoiceTotal !== null && nativeInvoiceTotal > 0 && nativeInvoiceTotal === charge.grossAmount) {
      score += 6
    }
    if (invoice.status === 'paid' && charge.status === 'succeeded') score += 4
    if (invoice.status === 'open' && charge.status === 'failed') score += 4

    if (invoice.status === 'open' && charge.status === 'succeeded' && !invoice.paidAt) {
      score -= 10
    }

    if (score >= 12) {
      matches.push({ charge, score })
    }
  }

  return matches
    .sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score
      return (toTimestamp(left.charge.date) || 0) - (toTimestamp(right.charge.date) || 0)
    })
    .map((entry) => entry.charge)
}

function buildInvoiceAnchoredCard(
  invoice: CustomerInvoice,
  movement: CustomerMrrMovement | null,
  charges: CustomerCharge[],
  subscription: CustomerSubscription | null,
  reportingCurrency: string,
): ActivityCard {
  const movementStep = movement ? buildMovementStep(movement) : null
  const invoiceStep = buildInvoiceStep(invoice)
  const primaryCharge = charges[charges.length - 1] || null
  const chargeSteps = charges.map((charge) => buildChargeStep(charge, reportingCurrency, { nestedInInvoice: true }))
  const shouldShowPastDueStep = Boolean(
    invoice.status === 'open' &&
    subscription?.status === 'past_due' &&
    invoice.periodEnd &&
    subscription.currentPeriodStart &&
    invoice.periodEnd === subscription.currentPeriodStart
  )
  const pastDueStep =
    shouldShowPastDueStep && subscription ? buildPastDueStatusStep(subscription) : null

  if (invoiceStep) invoiceStep.amount = null
  for (const chargeStep of chargeSteps) {
    chargeStep.amount = chargeStep.amount ?? null
  }
  if (movementStep && invoice.billingReason === 'subscription_create') {
    movementStep.amount = null
  }

  const steps = [
    movementStep,
    invoiceStep,
    pastDueStep,
    ...chargeSteps,
  ]
    .filter(Boolean)
    .sort((left, right) => {
      const leftTime = toTimestamp(left?.timestamp) || 0
      const rightTime = toTimestamp(right?.timestamp) || 0
      return leftTime - rightTime
    }) as ActivityStep[]

  const headline = invoiceHeadline(invoice, movement)
  const amount = movement?.amount ?? (invoice.status === 'paid' ? invoice.amountPaid : invoice.total)

  return {
    id: `invoice-card-${invoice.id}`,
    occurredAt: getInvoiceOccurredAt(invoice) || movement?.date || primaryCharge?.date || new Date(0).toISOString(),
    title: invoiceTitle(invoice, movement, primaryCharge),
    headline,
    badge: invoice.planName,
    tone: invoiceTone(invoice, movement, primaryCharge),
    icon: getCardIcon(invoiceTitle(invoice, movement, primaryCharge)),
    amount,
    steps,
  }
}

function groupByMonth(items: ActivityCard[]): ActivitySection[] {
  const groups = new Map<string, ActivityCard[]>()

  for (const item of items) {
    const key = item.occurredAt.slice(0, 7)
    const existing = groups.get(key)
    if (existing) {
      existing.push(item)
    } else {
      groups.set(key, [item])
    }
  }

  return [...groups.entries()].map(([key, cards]) => ({
    key,
    label: formatMonthYear(cards[0].occurredAt),
    items: cards,
  }))
}

function buildActivityCards(
  invoices: CustomerInvoice[],
  charges: CustomerCharge[],
  movements: CustomerMrrMovement[],
  subscriptions: CustomerSubscription[],
  reportingCurrency: string,
): ActivityCard[] {
  const subscriptionsById = new Map(subscriptions.map((subscription) => [subscription.id, subscription]))
  const subscriptionsByPlatformId = new Map(
    subscriptions
      .filter((subscription) => Boolean(subscription.platformId))
      .map((subscription) => [normalizeString(subscription.platformId), subscription] as const)
  )
  const consumedMovementIds = new Set<string>()
  const consumedChargeIds = new Set<string>()
  const cards: ActivityCard[] = []

  const sortedInvoices = [...invoices]
    .filter((invoice) => invoice.platformCreatedAt || invoice.invoiceDate || invoice.periodStart || invoice.periodEnd)
    .sort((left, right) => (toTimestamp(getInvoiceOccurredAt(right)) || 0) - (toTimestamp(getInvoiceOccurredAt(left)) || 0))

  for (const invoice of sortedInvoices) {
    const movement = selectBestMovementForInvoice(invoice, movements, subscriptionsById, consumedMovementIds)
    const relatedCharges = selectRelatedChargesForInvoice(invoice, charges, consumedChargeIds, movement)
    const subscription = subscriptionsByPlatformId.get(normalizeString(invoice.subscriptionPlatformId))

    if (movement) consumedMovementIds.add(movement.id)
    for (const charge of relatedCharges) {
      consumedChargeIds.add(charge.id)
    }

    cards.push(buildInvoiceAnchoredCard(invoice, movement, relatedCharges, subscription || null, reportingCurrency))
  }

  for (const movement of movements) {
    if (consumedMovementIds.has(movement.id)) continue
    cards.push(buildStandaloneMovementCard(movement))
  }

  for (const subscription of subscriptions) {
    const statusCard = buildStatusCard(subscription, invoices)
    if (statusCard) cards.push(statusCard)
  }

  for (const charge of charges) {
    if (consumedChargeIds.has(charge.id)) continue
    cards.push(buildStandaloneChargeCard(charge, reportingCurrency))
  }

  return cards.sort((left, right) => (toTimestamp(right.occurredAt) || 0) - (toTimestamp(left.occurredAt) || 0))
}

function TimelineStep({ step, reportingCurrency }: { step: ActivityStep; reportingCurrency: string }) {
  const tone = toneClasses[step.tone]

  return (
    <div className="flex gap-3">
      <div className="flex flex-col items-center pt-1.5">
        <div className={cn('h-2 w-2 rounded-full', tone.dot)} />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{step.title}</p>
            {step.detail ? (
              <p className="text-xs text-muted-foreground leading-relaxed">{step.detail}</p>
            ) : null}
          </div>
          {typeof step.amount === 'number' ? (
            <span className={cn('text-xs font-mono font-medium whitespace-nowrap', tone.amount)}>
              {step.amount > 0 ? '+' : ''}{formatCurrency(step.amount, reportingCurrency)}
            </span>
          ) : null}
        </div>
        {(typeof step.nativeAmount === 'number' && step.nativeCurrency && step.nativeCurrency.toUpperCase() !== reportingCurrency.toUpperCase()) ? (
          <p className="text-[11px] text-muted-foreground">
            Native: {step.nativeAmount > 0 ? '+' : ''}{formatCurrency(step.nativeAmount, step.nativeCurrency)}
          </p>
        ) : null}
        {step.timestamp ? (
          <p className="text-[11px] text-muted-foreground">{formatDateTime(step.timestamp)}</p>
        ) : null}
        {step.lineItems && step.lineItems.length > 1 ? (
          <InvoiceBreakdown lineItems={step.lineItems} />
        ) : null}
        {step.linkUrl ? (
          <a
            href={step.linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
          >
            View invoice <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </div>
    </div>
  )
}

function InvoiceBreakdown({ lineItems }: { lineItems: CustomerInvoiceLineItem[] }) {
  const [isOpen, setIsOpen] = useState(false)
  const hasInterestingBreakdown = lineItems.some((lineItem) => lineItem.isProration) || lineItems.length > 1

  if (!hasInterestingBreakdown) return null

  return (
    <div className="pt-1">
      <button
        onClick={() => setIsOpen((value) => !value)}
        className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
      >
        {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        Invoice breakdown
      </button>
      {isOpen ? (
        <div className="mt-2 ml-4 space-y-1.5 border-l border-border pl-3">
          {lineItems.map((lineItem) => (
            <div key={lineItem.id} className="flex items-start justify-between gap-3 text-[11px]">
              <div className="min-w-0">
                <p className="text-foreground truncate">{lineItem.description || lineItem.planName || 'Line item'}</p>
                {lineItem.isProration ? (
                  <span className="inline-flex rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                    proration
                  </span>
                ) : null}
              </div>
              <span className={cn(
                'font-mono whitespace-nowrap',
                lineItem.amount < 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground',
              )}>
                {lineItem.amount > 0 ? '+' : ''}{formatCurrency(lineItem.amount, lineItem.currency || 'USD')}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function ActivityCardView({ card, reportingCurrency }: { card: ActivityCard; reportingCurrency: string }) {
  const Icon = card.icon
  const tone = toneClasses[card.tone]

  return (
    <div className="rounded-xl border border-border bg-background/40 p-4">
      <div className="flex gap-4">
        <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', tone.iconBg)}>
          <Icon className={cn('h-4 w-4', tone.iconText)} />
        </div>
        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm font-semibold text-foreground">{card.title}</h4>
                {card.headline ? (
                  <Badge variant="secondary" className="max-w-full truncate text-xs">
                    {card.headline}
                  </Badge>
                ) : null}
              </div>
              <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                <span>{formatDate(card.occurredAt)}</span>
                {card.badge && card.badge !== card.headline ? (
                  <>
                    <span>•</span>
                    <span className="truncate">{card.badge}</span>
                  </>
                ) : null}
              </div>
            </div>
            {typeof card.amount === 'number' ? (
              <span className={cn('text-sm font-mono font-semibold whitespace-nowrap', tone.amount)}>
                {card.amount > 0 ? '+' : ''}{formatCurrency(card.amount, reportingCurrency)}
              </span>
            ) : null}
          </div>

          <div className="space-y-3 border-l border-border pl-4">
            {card.steps.map((step) => (
              <TimelineStep key={step.id} step={step} reportingCurrency={reportingCurrency} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export function CustomerActivityTimeline({
  invoices,
  charges,
  movements,
  subscriptions,
  reportingCurrency,
}: {
  invoices: CustomerInvoice[]
  charges: CustomerCharge[]
  movements: CustomerMrrMovement[]
  subscriptions: CustomerSubscription[]
  reportingCurrency: string
}) {
  const sections = useMemo(() => {
    const cards = buildActivityCards(invoices, charges, movements, subscriptions, reportingCurrency)
    return groupByMonth(cards)
  }, [invoices, charges, movements, subscriptions, reportingCurrency])

  if (sections.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        No activity recorded for this customer.
      </p>
    )
  }

  return (
    <div className="space-y-8">
      <div className="rounded-lg border border-border/60 bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
        Related subscription changes, invoices, and payments are grouped together so each activity reads as one billing story.
      </div>
      {sections.map((section) => (
        <section key={section.key} className="space-y-3">
          <div className="flex items-center gap-3">
            <h4 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              {section.label}
            </h4>
            <div className="h-px flex-1 bg-border" />
          </div>
          <div className="space-y-4">
            {section.items.map((card) => (
              <ActivityCardView key={card.id} card={card} reportingCurrency={reportingCurrency} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
