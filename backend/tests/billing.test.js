'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./fixtures/billing');
const { loadBillingConfig, createBilling } = require('../src/modules/billing');
const { clientFor } = require('../src/modules/billing/stripe');
const { runtimeFixture } = require('./fixtures/rbac-runtime');
const { createDatabaseHooks } = require('../src/tenant-integration');
const denied = { code: 'BILLING_FORBIDDEN' };
const conflict = { code: 'BILLING_CONFLICT' };
const unavailable = { code: 'BILLING_UNAVAILABLE' };
const invalid = { code: 'BILLING_CONFIGURATION_ERROR' };

test('billing is opt-in and incomplete, mixed mode or unsafe configuration fails closed', () => {
  const { env, config, dependencies } = fixture();
  assert.equal(loadBillingConfig({}), undefined);
  for (const patch of [{ STRIPE_SECRET_KEY: '' }, { BILLING_MODE: 'live' }, { STRIPE_PRICE_ID: 'fake' },
    { STRIPE_WEBHOOK_SECRET: undefined }, { BILLING_SYNC_INTERVAL_MS: '0' },
    { STRIPE_PORTAL_RETURN_URL: 'http://remote.example' }, { BILLING_ENABLED: undefined }]) {
    assert.throws(() => loadBillingConfig({ ...env, ...patch }), invalid);
  }
  assert.throws(() => createBilling({ ...dependencies, store: {} }), invalid);
  assert.doesNotMatch(JSON.stringify(config), /sk_test|whsec_/);
  const sdk = clientFor(config);
  assert.equal(typeof sdk.billing.meterEvents.create, 'function');
  assert.equal(typeof sdk.subscriptions.update, 'function');
});

