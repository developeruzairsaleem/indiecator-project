export const ECB_SUPPORTED_CURRENCIES = [
  'EUR',
  'AUD',
  'BRL',
  'CAD',
  'CHF',
  'CNY',
  'CZK',
  'DKK',
  'GBP',
  'HKD',
  'HUF',
  'IDR',
  'ILS',
  'INR',
  'ISK',
  'JPY',
  'KRW',
  'MXN',
  'MYR',
  'NOK',
  'NZD',
  'PHP',
  'PLN',
  'RON',
  'SEK',
  'SGD',
  'THB',
  'TRY',
  'USD',
  'ZAR',
] as const

export function isEcbSupportedCurrency(currency: string | null | undefined): boolean {
  if (!currency) return false
  return ECB_SUPPORTED_CURRENCIES.includes(currency.trim().toUpperCase() as (typeof ECB_SUPPORTED_CURRENCIES)[number])
}
