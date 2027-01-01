'use strict';

// Contract doubles only. No MongoDB, receipt durability or network calls.
const { randomBytes } = require('node:crypto');
const { createBilling, loadBillingConfig } = require('../../src/modules/billing');
const { clientFor } = require('../../src/modules/billing/stripe');
const secret = () => randomBytes(24).toString('hex');

function fixture(tenantId = 'acme') {
  const env = { BILLING_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test_' + secret(),
    STRIPE_WEBHOOK_SECRET: 'whsec_' + secret(), STRIPE_PRICE_ID: 'price_test',
    STRIPE_PORTAL_RETURN_URL: 'https://tenant.example/billing' };
  const config = loadBillingConfig(env);
  const clock = { value: Date.UTC(2026, 1, 4, 12) };
  const start = Date.UTC(2026, 1, 1) / 1000;
  const end = Date.UTC(2026, 2, 1) / 1000;
  const price = { id: config.priceId, unit_amount: null, active: true, livemode: false, product: { active: true, name: 'Fixture' },
    recurring: { interval: 'month', interval_count: 1, usage_type: 'metered', meter: 'mtr_test' }, currency: 'usd' };
  const meter = { id: 'mtr_test', status: 'active', livemode: false, event_name: 'requests',
    default_aggregation: { formula: 'sum' }, customer_mapping: { type: 'by_id', event_payload_key: 'customer' },
    value_settings: { event_payload_key: 'units' }, event_time_window: null };
  const customer = { id: 'cus_test', metadata: { tenantId }, livemode: false };
  const sub = { id: 'sub_test', customer: customer.id, metadata: { tenantId }, livemode: false, status: 'active',
    items: { data: [{ id: 'si_test', price, current_period_start: start, current_period_end: end }] } };
  const accepted = new Map();
  const calls = [];
  const stripe = {
    prices: { retrieve: () => price },
    customers: {
      create(params, opts) { calls.push({ kind: 'customer', params, opts }); return customer; },
      retrieve: () => customer,
    },
    subscriptions: {
      create(params, opts) { calls.push({ kind: 'subscription', params, opts }); return sub; },
      retrieve: () => sub,
      update(id, params) { Object.assign(sub, params); return sub; },
    },
    invoices: { list: () => ({ has_more: false, data: [{ id: 'in_test', customer: customer.id, livemode: false, created: start,
      status: 'paid', amount_due: 1, amount_paid: 1, currency: 'usd', private: 'secret' }] }) },
    billingPortal: { sessions: { create: args => ({ customer: args.customer, url: 'https://billing.stripe.com/test' }) } },
    billing: {
      meters: { retrieve: () => meter },
      meterEvents: { create(params, opts) {
        calls.push({ kind: 'meter', params, opts });
        if (!accepted.has(opts.idempotencyKey)) accepted.set(opts.idempotencyKey, { ...params, livemode: false });
        return accepted.get(opts.idempotencyKey);
      } },
    },
    webhooks: clientFor(config).webhooks,
  };
  const account = { tenantId, revision: 0, customerId: null, subscription: null };
  const webhook = require('./webhook-claims').claims(clock, account);
  const reservations = new Map();
  const receipts = new Set();
  const rows = [];
  const batches = [];
  const repo = {
    tenantId,
    account: () => structuredClone(account),
    reserve({ kind, fingerprint, expectedRevision, now }) {
      const id = kind + expectedRevision;
      if (!reservations.has(kind)) reservations.set(kind, { tenantId, id, fingerprint, startedAt: now });
      return reservations.get(kind);
    },
    async commit({ expectedRevision, eventId, subscription, customerId, operation, reservationId, webhookClaim }) {
      if (eventId) {
        const proof = await webhook.master.assertLease({ eventId, leaseOwner: webhookClaim.owner,
          leaseToken: webhookClaim.token, fence: webhookClaim.fence });
        if (proof.tenantId !== tenantId || proof.subscriptionId !== subscription.id || proof.livemode !== config.live) {
          throw Error('invalid scope');
        }
      }
      if (eventId && receipts.has(eventId)) return { tenantId, duplicate: true };
      if (account.revision !== expectedRevision) return { tenantId, applied: false };
      if (operation && reservationId !== reservations.get(operation)?.id) throw Error('reservation mismatch');
      if (customerId) account.customerId = customerId;
      if (subscription) account.subscription = subscription;
      if (eventId) receipts.add(eventId);
      if (operation) reservations.delete(operation);
      account.revision++;
      return { tenantId, applied: true };
    },
    received: ({ eventId }) => receipts.has(eventId),
    periodAt: () => account,
    record(event) {
      const old = rows.find(row => row.id === event.id);
      if (old && !require('node:util').isDeepStrictEqual(old, event)) throw Error('Conflicting request ID');
      if (!old) rows.push(event);
      return { tenantId, id: event.id, duplicate: !!old };
    },
    usage: () => ({ tenantId, events: rows, syncStatus: 'pending' }),
    claim({ now, token, leaseUntil, limit }) {
      let batch = batches.find(b => b.status === 'leased' && b.leaseUntil <= now ||
        b.status === 'retrying' && b.nextRetryAt <= now);
      if (!batch) {
        const events = rows.filter(r => !batches.some(b => b.events.some(e => e.id === r.id))).slice(0, limit);
        if (!events.length) return null;
        const { start, end, meterId, itemId, subscriptionId, metric } = events[0];
        batch = { tenantId, id: 'batch' + batches.length, events: structuredClone(events),
          start, end, meterId, itemId, subscriptionId, metric, customerId: account.customerId,
          firstAttemptAt: now, attempt: 0 };
        batches.push(batch);
      }
      Object.assign(batch, { token, leaseUntil, status: 'leased', attempt: batch.attempt + 1 });
      return structuredClone(batch);
    },
    complete: args => finish({ ...args, status: 'synced' }),
    reject: finish,
  };
  function finish(args) {
    const batch = batches.find(b => b.id === args.id && b.token === args.token && b.status === 'leased');
    if (!batch || batch.leaseUntil <= clock.value) return false;
    Object.assign(batch, args);
    return true;
  }
  const store = {
    forTenant: () => repo, dueTenants: () => [tenantId],
    tenantForCustomer: ({ customerId }) => customerId === account.customerId ? tenantId : null,
  };
  const permissions = new Set(['read', 'update']);
  const dependencies = { webhookIdempotencyRepository: webhook.master, stripe, config, store, now: () => clock.value, random: () => 0,
    permissionService: { evaluate: ({ resource, action }) => ({ allowed: resource === 'billing' && permissions.has(action) }) },
    resolveTenant: id => ({ id, status: 'active' }) };
  const runtime = createBilling(dependencies);
  const api = runtime.services.billingService(tenantId);
  const principal = { userId: 'u', tenantId, role: 'admin' };
  const actor = { principal };
  const record = (requestId = 'one', patch = {}) =>
    runtime.services.recordApiUsage(tenantId, { ...principal, sessionId: 's' }, {
      kind: 'billable-api', requestId, completedAt: clock.value, status: 200, method: 'GET',
      path: '/api/v1/projects/:id', ...patch,
    });
  return { webhook, api, actor, env, runtime, account, rows, batches, calls, accepted, record, receipts,
    start, end, clock, stripe, repo, customer, sub, price, meter, config, permissions, dependencies };
}

module.exports = { fixture };
