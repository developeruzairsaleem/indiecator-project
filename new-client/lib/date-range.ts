import { formatUtcDate } from '@/lib/date-format'

export type PresetPeriod = '7d' | '30d' | '90d' | '1y' | 'all'
export type TimePeriod = PresetPeriod | 'custom'

export interface MetricsDateRange {
  period: TimePeriod
  startDate: string | null
  endDate: string | null
}

export interface MetricsDateQuery {
  period?: TimePeriod
  startDate?: string | null
  endDate?: string | null
}

export type MetricsDateInput = PresetPeriod | MetricsDateQuery | MetricsDateRange

export const PRESET_PERIODS: Array<{ value: PresetPeriod; label: string }> = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: '1y', label: 'Last year' },
  { value: 'all', label: 'All time' },
]

function capitalize(value: string): string {
  if (!value) return value
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function toUtcDateOnly(value: Date): string {
  return value.toISOString().split('T')[0]
}

function subtractUtcDays(date: Date, days: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - days))
}

export function createPresetDateRange(period: PresetPeriod = '30d'): MetricsDateRange {
  return {
    period,
    startDate: null,
    endDate: null,
  }
}

export function createCustomDateRange(startDate: string, endDate: string): MetricsDateRange {
  return {
    period: 'custom',
    startDate,
    endDate,
  }
}

export function isCustomDateRange(range: MetricsDateRange | null | undefined): boolean {
  return Boolean(range?.period === 'custom' && range.startDate && range.endDate)
}

export function toMetricsDateQuery(range: MetricsDateRange): MetricsDateQuery {
  if (isCustomDateRange(range)) {
    return {
      startDate: range.startDate,
      endDate: range.endDate,
    }
  }

  return {
    period: range.period === 'custom' ? '30d' : range.period,
  }
}

export function getPresetDateBounds(period: PresetPeriod, referenceDate: Date = new Date()): {
  startDate: string | null
  endDate: string | null
} {
  const endDate = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate()
    )
  )

  switch (period) {
    case '7d':
      return {
        startDate: toUtcDateOnly(subtractUtcDays(endDate, 7)),
        endDate: toUtcDateOnly(endDate),
      }
    case '30d':
      return {
        startDate: toUtcDateOnly(subtractUtcDays(endDate, 30)),
        endDate: toUtcDateOnly(endDate),
      }
    case '90d':
      return {
        startDate: toUtcDateOnly(subtractUtcDays(endDate, 90)),
        endDate: toUtcDateOnly(endDate),
      }
    case '1y':
      return {
        startDate: toUtcDateOnly(subtractUtcDays(endDate, 365)),
        endDate: toUtcDateOnly(endDate),
      }
    case 'all':
    default:
      return {
        startDate: null,
        endDate: toUtcDateOnly(endDate),
      }
  }
}

export function formatDateRangeLabel(
  range: MetricsDateRange,
  options: { lowercase?: boolean } = {}
): string {
  const { lowercase = false } = options

  if (isCustomDateRange(range)) {
    const start = formatUtcDate(range.startDate)
    const end = formatUtcDate(range.endDate)
    if (range.startDate === range.endDate) {
      return start
    }
    return `${start} - ${end}`
  }

  const preset = PRESET_PERIODS.find((item) => item.value === range.period)
  const label = preset?.label || 'Selected range'
  return lowercase ? label.toLowerCase() : label
}

export function formatDateRangeSentence(range: MetricsDateRange): string {
  if (isCustomDateRange(range)) {
    const start = formatUtcDate(range.startDate)
    const end = formatUtcDate(range.endDate)
    if (range.startDate === range.endDate) {
      return `on ${start}`
    }
    return `from ${start} to ${end}`
  }

  return formatDateRangeLabel(range, { lowercase: true })
}

export function formatDateRangeButtonLabel(range: MetricsDateRange): string {
  if (isCustomDateRange(range)) {
    return formatDateRangeLabel(range)
  }

  const label = formatDateRangeLabel(range, { lowercase: false })
  return capitalize(label)
}
