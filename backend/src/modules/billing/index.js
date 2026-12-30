'use strict';

const { fail, safe, clientFor, loadBillingConfig } = require('./stripe');
const { accounts } = require('./accounts');
const { usage, record, validId } = require('./usage');
const { scheduler, syncTenant } = require('./sync');
const { hasFields } = require('../auth/validation');

const events = new Set(['customer.subscription.created', 'customer.subscription.updated',
  'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed']);
const operations = ['account', 'reserve', 'commit', 'received', 'periodAt', 'record', 'usage', 'claim', 'complete', 'reject'];

function createBilling({ config, store, resolveTenant, permissionService, stripe = clientFor(config),
  now = Date.now, random = Math.random }) {
  if (typeof resolveTenant !== 'function' || typeof permissionService?.evaluate !== 'function' ||
      !['forTenant', 'dueTenants', 'tenantForCustomer'].every(name => typeof store?.[name] === 'function')) {
    fail('BILLING_CONFIGURATION_ERROR');
  }

  let closed = false;
  function active() {
    if (closed) fail();
  }
  async function resolve(tenantId) {
    active();
    if (!validId(tenantId)) fail('BILLING_FORBIDDEN');
    const verified = await resolveTenant(tenantId);
    if (verified?.id !== tenantId || verified.status !== 'active') fail('BILLING_FORBIDDEN');
    active();
    const repo = await store.forTenant({ tenantId });
    if (repo?.tenantId !== tenantId || !operations.every(name => typeof repo[name] === 'function')) fail();
    return repo;
  }
  const ctx = { config, store, resolve, stripe, now, random };
  const worker = scheduler(ctx);
  const pending = new Set();
  function track(fn) {
    const task = safe(async () => { active(); return fn(); });
    pending.add(task);
    return task.finally(() => pending.delete(task));
  }

  function billingService(tenantId) {
    if (!validId(tenantId)) fail('BILLING_FORBIDDEN');
    function operation(action, invoke) {
      return input => track(async () => {
        if (!hasFields(input, ['principal'], [], true) ||
            !hasFields(input.principal, ['tenantId', 'userId', 'role'], [], true) ||
            input.principal.tenantId !== tenantId || !validId(input.principal.userId) ||
            !validId(input.principal.role)) fail('BILLING_FORBIDDEN');
        const permission = await permissionService.evaluate({
          principal: { ...input.principal }, resource: 'billing', action,
        });
        if (permission?.allowed !== true) fail('BILLING_FORBIDDEN');
        const repo = await resolve(tenantId);
        return invoke(accounts(ctx, repo, tenantId), repo);
      });
    }
    return Object.freeze({
      subscribe: operation('update', api => api.subscribe()),
      cancelSubscription: operation('update', api => api.cancelSubscription()),
      openPortal: operation('update', api => api.openPortal()),
      reportUsage: operation('update', () => syncTenant(ctx, tenantId)),
      listInvoices: operation('read', api => api.listInvoices()),
      getSubscription: operation('read', api => api.getSubscription()),
      getUsage: operation('read', async (api, repo) => {
        const account = await api.read();
        if (account.subscription && account.subscription.end <= now() / 1000) {
          await api.customer(account);
          const { subscription } = await api.refresh(account);
          return usage(repo, tenantId, { subscription });
        }
        return usage(repo, tenantId, account);
      }),
    });
  }

  function verifyEvent(raw, signature) {
    active();
    if (!Buffer.isBuffer(raw) || typeof signature !== 'string') fail('BILLING_INVALID_SIGNATURE');
    let event;
    try { event = stripe.webhooks.constructEvent(raw, signature, config.webhook); }
    catch { fail('BILLING_INVALID_SIGNATURE'); }
    if (event?.livemode !== config.live || !validId(event.id) || event.account) fail('BILLING_INVALID_SIGNATURE');
    if (typeof event.type !== 'string' || !event.type.trim()) fail('BILLING_INVALID_INPUT');
    if (!events.has(event.type)) return { id: event.id, type: event.type, ignored: true };
    const obj = event.data?.object;
    if (obj?.object !== 'subscription' || !validId(obj.customer) || !validId(obj.id)) fail('BILLING_INVALID_INPUT');
    return Object.freeze({ id: event.id, type: event.type, customer: obj.customer, subscription: obj.id });
  }

  // M1 awaits constructEvent and then acknowledges immediately. Commit the
  // receipt before returning, using only the startup secret for verification.
  function dispatch(raw, signature) {
    return track(async () => {
      const event = verifyEvent(raw, signature);
      if (event.ignored) return event;
      const tenantId = await store.tenantForCustomer({ customerId: event.customer });
      if (!validId(tenantId)) fail('BILLING_NOT_FOUND');
      const result = await accounts(ctx, await resolve(tenantId), tenantId).webhook(event);
      return { id: event.id, type: event.type, ...result };
    });
  }

  const stripeService = Object.freeze({
    constructEvent: dispatch,
    async handleWebhook(raw, signature) {
      const { ignored, duplicate } = await dispatch(raw, signature);
      return ignored ? { ignored } : { duplicate };
    },
  });

  function recordApiUsage(tenantId, principal, completion) {
    return track(async () => {
      if (!validId(principal?.userId) || principal.tenantId !== tenantId || !validId(principal.sessionId)) {
        fail('BILLING_FORBIDDEN');
      }
      return record(await resolve(tenantId), tenantId, completion, now);
    });
  }

  return Object.freeze({
    services: Object.freeze({ billingService, stripeService, recordApiUsage }),
    start: worker.start,
    runOnce: () => track(worker.runOnce),
    async stop() {
      closed = true;
      await Promise.allSettled([worker.stop(), ...pending]);
    },
  });
}

module.exports = { createBilling, loadBillingConfig };
