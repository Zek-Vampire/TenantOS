'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./fixtures/billing');
const { createBilling } = require('../src/modules/billing');

const failed = { code: 'BILLING_UNAVAILABLE' };
async function ready() {
  const f = fixture();
  await f.api.subscribe(f.actor);
  return f;
}

test('authenticated allowlisted completions count once, grouped by UTC day and route template', async () => {
  const f = await ready();
  assert.equal((await f.api.getUsage(f.actor)).usedRequests, 0);
  assert.deepEqual(await f.record('one', { completedAt: f.start * 1000 }), { recorded: true, duplicate: false });
  assert.equal((await f.record('one', { completedAt: f.start * 1000 })).duplicate, true);
  await f.record('two', { path: '/api/v1/users', method: 'POST' });
  await f.record('three');
  const result = await f.api.getUsage(f.actor);
  assert.equal(result.usedRequests, 3);
  assert.deepEqual(result.daily, [{ date: '2026-02-01', requests: 1 }, { date: '2026-02-04', requests: 2 }]);
  assert.deepEqual(result.endpoints[0], { method: 'GET', path: '/api/v1/projects/:id', requests: 2 });
  assert.equal(f.rows[0].metric, 'api_requests');
  assert.equal(f.rows[0].tenantId, 'acme');
  assert.equal(f.rows[0].start, f.start);
  assert.equal(f.rows[0].end, f.end);
});

test('rejects unauthenticated scope, spoofed quantities, cross-tenant events and unbillable completions', async () => {
  const f = await ready();
  const { recordApiUsage } = f.runtime.services;
  await assert.rejects(recordApiUsage('acme', null, {}), { code: 'BILLING_FORBIDDEN' });
  await assert.rejects(recordApiUsage('other', { ...f.actor.principal, sessionId: 's' }, {}), { code: 'BILLING_FORBIDDEN' });
  for (const extra of [{ quantity: 40 }, { tenantId: 'other' }, { completedAt: f.clock.value + 1 }]) {
    await assert.rejects(f.record('one', extra), { code: 'BILLING_INVALID_INPUT' });
  }
  for (const patch of [{ kind: 'internal' }, { status: 401 }, { method: 'OPTIONS' },
    ...['health', 'webhooks/stripe', 'assets', 'billing/usage', 'jobs', 'auth/login', 'users?secret'].map(path =>
      ({ path: '/api/v1/' + path }))]) assert.deepEqual(await f.record('one', patch), { recorded: false });
  assert.equal(f.rows.length, 0);
  await f.record();
  f.rows[0].tenantId = 'other';
  await assert.rejects(f.api.getUsage(f.actor), failed);
  assert.equal((await f.runtime.runOnce()).failed, 1);
  assert.equal(f.accepted.size, 0);
});

test('period is half-open and aggregate overflow fails without rounding', async () => {
  const f = await ready();
  f.clock.value = f.end * 1000;
  await assert.rejects(f.record('early', { completedAt: f.start * 1000 - 1 }), { code: 'BILLING_CONFLICT' });
  await assert.rejects(f.record('late'), { code: 'BILLING_CONFLICT' });
  await f.record('last', { completedAt: f.clock.value - 1 });
  f.rows[0].quantity = Number.MAX_SAFE_INTEGER;
  assert.equal((await f.api.getUsage(f.actor)).usedRequests, Number.MAX_SAFE_INTEGER);
  await f.record('extra', { completedAt: f.clock.value - 2 });
  await assert.rejects(f.api.getUsage(f.actor), failed);
});

test('a database outage is visible and unrecorded usage never reaches Stripe', async () => {
  const f = await ready();
  f.repo.record = () => { throw Error('private URI'); };
  await assert.rejects(f.record(), e => e.code === failed.code && !JSON.stringify(e).includes('private'));
  assert.equal((await f.runtime.runOnce()).idle, 1);
  assert.equal(f.accepted.size, 0);
});