test('customer and subscription retries reuse reservations across concurrent callers', async () => {
  const f = fixture();
  const results = await Promise.allSettled([f.api.subscribe(f.actor), f.api.subscribe(f.actor)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.code, 'BILLING_CONFLICT');
  assert.equal(new Set(f.calls.filter(c => c.kind === 'customer').map(c => c.opts.idempotencyKey)).size, 1);
  const result = await f.api.subscribe(f.actor);
  assert.equal(result.planName, 'Fixture');
  assert.equal(result.metered, true);
  assert.equal(f.calls.filter(c => c.kind === 'subscription').length, 1);
  assert.equal(f.calls.at(-1).params.payment_behavior, 'default_incomplete');
  assert.doesNotMatch(JSON.stringify(result), /cus_test|sub_test|tenantId/);
});

test('lost subscription acknowledgement retries the exact remote operation and sanitizes errors', async () => {
  const f = fixture();
  const create = f.stripe.subscriptions.create;
  f.stripe.subscriptions.create = (...args) => { create(...args); throw Error('secret driver'); };
  await assert.rejects(f.api.subscribe(f.actor), e => e.code === unavailable.code && !e.cause && !JSON.stringify(e).includes('secret'));
  f.stripe.subscriptions.create = create;
  await f.api.subscribe(f.actor);
  assert.deepEqual(f.calls[1], f.calls[2]);
});

test('unknown customer creation outcome is quarantined after the retry window', async () => {
  const f = fixture();
  f.stripe.customers.create = () => { throw Error('timeout'); };
  await assert.rejects(f.api.subscribe(f.actor), unavailable);
  f.clock.value += 86400000;
  await assert.rejects(f.api.subscribe(f.actor), { code: 'BILLING_RECONCILE' });
});

test('missing mappings, scheduled cancellation, hosted portal and invoice allowlist', async () => {
  const f = fixture();
  assert.equal(await f.api.getSubscription(f.actor), null);
  for (const method of ['openPortal', 'cancelSubscription', 'listInvoices', 'getUsage']) {
    await assert.rejects(f.api[method](f.actor), { code: 'BILLING_NOT_FOUND' });
  }
  await f.api.subscribe(f.actor);
  assert.equal((await f.api.cancelSubscription(f.actor)).cancelAtPeriodEnd, true);
  assert.equal((await f.api.getSubscription(f.actor)).renewsOn, null);
  assert.equal((await f.api.openPortal(f.actor)).url, 'https://billing.stripe.com/test');
  const { invoices } = await f.api.listInvoices(f.actor);
  assert.equal(invoices[0].currency, 'USD');
  assert.equal(invoices[0].private, undefined);
  f.sub.status = 'invalid';
  await assert.rejects(f.api.cancelSubscription(f.actor), conflict);
});

test('licensed prices do not generate meter events and incompatible meters fail before creating customers', async () => {
  const f = fixture();
  f.meter.default_aggregation.formula = 'count';
  await assert.rejects(f.api.subscribe(f.actor), invalid);
  assert.equal(f.calls.length, 0);
  f.price.recurring.usage_type = 'licensed';
  assert.equal((await f.api.subscribe(f.actor)).metered, false);
  await assert.rejects(f.record(), conflict);
});

test('read and update permissions, verified tenant and customer associations are independent', async () => {
  const f = fixture();
  for (const method of Object.values(f.api)) {
    await assert.rejects(method(), denied);
    await assert.rejects(method({ ...f.actor, customerId: 'cus_other' }), denied);
    await assert.rejects(method({ principal: { ...f.actor.principal, tenantId: 'other' } }), denied);
  }
  f.permissions.delete('update');
  await assert.rejects(f.api.subscribe(f.actor), denied);
  assert.equal(await f.api.getSubscription(f.actor), null);
  f.permissions.add('update');
  f.permissions.delete('read');
  await f.api.subscribe(f.actor);
  await assert.rejects(f.api.listInvoices(f.actor), denied);
  f.permissions.add('read');
  f.customer.metadata.tenantId = 'other';
  await assert.rejects(f.api.openPortal(f.actor), conflict);
  await assert.rejects(f.api.cancelSubscription(f.actor), conflict);
  f.customer.metadata.tenantId = 'acme';
  f.sub.customer = 'cus_foreign';
  await assert.rejects(f.api.getSubscription(f.actor), conflict);
  f.repo.tenantId = 'other';
  await assert.rejects(f.api.getUsage(f.actor), unavailable);
});

test('real SDK verifies raw signatures and duplicate webhooks refresh once from current Stripe state', async () => {
  const f = fixture();
  await f.api.subscribe(f.actor);
  const raw = Buffer.from(JSON.stringify({ id: 'evt_test', type: 'customer.subscription.updated',
    livemode: false, data: { object: { object: 'subscription', id: 'sub_test', customer: 'cus_test', status: 'active' } } }));
  const signature = f.stripe.webhooks.generateTestHeaderString({ payload: raw.toString(), secret: f.config.webhook });
  const { handleWebhook } = f.runtime.services.stripeService;
  for (const input of [JSON.parse(raw), Buffer.concat([raw, Buffer.from(' ')])]) {
    await assert.rejects(handleWebhook(input, signature), { code: 'BILLING_INVALID_SIGNATURE' });
  }
  await assert.rejects(handleWebhook(raw, 'bad'), { code: 'BILLING_INVALID_SIGNATURE' });
  assert.equal(f.receipts.size, 0);
  f.sub.status = 'paused';
  assert.deepEqual(await handleWebhook(raw, signature), { duplicate: false });
  assert.equal(f.account.subscription.status, 'paused');
  const revision = f.account.revision;
  assert.deepEqual(await handleWebhook(raw, signature), { duplicate: true });
  assert.equal(f.account.revision, revision);
});

test('production hooks require storage and expose frozen billing APIs behind real permission evaluation', async () => {
  const { a, database } = runtimeFixture();
  const f = fixture(a.record.id);
  const settings = { billing: f.config, mongoDbName: 'registry', isProduction: true,
    auth: require('../src/config/runtime').loadAuthConfig({
      AUTH_JWT_SECRET: require('node:crypto').randomBytes(32).toString('base64url'),
      AUTH_REFRESH_TOKEN_PEPPER: require('node:crypto').randomBytes(32).toString('base64url'),
    }) };
  const build = store => createDatabaseHooks(database, settings, [], undefined, undefined, undefined,
    { store, stripe: f.stripe, webhookIdempotencyRepository: f.webhook.master });
  assert.throws(() => build().buildContainer({ masterConnection: {} }), invalid);
  const hooks = build(f.dependencies.store);
  const container = hooks.buildContainer({ masterConnection: {} });
  const api = container.billingService(a.record.id);
  assert.ok(Object.isFrozen(container) && Object.isFrozen(api));
  assert.equal(container.store, undefined);
  await assert.rejects(api.subscribe(f.actor), denied);
  a.members[0].role = 'admin';
  await api.subscribe(f.actor);
  a.members[0].role = 'viewer';
  await assert.rejects(api.getUsage(f.actor), denied);
  hooks.stopAcceptingTenantConnections();
  await assert.rejects(api.getUsage(f.actor), unavailable);
  await hooks.closeTenantConnections();
});

test('M1 constructEvent validates unsupported event types without trusting a caller secret', async () => {
  const f = fixture();
  const raw = Buffer.from(JSON.stringify({ id: 'evt_other', type: 'invoice.payment_succeeded', livemode: false }));
  const sign = secret => f.stripe.webhooks.generateTestHeaderString({ payload: raw.toString(), secret });
  const { constructEvent } = f.runtime.services.stripeService;
  const other = fixture().config.webhook;
  await assert.rejects(constructEvent(raw, sign(other), other), { code: 'BILLING_INVALID_SIGNATURE' });
  assert.deepEqual(await constructEvent(raw, sign(f.config.webhook)),
    { id: 'evt_other', type: 'invoice.payment_succeeded', ignored: true });
  assert.equal(f.receipts.size, 0);
});
