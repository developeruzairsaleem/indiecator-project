"use strict";

function normalizeCurrency(currency, fallback = "USD") {
  if (!currency || typeof currency !== "string") {
    return fallback;
  }
  return currency.trim().toUpperCase();
}

function getCurrencyFractionDigits(currency) {
  const normalized = normalizeCurrency(currency);
  try {
    const formatter = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: normalized,
    });
    return formatter.resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

function getCurrencyMinorUnitDivisor(currency) {
  return Math.pow(10, getCurrencyFractionDigits(currency));
}

function minorToMajor(amountMinor, currency) {
  const divisor = getCurrencyMinorUnitDivisor(currency);
  return Number(amountMinor || 0) / divisor;
}

function majorToMinor(amountMajor, currency) {
  const divisor = getCurrencyMinorUnitDivisor(currency);
  return Math.round(Number(amountMajor || 0) * divisor);
}

module.exports = {
  normalizeCurrency,
  getCurrencyFractionDigits,
  getCurrencyMinorUnitDivisor,
  minorToMajor,
  majorToMinor,
};
