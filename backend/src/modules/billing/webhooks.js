'use strict';

const { randomUUID } = require('node:crypto');
const { accounts } = require('./accounts');
const { fail } = require('./stripe');

const leaseOwner = randomUUID();
const supported = new Set(['customer.subscription.created', 'customer.subscription.updated',
  'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed']);
const required = ['claim', 'bindTenant', 'renewLease', 'assertLease', 'complete', 'markFailed'];
const leaseTokenPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const stripeId = (value, pattern) => typeof value === 'string' && value.length <= 255 && pattern.test(value);

function verify({ stripe, config }, raw, signature) {
  if (!Buffer.isBuffer(raw) || typeof signature !== 'string' || !signature.trim()) fail('BILLING_INVALID_SIGNATURE');
  let event;
  try { event = stripe.webhooks.constructEvent(raw, signature, config.webhook); }
  catch { fail('BILLING_INVALID_SIGNATURE'); }
  if (event?.livemode !== config.live || event.account != null || event.context != null) fail('BILLING_INVALID_SIGNATURE');
  const { id, type, created } = event;
  if (!stripeId(id, /^evt_[A-Za-z0-9]+$/) || typeof type !== 'string' ||
      !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/.test(type) || type.length > 150 ||
      (created != null && (!Number.isSafeInteger(created) || created <= 0 || created >= 8640000000000))) {
    fail('BILLING_INVALID_INPUT');
  }
  if (!supported.has(type)) {
    return { id, type, ignored: true, ...(created != null && { providerCreatedAt: created }) };
  }
  const obj = event.data?.object;
  if (obj?.object !== 'subscription' || !stripeId(obj.customer, /^cus_[A-Za-z0-9]+$/) ||
      !stripeId(obj.id, /^sub_[A-Za-z0-9]+$/)) fail('BILLING_INVALID_INPUT');
  return { id, type, customer: obj.customer, subscription: obj.id,
    livemode: event.livemode, providerCreatedAt: created ?? null };
}

function failurePolicy(error) {
  const code = error?.code;
  if (['BILLING_RECONCILE', 'BILLING_CONFIGURATION_ERROR', 'INVALID_BILLING_INPUT',
    'INVALID_BILLING_RECORD', 'TENANT_SCOPE_VIOLATION', 'BILLING_CUSTOMER_CONFLICT'].includes(code)) return null;
  if (code === 'BILLING_NOT_FOUND') return 'WEBHOOK_MAPPING_PENDING';
  if (['BILLING_UNAVAILABLE', 'DATABASE_OPERATION_FAILED', 'BILLING_REVISION_CONFLICT',
    'AUTH_REPOSITORY_FAILURE'].includes(code) ||
    ['MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoServerSelectionError',
      'MongoOperationTimeoutError'].includes(error?.name)) return 'WEBHOOK_STORAGE_UNAVAILABLE';
  if (error?.statusCode === 429 || error?.type === 'StripeRateLimitError') return 'WEBHOOK_RATE_LIMIT';
  if (error?.type === 'StripeConnectionError' || error?.type === 'StripeAPIError' ||
      ['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN'].includes(code) ||
      (error?.statusCode >= 500 && error.statusCode < 600)) {
    return 'WEBHOOK_TEMPORARY_FAILURE';
  }
  return null;
}

// M4 allows policies as short as one second. Renewal never establishes
// ownership by itself. Every write remains fenced by the master repository.
function maintain(master, input) {
  let pending;
  let lost;
  const timer = setInterval(() => {
    if (pending || lost) return;
    pending = Promise.resolve().then(() => master.renewLease(input))
      .catch(error => { lost = error; }).finally(() => { pending = undefined; });
  }, 400);
  timer.unref();
  return {
    async assert() {
      if (lost) throw lost;
      const record = await master.assertLease(input);
      if (record?.status !== 'processing' || record.eventId !== input.eventId || record.fence !== input.fence) {
        throw Object.assign(Error('Lease lost'), { code: 'LEASE_LOST' });
      }
      if (lost) throw lost;
    },
    async stop() {
      clearInterval(timer);
      await pending;
      return lost;
    },
  };
}

