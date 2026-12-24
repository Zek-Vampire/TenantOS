// Keep the product's English defaults. Cache formatters only, never the values they format.
const cache = new Map();
function formatter(kind, locale, options) {
  const key = JSON.stringify([kind, locale, options]);
  if (!cache.has(key)) {
    const instance = new Intl[kind](locale, options);
    if (cache.size >= 32) cache.delete(cache.keys().next().value);
    cache.set(key, instance);
  }
  return cache.get(key);
}

export function formatMemberCount(value, locale = 'en-US', labels = { one: 'member', other: 'members' }) {
  const form = formatter('PluralRules', locale).select(value);
  return [formatNumber(value, locale), labels[form] ?? labels.other].join(' ');
}

export function formatNumber(value, locale = 'en-US') {
  if (!Number.isFinite(value) || value < 0) return '—';
  return formatter('NumberFormat', locale).format(Number(value));
}

export function formatCurrency(cents, currency = 'USD', locale = 'en-US') {
  if (!Number.isFinite(cents) || cents < 0 || !/^[A-Z]{3}$/.test(currency)) return '—';
  return formatter('NumberFormat', locale, { style: 'currency', currency }).format(cents / 100);
}

/** A date-only string (YYYY-MM-DD) is read in local time, so the day never shifts. */
function toDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00`);
  return new Date(value);
}

export function formatDate(value, options = { year: 'numeric', month: 'short', day: 'numeric' }, locale = 'en-US') {
  if (!value) return '—';
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  return formatter('DateTimeFormat', locale, options).format(date);
}

export function percent(used, limit) {
  if (!Number.isFinite(used) || used < 0 || !Number.isFinite(limit) || limit <= 0) return null;
  return Math.min(100, Math.round((used / limit) * 100));
}