test('independent workers compete for one durable claim and preserve the original event time', async () => {
  const f = await ready();
  await f.record();
  await f.record('two');
  const second = createBilling(f.dependencies);
  const totals = await Promise.all([f.runtime.runOnce(), second.runOnce()]);
  assert.equal(totals.reduce((n, row) => n + row.synced, 0), 1);
  assert.equal(f.accepted.size, 1);
  const event = [...f.accepted.values()][0];
  assert.deepEqual(event.payload, { customer: 'cus_test', units: '2' });
  assert.equal(event.timestamp, Math.floor(f.clock.value / 1000));
  assert.equal(f.batches[0].syncedAt, f.clock.value);
  assert.equal((await f.api.reportUsage(f.actor)).status, 'idle');
  assert.equal(f.accepted.size, 1);
});

test('timeout after acceptance and a later request preserve the first immutable batch on retry', async () => {
  const f = await ready();
  await f.record();
  const send = f.stripe.billing.meterEvents.create;
  f.stripe.billing.meterEvents.create = (...args) => {
    send(...args);
    throw Object.assign(Error('uncertain'), { type: 'StripeConnectionError' });
  };
  assert.equal((await f.runtime.runOnce()).retrying, 1);
  assert.equal(f.batches[0].reason, 'network');
  assert.equal((await f.runtime.runOnce()).idle, 1);
  await f.record('late');
  f.clock.value = f.batches[0].nextRetryAt;
  f.stripe.billing.meterEvents.create = send;
  assert.equal((await createBilling(f.dependencies).runOnce()).synced, 1);
  const calls = f.calls.filter(c => c.kind === 'meter');
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(f.accepted.size, 1);
  assert.equal((await f.runtime.runOnce()).synced, 1);
  assert.equal(f.accepted.size, 2);
});

test('lost database acknowledgement is recovered after lease expiry with the same key', async () => {
  const f = await ready();
  await f.record();
  const complete = f.repo.complete;
  f.repo.complete = () => { throw Error('database offline'); };
  assert.equal((await f.runtime.runOnce()).unavailable, 1);
  const old = structuredClone(f.batches[0]);
  f.repo.complete = complete;
  const restarted = createBilling(f.dependencies);
  assert.equal((await restarted.runOnce()).idle, 1);
  f.clock.value = old.leaseUntil;
  assert.equal((await restarted.runOnce()).synced, 1);
  assert.equal(f.accepted.size, 1);
  assert.equal(f.batches[0].attempt, 2);
  assert.notEqual(f.batches[0].token, old.token);
  assert.equal(complete(old), false);
});

test('rate limiting and temporary server failures back off then stop at the attempt cap', async () => {
  const f = await ready();
  await f.record();
  let attempts = 0;
  f.stripe.billing.meterEvents.create = () => {
    throw Object.assign(Error('secret'), { statusCode: ++attempts === 1 ? 429 : 503 });
  };
  for (let n = 1; n <= 8; n++) {
    await f.runtime.runOnce();
    const batch = f.batches[0];
    assert.equal(batch.attempt, n);
    assert.equal(batch.reason, n === 1 ? 'rate_limit' : 'temporary');
    if (n < 8) {
      assert.equal(batch.nextRetryAt - f.clock.value, 1000 * 2 ** (n - 1));
      f.clock.value = batch.nextRetryAt;
    }
  }
  assert.equal(f.batches[0].status, 'failed');
  assert.equal((await f.runtime.runOnce()).idle, 1);
});

test('permanent Stripe errors and foreign mappings never retry automatically', async () => {
  for (const change of [
    f => { f.customer.metadata.tenantId = 'other'; },
    f => { f.sub.customer = 'cus_other'; },
    f => { f.account.customerId = 'cus_foreign'; },
    f => { f.stripe.billing.meterEvents.create = () => { throw Object.assign(Error('private'), { statusCode: 400 }); }; },
  ]) {
    const f = await ready();
    await f.record();
    change(f);
    assert.equal((await f.runtime.runOnce()).failed, 1);
    assert.equal(f.accepted.size, 0);
    assert.equal((await f.runtime.runOnce()).idle, 1);
    assert.doesNotMatch(JSON.stringify(f.batches), /private/);
  }
});

