const count = value => Number.isSafeInteger(value) && value >= 0;
const rows = values => Array.isArray(values) ? values.filter(row => count(row?.requests)) : [];
const label = value => typeof value === 'string' && value.trim();

export function cleanUsage(value) {
  if (!value || (!count(value.usedRequests) && !rows(value.daily).length)) return null;
  return {
    ...value,
    usedRequests: count(value.usedRequests) ? value.usedRequests : undefined,
    includedRequests: count(value.includedRequests) ? value.includedRequests : undefined,
    daily: rows(value.daily).filter(row => label(row.date) && Number.isFinite(Date.parse(row.date))),
    endpoints: rows(value.endpoints).filter(row => label(row.method) && label(row.path)),
  };
}

export function cleanSubscription(value) {
  if (!label(value?.planName)) return null;
  const card = value.paymentMethod;
  return {
    ...value,
    status: label(value.status) || 'Unknown',
    interval: label(value.interval) || '',
    paymentMethod: label(card?.brand) && /^\d{4}$/.test(String(card.last4)) ? card : null,
  };
}

// Keep successful panels during a partial outage. Never absorb authorization failures.
export async function optionalPanel(promise) {
  try {
    return await promise;
  } catch (error) {
    if ([401, 403].includes(error.status) || error.cancelled) throw error;
    return null;
  }
}
