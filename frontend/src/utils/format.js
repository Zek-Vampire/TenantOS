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

/**
 * Format integer currency minor units using Intl's fraction-digit metadata so
 * zero-decimal currencies (e.g. JPY, KRW) are never mispriced by dividing by 100.
 */
export function formatMinorUnits(amount, currency = 'USD', locale = 'en-US', { allowNegative = false } = {}) {
  if (!Number.isSafeInteger(amount) || (!allowNegative && amount < 0) || !/^[A-Z]{3}$/.test(currency)) {
    return '—';
  }
  try {
    const fmt = formatter('NumberFormat', locale, { style: 'currency', currency });
    const digits = fmt.resolvedOptions().maximumFractionDigits ?? 2;
    const divisor = 10 ** digits;
    return fmt.format(amount / divisor);
  } catch {
    return '—';
  }
}

export function formatCurrency(cents, currency = 'USD', locale = 'en-US') {
  return formatMinorUnits(cents, currency, locale, { allowNegative: false });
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

const CALENDAR_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Strict YYYY-MM-DD check that rejects rolled-over impossible dates (e.g. 2026-02-31). */
export function isValidCalendarDay(value) {
  if (typeof value !== 'string') return false;
  const match = CALENDAR_DAY_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** Strict ISO date or ISO-8601 datetime validator rejecting impossible calendar dates. */
export function isValidIsoDate(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (isValidCalendarDay(trimmed)) return true;
  const match = ISO_DATETIME_RE.exec(trimmed);
  if (!match) return false;
  if (!isValidCalendarDay(`${match[1]}-${match[2]}-${match[3]}`)) return false;
  return Number.isFinite(Date.parse(trimmed));
}

/** Sum non-negative safe integers without silent precision loss; returns null on overflow. */
export function safeSum(values) {
  if (!Array.isArray(values)) return null;
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    if (value > Number.MAX_SAFE_INTEGER - total) return null;
    total += value;
  }
  return total;
}
