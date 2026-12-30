const count = value => Number.isSafeInteger(value) && value >= 0;
const validDate = value => typeof value === 'string' && value.trim().length > 0 && Number.isFinite(Date.parse(value));
const rows = values => Array.isArray(values) ? values.filter(row => count(row?.requests)) : [];
/** @param {unknown} value @returns {value is string} */
export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

const label = value => isNonEmptyString(value) ? value.trim() : '';

export function cleanUsage(value) {
  const daily = rows(value?.daily).filter(row => label(row.date) && Number.isFinite(Date.parse(row.date)));
  if (!count(value?.usedRequests) && !daily.length) return null;
  return {
    ...value,
    usedRequests: count(value.usedRequests) ? value.usedRequests : undefined,
    includedRequests: count(value.includedRequests) ? value.includedRequests : undefined,
    seatsUsed: count(value.seatsUsed) ? value.seatsUsed : undefined,
    seatsIncluded: count(value.seatsIncluded) ? value.seatsIncluded : undefined,
    periodStart: validDate(value.periodStart) ? value.periodStart : undefined,
    periodEnd: validDate(value.periodEnd) ? value.periodEnd : undefined,
    lastSyncedAt: validDate(value.lastSyncedAt) ? value.lastSyncedAt : undefined,
    daily,
    endpoints: rows(value.endpoints).filter(row => label(row.method) && label(row.path)),
  };
}

export function cleanSubscription(value) {
  if (!label(value?.planName)) return null;
  const card = value.paymentMethod;
  const rawCurrency = label(value.currency).toUpperCase();
  return {
    ...value,
    planName: label(value.planName),
    status: label(value.status) || 'Unknown',
    interval: label(value.interval) || '',
    priceCents: count(value.priceCents) ? value.priceCents : null,
    currency: /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : '',
    seats: count(value.seats) ? value.seats : null,
    renewsOn: validDate(value.renewsOn) ? value.renewsOn : null,
    periodEnd: validDate(value.periodEnd) ? value.periodEnd : null,
    canceledAt: validDate(value.canceledAt) ? value.canceledAt : null,
    paymentMethod: label(card?.brand) && /^\d{4}$/.test(String(card.last4))
      ? { brand: label(card.brand), last4: String(card.last4) }
      : null,
  };
}

// Keep successful panels during a partial outage. Never absorb authorization failures.
export async function optionalPanel(promise) {
  try {
    return await promise;
  } catch (error) {
    if ([401, 403].includes(error?.status) || error?.cancelled || error?.name === 'AbortError') throw error;
    return null;
  }
}