test('uncertain deliveries are quarantined before Stripe deduplication expires', async () => {
  const f = await ready();
  await f.record();
  f.repo.complete = () => false;
  await f.runtime.runOnce();
  f.clock.value += 23 * 3600000;
  assert.equal((await f.runtime.runOnce()).failed, 1);
  assert.equal(f.batches[0].reason, 'reconcile');
  assert.equal(f.calls.filter(c => c.kind === 'meter').length, 1);
});

test('an interval processes usage without HTTP and shutdown stops future cycles', async t => {
  const f = await ready();
  await f.record();
  t.mock.timers.enable({ apis: ['setInterval'] });
  f.runtime.start();
  t.mock.timers.tick(f.config.intervalMs);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.accepted.size, 1);
  await f.runtime.stop();
  await assert.rejects(f.runtime.runOnce(), failed);
  t.mock.timers.tick(f.config.intervalMs);
  assert.equal(f.accepted.size, 1);
});

test('period history prevents a consistent but incorrectly grouped batch from reaching Stripe', async () => {
  const f = await ready();
  await f.record();
  f.rows[0].start++;
  assert.equal((await f.runtime.runOnce()).failed, 1);
  assert.equal(f.accepted.size, 0);
});

test('temporary storage failure during preflight reuses the same claim after backoff', async () => {
  const f = await ready();
  await f.record();
  const lookup = f.repo.periodAt;
  f.repo.periodAt = () => { throw Error('database unavailable'); };
  assert.equal((await f.runtime.runOnce()).retrying, 1);
  f.repo.periodAt = lookup;
  f.clock.value = f.batches[0].nextRetryAt;
  assert.equal((await f.runtime.runOnce()).synced, 1);
  assert.equal(f.batches.length, 1);
});

test('two active tenants cannot exchange principals, repositories or reporting scopes', async () => {
  const a = await ready();
  const b = fixture('other');
  b.customer.id = b.sub.customer = 'cus_other';
  await b.api.subscribe(b.actor);
  await b.record();
  const runtime = createBilling({ ...a.dependencies, store: { ...a.dependencies.store,
    forTenant: ({ tenantId }) => tenantId === 'other' ? b.repo : a.repo } });
  const other = runtime.services.billingService('other');
  assert.equal((await other.getUsage(b.actor)).usedRequests, 1);
  assert.equal((await a.api.getUsage(a.actor)).usedRequests, 0);
  for (const name of ['getUsage', 'reportUsage', 'listInvoices']) {
    await assert.rejects(other[name](a.actor), { code: 'BILLING_FORBIDDEN' });
  }
  assert.equal(b.batches.length, 0);
  const inactive = createBilling({ ...a.dependencies, resolveTenant: id => ({ id, status: 'inactive' }) });
  await assert.rejects(inactive.services.billingService('acme').getUsage(a.actor), { code: 'BILLING_FORBIDDEN' });
});

test('a new period is refreshed on dashboard reads even before webhook delivery', async () => {
  const f = await ready();
  f.clock.value = f.end * 1000;
  f.sub.items.data[0].current_period_start = f.end;
  f.sub.items.data[0].current_period_end = f.end + 86400;
  const result = await f.api.getUsage(f.actor);
  assert.equal(result.periodStart, new Date(f.clock.value).toISOString());
  assert.equal(f.account.subscription.start, f.end);
});

test('conflicting replays retain the original source event and surface the storage error', async () => {
  const f = await ready();
  await f.record();
  await assert.rejects(f.record('one', { method: 'POST' }), failed);
  assert.equal(f.rows.length, 1);
  assert.equal(f.rows[0].method, 'GET');
});

test('a changed meter payload mapping is quarantined before any outbound submission', async () => {
  const f = await ready();
  await f.record();
  f.meter.value_settings.event_payload_key = 'different';
  assert.equal((await f.runtime.runOnce()).failed, 1);
  assert.equal(f.accepted.size, 0);
});
