export function normalizeCurrency(currency?: string | null): string {
  return (currency || 'USD').toUpperCase()
}

export function getActiveReportingCurrency(fallback: string = 'USD'): string {
  if (typeof document === 'undefined') {
    return normalizeCurrency(fallback)
  }

  return normalizeCurrency(document.documentElement.dataset.reportingCurrency || fallback)
}

export function formatMinorCurrency(amount: number, currency?: string | null): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: normalizeCurrency(currency),
  }).format(amount / 10 ** getCurrencyFractionDigits(currency))
}

export function formatMinorCurrencyCompact(amount: number, currency?: string | null): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: normalizeCurrency(currency),
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(amount / 10 ** getCurrencyFractionDigits(currency))
}

export function formatMinorCurrencyAuto(amount: number): string {
  return formatMinorCurrency(amount, getActiveReportingCurrency())
}

export function formatMinorCurrencyCompactAuto(amount: number): string {
  return formatMinorCurrencyCompact(amount, getActiveReportingCurrency())
}

export function getCurrencyFractionDigits(currency?: string | null): number {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: normalizeCurrency(currency),
    }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}
