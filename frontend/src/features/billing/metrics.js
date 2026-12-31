import { isValidIsoDate, safeSum } from '../../utils/format.js';
import { analyzeDailyRecords } from '../dashboard/analytics.js';
import { normalizeSubscriptionDto } from './billingContract.js';

export const ALLOWED_SYNC_STATUSES = Object.freeze([
  'pending',
  'syncing',
  'retrying',
  'failed',
  'synced',
  'error',
  'unknown',
]);
const ALLOWED_METRICS = Object.freeze(['api_requests']);
const MAX_DAILY_RECORDS = 400;
const MAX_ENDPOINT_RECORDS = 200;

const count = (value) => Number.isSafeInteger(value) && value >= 0;
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** @param {unknown} value @returns {value is string} */
export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

const label = (value) => (isNonEmptyString(value) ? value.trim() : '');

export function normalizeSyncStatus(rawStatus) {
  if (!isNonEmptyString(rawStatus)) return { status: 'unknown', invalid: false };
  const normalized = rawStatus.trim().toLowerCase();
  if (ALLOWED_SYNC_STATUSES.includes(normalized)) return { status: normalized, invalid: false };
  return { status: 'unknown', invalid: true };
}

function normalizeEndpoints(rawEndpoints) {
  const input = Array.isArray(rawEndpoints) ? rawEndpoints : [];
  const truncated = input.length > MAX_ENDPOINT_RECORDS;
  const bounded = truncated ? input.slice(0, MAX_ENDPOINT_RECORDS) : input;
  const byKey = new Map();
  const duplicateKeys = new Set();
  let invalidCount = 0;

  for (const item of bounded) {
    const method = label(item?.method).toUpperCase();
    const path = label(item?.path);
    if (!method || !path || !count(item?.requests)) {
      invalidCount += 1;
      continue;
    }
    const key = `${method} ${path}`;
    const existing = byKey.get(key);
    if (existing) {
      duplicateKeys.add(key);
      existing.requests = null;
      existing.ambiguous = true;
    } else {
      byKey.set(key, { method: method.slice(0, 16), path: path.slice(0, 160), requests: item.requests });
    }
  }

  return {
    endpoints: [...byKey.values()],
    duplicateKeys: [...duplicateKeys].sort(),
    invalidCount,
    truncated,
  };
}

/**
 * Strict allowlist normalizer for billing usage payloads.
 * - Drops unknown/raw Stripe fields instead of spreading input objects.
 * - Rejects impossible calendar dates and reversed billing periods.
 * - Preserves Day 4 quota distinction: 0 stays 0; missing/invalid/Infinity become undefined.
 * - Never silently sums duplicate date buckets or duplicate endpoint entries.
 * - Checks safe-integer overflow on returned daily totals.
 */
export function cleanUsage(value) {
  if (!isPlainObject(value)) return null;

  const rawDaily = Array.isArray(value.daily) ? value.daily : [];
  const dailyTruncated = rawDaily.length > MAX_DAILY_RECORDS;
  const boundedDaily = dailyTruncated ? rawDaily.slice(0, MAX_DAILY_RECORDS) : rawDaily;
  const dailyResult = analyzeDailyRecords(boundedDaily);
  const daily = dailyResult.records;

  const usedRequests = count(value.usedRequests) ? value.usedRequests : undefined;
  if (usedRequests === undefined && !daily.length) return null;

  const endpointResult = normalizeEndpoints(value.endpoints);
  const { status: syncStatus, invalid: invalidSyncStatus } = normalizeSyncStatus(value.syncStatus);
  const hasMetric = value.metric !== undefined && value.metric !== null;
  const validMetric = hasMetric && typeof value.metric === 'string' && ALLOWED_METRICS.includes(value.metric.trim());
  const invalidMetric = hasMetric && !validMetric;

  const rawStart = isValidIsoDate(value.periodStart) ? value.periodStart.trim() : undefined;
  const rawEnd = isValidIsoDate(value.periodEnd) ? value.periodEnd.trim() : undefined;
  const reversedPeriod = Boolean(rawStart && rawEnd && Date.parse(rawStart) > Date.parse(rawEnd));

  const lastSyncedAt = isValidIsoDate(value.lastSyncedAt) ? value.lastSyncedAt.trim() : undefined;
  const measuredCounts = daily.filter((row) => count(row.requests)).map((row) => row.requests);
  const dailyTotal = measuredCounts.length ? safeSum(measuredCounts) : null;
  const dailyOverflow = measuredCounts.length > 0 && dailyTotal === null;

  return {
    ...(validMetric ? { metric: value.metric.trim() } : {}),
    usedRequests,
    includedRequests: count(value.includedRequests) ? value.includedRequests : undefined,
    seatsUsed: count(value.seatsUsed) ? value.seatsUsed : undefined,
    seatsIncluded: count(value.seatsIncluded) ? value.seatsIncluded : undefined,
    periodStart: reversedPeriod ? undefined : rawStart,
    periodEnd: reversedPeriod ? undefined : rawEnd,
    lastSyncedAt,
    syncStatus,
    daily,
    endpoints: endpointResult.endpoints,
    dataQuality: {
      duplicateDailyDates: dailyResult.duplicateDates,
      duplicateEndpoints: endpointResult.duplicateKeys,
      invalidDailyCount: dailyResult.invalidCount,
      invalidEndpointCount: endpointResult.invalidCount,
      dailyTruncated,
      endpointsTruncated: endpointResult.truncated,
      reversedPeriod,
      invalidSyncStatus,
      invalidMetric,
      dailyOverflow,
      dailyTotal,
    },
  };
}

/**
 * Strict allowlist subscription cleaner unified with `normalizeSubscriptionDto`.
 * Drops raw Stripe/unknown properties instead of spreading input objects.
 */
export function cleanSubscription(value) {
  try {
    const normalized = normalizeSubscriptionDto(value);
    return {
      ...(normalized.id ? { id: normalized.id } : {}),
      ...(normalized.tier ? { tier: normalized.tier } : {}),
      planName: normalized.planName,
      status: normalized.status,
      interval: normalized.interval || '',
      intervalCount: normalized.intervalCount,
      metered: normalized.metered,
      cancelAtPeriodEnd: normalized.cancelAtPeriodEnd,
      priceCents: normalized.priceCents,
      currency: normalized.currency || '',
      seats: normalized.seats,
      renewsOn: normalized.renewsOn,
      periodStart: normalized.periodStart,
      periodEnd: normalized.periodEnd,
      canceledAt: normalized.canceledAt,
      paymentMethod: normalized.paymentMethod,
    };
  } catch {
    return null;
  }
}

// Keep successful panels during a partial outage. Never absorb authorization failures or aborts.
export async function optionalPanel(promise) {
  try {
    return await promise;
  } catch (error) {
    if (
      [401, 403].includes(error?.status) ||
      error?.isCancelled ||
      error?.cancelled ||
      error?.code === 'CANCELLED' ||
      error?.name === 'AbortError'
    ) {
      throw error;
    }
    return null;
  }
}
