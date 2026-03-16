"use strict";

const { normalizeCurrency } = require("./currency");

function extractStripeChargeAmounts(charge) {
  const balanceTransaction =
    charge?.balance_transaction &&
    typeof charge.balance_transaction === "object"
      ? charge.balance_transaction
      : null;

  const presentmentCurrency = normalizeCurrency(charge?.currency, "USD");
  const settlementCurrency = balanceTransaction?.currency
    ? normalizeCurrency(balanceTransaction.currency)
    : presentmentCurrency;

  const grossAmount = Number(charge?.amount || 0);
  const fee = Number(balanceTransaction?.fee || 0);
  const netAmount = Number(balanceTransaction?.net ?? grossAmount - fee);

  const settlementGrossAmount = balanceTransaction
    ? Number(balanceTransaction.amount ?? grossAmount)
    : grossAmount;
  const settlementFee = balanceTransaction ? Number(balanceTransaction.fee || 0) : fee;
  const settlementNetAmount = balanceTransaction
    ? Number(balanceTransaction.net ?? settlementGrossAmount - settlementFee)
    : netAmount;

  return {
    grossAmount,
    fee,
    netAmount,
    presentmentCurrency,
    settlementCurrency,
    settlementGrossAmount,
    settlementFee,
    settlementNetAmount,
    settlementExchangeRate:
      balanceTransaction?.exchange_rate != null
        ? Number(balanceTransaction.exchange_rate)
        : null,
  };
}

module.exports = {
  extractStripeChargeAmounts,
};
