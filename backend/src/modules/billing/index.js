'use strict';

const { fail, safe, clientFor, loadBillingConfig } = require('./stripe');
const { accounts } = require('./accounts');
const { usage, record, validId } = require('./usage');
const { scheduler, syncTenant } = require('./sync');
const { hasFields } = require('../auth/validation');
const { createWebhooks } = require('./webhooks');

const operations = ['account', 'reserve', 'commit', 'received', 'periodAt', 'record', 'usage', 'claim', 'complete', 'reject'];

function createBilling({ config, store, resolveTenant, permissionService, webhookIdempotencyRepository, stripe = clientFor(config),
  now = Date.now, random = Math.random }) {
  if (typeof resolveTenant !== 'function' || typeof permissionService?.evaluate !== 'function' ||
      !['forTenant', 'dueTenants', 'tenantForCustomer'].every(name => typeof store?.[name] === 'function')) {
    fail('BILLING_CONFIGURATION_ERROR');
  }

  let closed = false;
  function active() {
    if (closed) fail();
  }
  async function verifyTenant(tenantId) {
    active();
    if (!validId(tenantId)) fail('BILLING_FORBIDDEN');
    const verified = await resolveTenant(tenantId);
    if (verified?.id !== tenantId || verified.status !== 'active') fail('BILLING_FORBIDDEN');
    active();
  }
  async function resolve(tenantId) {
    await verifyTenant(tenantId);
    const repo = await store.forTenant({ tenantId });
    if (repo?.tenantId !== tenantId || !operations.every(name => typeof repo[name] === 'function')) {
      throw Object.assign(Error('Invalid billing repository'), { code: 'TENANT_SCOPE_VIOLATION' });
    }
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
            !hasFields(input.principal, ['tenantId', 'userId', 'role'], ['sessionId', 'tokenId'], true) ||
            input.principal.tenantId !== tenantId || !validId(input.principal.userId) ||
            !validId(input.principal.role)) fail('BILLING_FORBIDDEN');
        const permission = await permissionService.evaluate({
          principal: { tenantId, userId: input.principal.userId, role: input.principal.role },
          resource: 'billing', action,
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

  const stripeService = createWebhooks(ctx, webhookIdempotencyRepository, verifyTenant, track);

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
