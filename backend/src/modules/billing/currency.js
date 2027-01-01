'use strict';

// Technical scope from the M2 fixtures and M3 Day 6 monetary examples.
// Stripe presentment units only. No fallback or browser-derived exponent.
const exponents = Object.freeze({ USD: 2, INR: 2, JPY: 0 });

function getBillingCurrencyExponent(code) {
  if (typeof code !== 'string' || !/^(?:[A-Z]{3}|[a-z]{3})$/.test(code)) return undefined;
  return exponents[code.toUpperCase()];
}

// Stripe raw responses must use lowercase. Public DTOs use uppercase.
function stripeCurrency(code) {
  if (getBillingCurrencyExponent(code) === undefined || code !== code.toLowerCase()) return null;
  return code.toUpperCase();
}

const isUnitAmount = amount => amount === null || (Number.isSafeInteger(amount) && amount >= 0);
const isInvoiceAmount = amount => Number.isSafeInteger(amount);

module.exports = { getBillingCurrencyExponent, stripeCurrency, isUnitAmount, isInvoiceAmount };
