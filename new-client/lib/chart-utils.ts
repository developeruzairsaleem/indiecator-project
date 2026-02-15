export type TimeGranularity = 'days' | 'weeks' | 'months'

/**
 * Get the Monday-start week bucket key for a UTC date.
 * Returns an ISO date string (YYYY-MM-DD) for the Monday of that week.
 */
export function getWeekStart(date: Date): string {
  const d = new Date(date)
  const day = d.getUTCDay()
  const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1)
  d.setUTCDate(diff)
  return d.toISOString().split('T')[0]
}

/**
 * Get the first day of the month bucket key for a UTC date.
 * Returns an ISO date string (YYYY-MM-DD) like "2025-11-01".
 */
export function getMonthStart(date: Date): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${year}-${month}-01`
}

/**
 * Get a month key like "2025-11" from a UTC date (for Map-based bucketing).
 */
export function getMonthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * Format a date string for X-axis tick labels.
 * Uses timeZone: 'UTC' to prevent local-timezone display shifts.
 */
export function formatDate(dateStr: string, granularity: TimeGranularity): string {
  const date = new Date(dateStr)
  switch (granularity) {
    case 'months':
      return date.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' })
    case 'weeks':
      return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    default:
      return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  }
}

/**
 * Format a date string for tooltip / detail popup period labels.
 * Uses timeZone: 'UTC' to prevent local-timezone display shifts.
 */
export function formatFullDate(dateStr: string, granularity: TimeGranularity): string {
  const date = new Date(dateStr)
  switch (granularity) {
    case 'months':
      return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    case 'weeks':
      const weekEnd = new Date(date)
      weekEnd.setUTCDate(weekEnd.getUTCDate() + 6)
      return `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} - ${weekEnd.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`
    default:
      return date.toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      })
  }
}

/**
 * Format a date string as an abbreviated month label (e.g. "NOV '25").
 * Uses timeZone: 'UTC'.
 */
export function formatMonth(dateStr: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }).toUpperCase()
}

/**
 * Format a date string as a full month label (e.g. "November 2025").
 * Uses timeZone: 'UTC'.
 */
export function formatFullMonth(dateStr: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}
