'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./fixtures/billing');
const { createBilling } = require('../src/modules/billing');
const { accounts } = require('../src/modules/billing/accounts');

const unavailable = { code: 'BILLING_UNAVAILABLE' };
const reconcile = { code: 'BILLING_RECONCILE' };
const invalid = { code: 'BILLING_INVALID_INPUT' };
const unsigned = { code: 'BILLING_INVALID_SIGNATURE' };
const tenantId = 'a'.repeat(24);
function fault(code) { return Object.assign(Error('sensitive driver response'), { code }); }

async function setup() {
  const f = fixture(tenantId);
  await f.api.subscribe(f.actor);
  const api = f.runtime.services.stripeService;
  const event = { type: 'customer.subscription.updated', id: 'evt_update', livemode: false,
    created: f.start, data: { object: { object: 'subscription', id: f.sub.id, customer: f.customer.id } } };
  function sign(patch = {}) {
    const payload = JSON.stringify({ ...event, ...patch });
    return [Buffer.from(payload), f.stripe.webhooks.generateTestHeaderString({ payload, secret: f.config.webhook })];
  }
  const args = sign();
  const deliver = () => api.handleWebhook(...args);
  const state = () => f.webhook.rows.get(event.id);
  const calls = name => f.webhook.calls.filter(c => c.name === name);
  return { ...f, ...api, ...f.webhook, event, sign, args, deliver, state, calls };
}

test('billing requires all six public webhook operations, including renewal', () => {
  const { dependencies } = fixture();
  for (const name of ['claim', 'bindTenant', 'renewLease', 'assertLease', 'complete', 'markFailed']) {
    assert.throws(() => createBilling({ ...dependencies,
      webhookIdempotencyRepository: { ...dependencies.webhookIdempotencyRepository, [name]: null } }),
    { code: 'BILLING_CONFIGURATION_ERROR' });
  }
  assert.throws(() => createBilling({ ...dependencies, webhookIdempotencyRepository: undefined }),
    { code: 'BILLING_CONFIGURATION_ERROR' });
});

test('verification produces an immutable runtime-local capability without touching persistence', async () => {
  const f = await setup();
  const event = await f.constructEvent(...f.args);
  assert.ok(Object.isFrozen(event));
  assert.deepEqual(event, { id: f.event.id, type: f.event.type, customer: f.customer.id,
    subscription: f.sub.id, livemode: false, providerCreatedAt: f.start });
  await assert.rejects(f.processWebhookEvent({ ...event }), unsigned);
  await assert.rejects(createBilling(f.dependencies).services.stripeService.processWebhookEvent(event), unsigned);
  const ignored = await f.constructEvent(...f.sign({ type: 'invoice.paid' }));
  assert.deepEqual(await f.processWebhookEvent(ignored), { ignored: true });
  assert.equal(f.rows.size, 0);
  assert.equal(f.receipts.size, 0);
  assert.equal(f.account.revision, 2);
});

test('invalid signatures, modes, Connect events, IDs, types, timestamps and payloads cannot acquire claims', async () => {
  const f = await setup();
  const [raw, signature] = f.args;
  for (const args of [[raw], [raw, ' '], [raw, {}], [raw, 'bad'], [raw.toString(), signature],
    [Buffer.concat([raw, Buffer.from(' ')]), signature], f.sign({ livemode: true }), f.sign({ account: 'acct_a' })]) {
    await assert.rejects(f.handleWebhook(...args), unsigned);
  }
  for (const patch of [{ data: {} }, { type: '' }, { type: ' bad' }, { id: 'fake' }, { created: -1 },
    { data: { object: { ...f.event.data.object, customer: 'wrong' } } },
    { data: { object: { ...f.event.data.object, id: 'wrong' } } }]) {
    await assert.rejects(f.handleWebhook(...f.sign(patch)), invalid);
  }
  assert.equal(f.rows.size, 0);
});

test('all subscription event types bind trusted ownership, commit a fence and verify the published receipt', async () => {
  for (const suffix of ['created', 'updated', 'deleted', 'paused', 'resumed']) {
    const f = await setup();
    const type = 'customer.subscription.' + suffix;
    const commit = f.repo.commit;
    const received = f.repo.received;
    const complete = f.master.complete;
    const order = [];
    f.repo.commit = async input => {
      const row = f.state();
      assert.equal(input.eventId, f.event.id);
      assert.deepEqual(input.webhookClaim, { owner: row.owner, token: row.token, fence: row.fence });
      order.push('commit');
      return commit(input);
    };
    f.repo.received = input => { order.push('receipt'); return received(input); };
    f.master.complete = input => { order.push('complete'); return complete(input); };
    const event = await f.constructEvent(...f.sign({ type }));
    assert.equal(f.rows.size, 0);
    assert.deepEqual(await f.processWebhookEvent(event), { duplicate: false });
    assert.deepEqual(order, ['receipt', 'commit', 'receipt', 'complete']);
    assert.deepEqual(f.calls('claim')[0].input.event, { eventId: f.event.id, type,
      customerId: f.customer.id, subscriptionId: f.sub.id, livemode: false, providerCreatedAt: f.start });
    assert.equal(f.state().tenantId, tenantId);
    assert.equal(f.state().status, 'completed');
  }
});

