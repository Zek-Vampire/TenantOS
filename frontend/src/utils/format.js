export function formatNumber(value) {
  if (!Number.isFinite(value) || value < 0) return '—';
  return new Intl.NumberFormat('en-US').format(Number(value));
}

export function formatCurrency(cents, currency = 'USD') {
  if (!Number.isFinite(cents) || cents < 0 || !/^[A-Z]{3}$/.test(currency)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}

/** A date-only string (YYYY-MM-DD) is read in local time, so the day never shifts. */
function toDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00`);
  return new Date(value);
}

export function formatDate(value, options = { year: 'numeric', month: 'short', day: 'numeric' }) {
  if (!value) return '—';
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', options).format(date);
}

export function percent(used, limit) {
  if (!Number.isFinite(used) || used < 0 || !Number.isFinite(limit) || limit <= 0) return null;
  return Math.min(100, Math.round((used / limit) * 100));
}