function createWebhooks(ctx, master, verifyTenant, track) {
  if (!required.every(name => typeof master?.[name] === 'function')) fail('BILLING_CONFIGURATION_ERROR');
  const verified = new WeakSet();

  function constructEvent(raw, signature) {
    return track(() => {
      const event = Object.freeze(verify(ctx, raw, signature));
      verified.add(event);
      return event;
    });
  }

  async function process(event) {
    if (!verified.has(event)) fail('BILLING_INVALID_SIGNATURE');
    if (event.ignored) return { ignored: true };
    const eventId = event.id;
    const customerId = event.customer;
    let result;
    try {
      result = await master.claim({ leaseOwner, event: { eventId, type: event.type, customerId,
        subscriptionId: event.subscription, livemode: event.livemode, providerCreatedAt: event.providerCreatedAt } });
    } catch (error) {
      if (['WEBHOOK_EVENT_CONFLICT', 'INVALID_BILLING_INPUT'].includes(error?.code)) fail('BILLING_RECONCILE');
      throw error;
    }
    switch (result?.outcome) {
      case 'completed': return { duplicate: true };
      case 'busy':
      case 'retry_not_due': return fail();
      case 'terminal_failure': return fail('BILLING_RECONCILE');
      case 'claimed': break;
      default: fail();
    }
    const lease = result.lease;
    if (lease?.owner !== leaseOwner || typeof lease.token !== 'string' || !leaseTokenPattern.test(lease.token) ||
        !Number.isSafeInteger(lease.fence) || lease.fence < 1 || !Number.isSafeInteger(lease.expiresAt)) fail();
    const claim = Object.freeze({ owner: lease.owner, token: lease.token, fence: lease.fence });
    const input = { eventId, leaseOwner, leaseToken: claim.token, fence: claim.fence };
    const guard = maintain(master, input);
    try {
      const tenantId = await ctx.store.tenantForCustomer({ customerId });
      if (tenantId === null) fail('BILLING_NOT_FOUND');
      await verifyTenant(tenantId);
      const bound = await master.bindTenant({ ...input, tenantId, customerId });
      if (bound?.tenantId !== tenantId || bound.customerId !== customerId || bound.eventId !== eventId ||
          bound.subscriptionId !== event.subscription || bound.livemode !== event.livemode ||
          bound.fence !== claim.fence || bound.status !== 'processing') fail('BILLING_RECONCILE');
      const repo = await ctx.resolve(tenantId);
      const outcome = await accounts(ctx, repo, tenantId).webhook(event, { claim, assert: guard.assert });
      if (await repo.received({ tenantId, eventId }) !== true) fail();
      await guard.stop();
      await guard.assert();
      const completed = await master.complete(input);
      if (completed?.status !== 'completed' || completed.eventId !== eventId ||
          completed.fence !== claim.fence || completed.tenantId !== tenantId) fail();
      return outcome;
    } catch (error) {
      const renewal = await guard.stop();
      if (error?.code === 'LEASE_LOST' || renewal?.code === 'LEASE_LOST') fail();
      const reason = failurePolicy(error);
      // Completion may have succeeded despite a lost acknowledgement.
      // Never fail a claim whose current ownership cannot be established.
      let failure;
      try {
        const current = await master.assertLease(input);
        if (current?.status !== 'processing' || current.eventId !== eventId || current.fence !== input.fence) fail();
        failure = await master.markFailed({ ...input, retryable: !!reason,
          errorCode: reason ?? 'WEBHOOK_RECONCILE' });
      } catch { fail(); }
      fail(failure?.status === 'dead' ? 'BILLING_RECONCILE' : 'BILLING_UNAVAILABLE');
    }
  }

  function processWebhookEvent(event) {
    return track(() => process(event));
  }

  return Object.freeze({ constructEvent, processWebhookEvent,
    handleWebhook: (raw, signature) => track(async () => process(await constructEvent(raw, signature))),
  });
}

module.exports = { createWebhooks };