test('a concurrent delivery is busy, a completed replay avoids Stripe and a changed fingerprint conflicts', async () => {
  const f = await setup();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  let reads = 0;
  f.stripe.subscriptions.retrieve = async () => { reads++; entered.resolve(); return release.promise; };
  const first = f.deliver();
  await entered.promise;
  await assert.rejects(f.deliver(), unavailable);
  release.resolve(f.sub);
  await first;
  assert.deepEqual(await f.deliver(), { duplicate: true });
  await assert.rejects(f.handleWebhook(...f.sign({ created: f.start + 1 })), reconcile);
  assert.equal(reads, 1);
  assert.equal(f.calls('complete').length, 1);
  assert.equal(f.calls('markFailed').length, 0);
});

test('unknown mappings retry on the repository schedule and eventually reach terminal failure', async () => {
  const f = await setup();
  f.dependencies.store.tenantForCustomer = () => null;
  await assert.rejects(f.deliver(), unavailable);
  await assert.rejects(f.deliver(), unavailable);
  assert.equal(f.state().attempts, 1);
  for (const expected of [unavailable, reconcile]) {
    f.clock.value += 100;
    await assert.rejects(f.deliver(), expected);
  }
  await assert.rejects(f.deliver(), reconcile);
  assert.equal(f.state().status, 'dead');
  assert.equal(f.calls('markFailed').length, 3);
  assert.equal(f.calls('bindTenant').length, 0);
});

test('a subscription still being provisioned can be retried after publication', async () => {
  const f = await setup();
  const subscription = f.account.subscription;
  f.account.subscription = null;
  await assert.rejects(f.deliver(), unavailable);
  f.account.subscription = subscription;
  f.clock.value = f.state().nextRetryAt;
  await f.deliver();
  assert.equal(f.state().status, 'completed');
});

test('inactive tenants, ownership conflicts, invalid data and unexpected exceptions require review', async () => {
  for (const change of [
    f => { f.dependencies.resolveTenant = id => ({ id, status: 'inactive' }); },
    f => { f.dependencies.store.tenantForCustomer = () => 'b'.repeat(24); },
    f => { f.master.bindTenant = () => { throw fault('BILLING_CUSTOMER_CONFLICT'); }; },
    f => { f.repo.tenantId = 'b'.repeat(24); },
    f => { f.account.subscription.id = 'sub_other'; },
    f => { f.sub.metadata.tenantId = 'other'; },
    f => { f.repo.commit = () => { throw fault('INVALID_BILLING_INPUT'); }; },
    f => { f.repo.commit = () => { throw fault('BILLING_RECONCILE'); }; },
    f => { f.repo.commit = () => { throw Error('sensitive driver response'); }; },
  ]) {
    const f = await setup();
    change(f);
    await assert.rejects(createBilling(f.dependencies).services.stripeService.handleWebhook(...f.args), reconcile);
    assert.equal(f.state().status, 'dead');
    assert.equal(f.receipts.size, 0);
    assert.equal(f.calls('complete').length, 0);
  }
});

test('temporary provider and database failures use sanitized retry codes', async () => {
  for (const change of [
    f => { f.repo.commit = () => { throw fault('DATABASE_OPERATION_FAILED'); }; },
    f => { f.repo.commit = () => ({ tenantId, applied: false }); },
    f => { f.stripe.subscriptions.retrieve = () => { throw fault('ETIMEDOUT'); }; },
    f => { f.stripe.customers.retrieve = () => { throw Object.assign(fault('secret'), { statusCode: 429 }); }; },
  ]) {
    const f = await setup();
    change(f);
    await assert.rejects(f.deliver(), e => e.code === unavailable.code && !e.cause &&
      !/sensitive|secret/.test(JSON.stringify(e)));
    assert.equal(f.state().status, 'failed');
    assert.match(f.state().lastErrorCode, /^WEBHOOK_(STORAGE_UNAVAILABLE|TEMPORARY_FAILURE|RATE_LIMIT)$/);
    assert.equal(f.calls('complete').length, 0);
  }
});

test('no claim, invalid lease or missing tenant receipt cannot complete', async () => {
  const f = await setup();
  await assert.rejects(accounts(f.dependencies, f.repo, tenantId).webhook(f.event), reconcile);
  const claim = f.master.claim;
  for (const response of [null, { outcome: 'claimed' }, { outcome: 'unknown' }]) {
    f.master.claim = () => response;
    await assert.rejects(f.deliver(), unavailable);
  }
  f.master.claim = claim;
  f.repo.received = () => false;
  await assert.rejects(f.deliver(), unavailable);
  assert.equal(f.state().status, 'failed');
  assert.equal(f.calls('complete').length, 0);
});

