'use strict';

const { hasFields } = require('../auth/validation');
const { fail } = require('./stripe');
const { iso } = require('./accounts');

const metric = 'api_requests';
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value);
const method = value => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(value);
const route = value => typeof value === 'string' && /^\/api\/v1\/[A-Za-z0-9_:/-]{1,200}$/.test(value) &&
  !/\/(health|ready|webhooks?|static|assets|internal|jobs|billing|auth)(\/|$)/i.test(value);

function period(sub) {
  if (!sub?.meter?.id || !sub.itemId || !sub.id || !Number.isSafeInteger(sub.start) ||
      !Number.isSafeInteger(sub.end) || sub.start <= 0 || sub.start >= sub.end) fail('BILLING_CONFLICT');
  return { subscriptionId: sub.id, itemId: sub.itemId, meterId: sub.meter.id, start: sub.start, end: sub.end };
}

function aggregate(events, tenantId, span) {
  const days = new Map();
  const endpoints = new Map();
  const ids = new Set();
  let total = 0;
  let timestamp = 0;
  if (!Array.isArray(events)) fail();
  for (const event of events) {
    if (event?.tenantId !== tenantId || event.metric !== metric || !validId(event.id) || ids.has(event.id) ||
        !Number.isSafeInteger(event.quantity) || event.quantity < 1 || !Number.isSafeInteger(event.at) ||
        event.at < span.start || event.at >= span.end ||
        Object.keys(span).some(k => event[k] !== span[k])) fail();
    ids.add(event.id);
    total += event.quantity;
    if (!Number.isSafeInteger(total)) fail();
    timestamp = Math.max(timestamp, event.at);
    const date = iso(event.at).slice(0, 10);
    days.set(date, (days.get(date) || 0) + event.quantity);
    if (event.path != null || event.method != null) {
      if (!route(event.path) || !method(event.method)) fail();
      const label = event.method + ' ' + event.path;
      const row = endpoints.get(label) || { method: event.method, path: event.path, requests: 0 };
      row.requests += event.quantity;
      endpoints.set(label, row);
    }
  }
  return { total, timestamp, daily: [...days.keys()].sort().map(date => ({ date, requests: days.get(date) })),
    endpoints: [...endpoints.values()].sort((a, b) => b.requests - a.requests) };
}

// Server completion hook only. Never use a request body as this input.
async function record(repo, tenantId, input, now) {
  if (!hasFields(input, ['kind', 'requestId', 'completedAt', 'status', 'method', 'path'], [], true) ||
      !validId(input.requestId) || !Number.isSafeInteger(input.completedAt) ||
      input.completedAt <= 0 || input.completedAt > now()) fail('BILLING_INVALID_INPUT');
  if (input.kind !== 'billable-api' || !Number.isInteger(input.status) || input.status < 200 ||
      input.status >= 300 || !method(input.method) || !route(input.path)) return { recorded: false };
  const at = Math.floor(input.completedAt / 1000);
  const binding = await repo.periodAt({ tenantId, at });
  if (binding?.tenantId !== tenantId || !['active', 'trialing'].includes(binding.subscription?.status)) {
    fail('BILLING_CONFLICT');
  }
  const span = period(binding.subscription);
  if (at < span.start || at >= span.end) fail('BILLING_CONFLICT');
  const result = await repo.record({ tenantId, ...span, id: input.requestId, at, metric, quantity: 1,
    method: input.method, path: input.path });
  if (result?.tenantId !== tenantId || result.id !== input.requestId || typeof result.duplicate !== 'boolean') fail();
  return { recorded: true, duplicate: result.duplicate };
}

async function usage(repo, tenantId, account) {
  if (!account.subscription) fail('BILLING_NOT_FOUND');
  const span = period(account.subscription);
  const result = await repo.usage({ tenantId, metric, ...span });
  if (result?.tenantId !== tenantId || !['pending', 'syncing', 'synced', 'failed', 'retrying'].includes(result.syncStatus)) fail();
  const { total, daily, endpoints } = aggregate(result.events, tenantId, span);
  return { metric, periodStart: iso(span.start), periodEnd: iso(span.end), usedRequests: total,
    daily, endpoints, syncStatus: result.syncStatus,
    lastSyncedAt: result.lastSyncedAt == null ? null : new Date(result.lastSyncedAt).toISOString() };
}

module.exports = { period, record, usage, aggregate, validId, metric };
