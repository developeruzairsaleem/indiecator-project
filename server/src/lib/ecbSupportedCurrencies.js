"use strict";

const ECB_SUPPORTED_CURRENCIES = Object.freeze([
  "EUR",
  "AUD",
  "BRL",
  "CAD",
  "CHF",
  "CNY",
  "CZK",
  "DKK",
  "GBP",
  "HKD",
  "HUF",
  "IDR",
  "ILS",
  "INR",
  "ISK",
  "JPY",
  "KRW",
  "MXN",
  "MYR",
  "NOK",
  "NZD",
  "PHP",
  "PLN",
  "RON",
  "SEK",
  "SGD",
  "THB",
  "TRY",
  "USD",
  "ZAR",
]);

function isEcbSupportedCurrency(currency) {
  if (!currency || typeof currency !== "string") return false;
  return ECB_SUPPORTED_CURRENCIES.includes(currency.trim().toUpperCase());
}

module.exports = {
  ECB_SUPPORTED_CURRENCIES,
  isEcbSupportedCurrency,
};