test('a crash after tenant publication recovers the receipt under a new lease without another update', async () => {
  const f = await setup();
  const complete = f.master.complete;
  f.master.complete = () => { f.clock.value += 1001; throw fault('ETIMEDOUT'); };
  await assert.rejects(f.deliver(), unavailable);
  assert.equal(f.receipts.size, 1);
  assert.equal(f.calls('markFailed').length, 0);
  f.master.complete = complete;
  const revision = f.account.revision;
  f.stripe.subscriptions.retrieve = assert.fail;
  f.repo.commit = assert.fail;
  const next = createBilling(f.dependencies);
  assert.deepEqual(await next.services.stripeService.handleWebhook(...f.args), { duplicate: true });
  assert.equal(f.state().fence, 2);
  assert.equal(f.state().status, 'completed');
  assert.equal(f.account.revision, revision);
});

test('a stale worker cannot commit, complete or mark failure after takeover', async () => {
  const f = await setup();
  const waiting = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.stripe.subscriptions.retrieve = () => { waiting.resolve(); return release.promise; };
  const old = f.deliver();
  await waiting.promise;
  f.clock.value += 1001;
  f.stripe.subscriptions.retrieve = () => f.sub;
  await createBilling(f.dependencies).services.stripeService.handleWebhook(...f.args);
  release.resolve(f.sub);
  await assert.rejects(old, unavailable);
  assert.deepEqual(f.calls('complete').map(c => c.input.fence), [2]);
  assert.equal(f.calls('markFailed').length, 0);
  assert.equal(f.account.revision, 3);
});

test('expiry or fence replacement during the final repository write blocks a stale commit', async () => {
  for (const expire of [true, false]) {
    const f = await setup();
    const commit = f.repo.commit;
    f.repo.commit = input => {
      if (expire) f.clock.value += 1000;
      else f.state().fence++;
      return commit(input);
    };
    await assert.rejects(f.deliver(), unavailable);
    assert.equal(f.calls('complete').length + f.calls('markFailed').length, 0);
    assert.equal(f.receipts.size, 0);
  }
});

test('lost completion acknowledgement cannot reopen a completed event', async () => {
  const f = await setup();
  const complete = f.master.complete;
  f.master.complete = async input => { await complete(input); throw fault('ECONNRESET'); };
  await assert.rejects(f.deliver(), unavailable);
  assert.equal(f.calls('markFailed').length, 0);
  assert.deepEqual(await f.deliver(), { duplicate: true });
});

test('master claim and failure recording outages stay non-successful', async () => {
  const f = await setup();
  const claim = f.master.claim;
  f.master.claim = () => { throw fault('DATABASE_OPERATION_FAILED'); };
  await assert.rejects(f.deliver(), unavailable);
  f.master.claim = claim;
  f.repo.commit = () => { throw fault('ETIMEDOUT'); };
  f.master.markFailed = () => { throw fault('DATABASE_OPERATION_FAILED'); };
  await assert.rejects(f.deliver(), unavailable);
  assert.equal(f.state().status, 'processing');
  assert.equal(f.receipts.size, 0);
});

test('slow work renews the lease and shutdown drains the pending webhook', async t => {
  const f = await setup();
  t.mock.timers.enable({ apis: ['setInterval'] });
  const waiting = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.stripe.subscriptions.retrieve = () => { waiting.resolve(); return release.promise; };
  const delivery = f.deliver();
  await waiting.promise;
  f.clock.value += 450;
  t.mock.timers.tick(450);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.calls('renewLease').length, 1);
  f.clock.value += 600;
  let stopped = false;
  const stopping = f.runtime.stop().then(() => { stopped = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stopped, false);
  release.resolve(f.sub);
  await delivery;
  await stopping;
  assert.equal(f.state().status, 'completed');
  await assert.rejects(f.deliver(), unavailable);
  t.mock.timers.tick(1000);
  assert.equal(f.calls('renewLease').length, 1);
});

test('lost renewal stops the in-flight worker even before the next ownership check', async t => {
  const f = await setup();
  t.mock.timers.enable({ apis: ['setInterval'] });
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  f.stripe.subscriptions.retrieve = () => { entered.resolve(); return gate.promise; };
  f.master.renewLease = async () => { throw fault('LEASE_LOST'); };
  const result = f.deliver();
  await entered.promise;
  t.mock.timers.tick(400);
  await new Promise(resolve => setImmediate(resolve));
  gate.resolve(f.sub);
  await assert.rejects(result, unavailable);
  assert.equal(f.receipts.size, 0);
  assert.equal(f.calls('complete').length + f.calls('markFailed').length, 0);
});

test('the authenticated HTTP principal is narrowed to the RBAC evaluator input', async () => {
  const f = await setup();
  const principal = { ...f.actor.principal, sessionId: 's', tokenId: 't' };
  const runtime = createBilling({ ...f.dependencies, permissionService: {
    evaluate(input) {
      assert.deepEqual(input, { principal: f.actor.principal, resource: 'billing', action: 'read' });
      return { allowed: true };
    },
  } });
  const api = runtime.services.billingService(tenantId);
  assert.equal((await api.getSubscription({ principal })).status, 'active');
  await assert.rejects(api.getSubscription({ principal: { ...principal, priceId: 'price_fake' } }),
    { code: 'BILLING_FORBIDDEN' });
});
