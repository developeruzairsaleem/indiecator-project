type DateInput = string | Date | null | undefined

const UTC_TIMEZONE = 'UTC'

function toDate(value: DateInput): Date | null {
  if (!value) return null
  const date = value instanceof Date ? new Date(value) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatUtcDate(
  value: DateInput,
  options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }
): string {
  const date = toDate(value)
  if (!date) return '—'

  return new Intl.DateTimeFormat('en-US', {
    ...options,
    timeZone: UTC_TIMEZONE,
  }).format(date)
}

export function formatUtcMonth(value: DateInput): string {
  const date = toDate(value)
  if (!date) return '—'

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: UTC_TIMEZONE,
  }).format(date).toUpperCase()
}
