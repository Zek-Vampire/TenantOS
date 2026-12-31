'use strict';

const { isDeepStrictEqual } = require('node:util');
const { randomUUID } = require('node:crypto');
const { aggregate, period, metric, validId } = require('./usage');
const { fail, key, category, inspectPrice } = require('./stripe');
const { accounts, snapshot } = require('./accounts');

const horizon = 23 * 3600000;
const leaseMs = 120000;
const maxAttempts = 8;

async function send(ctx, repo, tenantId, batch) {
  const { stripe, config, now } = ctx;
  const { start, end, itemId, subscriptionId, meterId } = batch;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= end ||
      batch.metric !== metric || !validId(batch.id)) fail('BILLING_CONFLICT');
  const span = { start, end, subscriptionId, itemId, meterId };
  let totals;
  try {
    totals = aggregate(batch.events, tenantId, span);
  } catch {
    // Corrupt or mixed source rows need review, never automatic replay.
    fail('BILLING_CONFLICT');
  }
  const { total, timestamp } = totals;
  const binding = await repo.periodAt({ tenantId, at: timestamp });
  const expected = period(binding?.subscription);
  if (!total || binding.tenantId !== tenantId || Object.keys(span).some(k => span[k] !== expected[k])) {
    fail('BILLING_CONFLICT');
  }
  const accountApi = accounts(ctx, repo, tenantId);
  const account = await accountApi.read();
  if (account.customerId !== batch.customerId || account.subscription?.id !== subscriptionId ||
      account.subscription.itemId !== itemId || account.subscription.meter?.id !== meterId) fail('BILLING_CONFLICT');
  await accountApi.customer(account);
  const plan = await inspectPrice(stripe, config);
  const sub = snapshot(await accountApi.current(account), account.customerId, plan, config.live);
  const meter = plan.meter;
  if (!meter || meter.id !== meterId || sub.itemId !== itemId ||
      !isDeepStrictEqual(meter, binding.subscription.meter) ||
      !isDeepStrictEqual(meter, account.subscription.meter) ||
      !['active', 'trialing'].includes(sub.status)) fail('BILLING_CONFLICT');
  const identifier = key('usage', tenantId, batch.id);
  const payload = { [meter.customerKey]: account.customerId, [meter.valueKey]: String(total) };
  const time = now();
  if (time >= batch.leaseUntil || time - batch.firstAttemptAt >= horizon ||
      timestamp > time / 1000 || timestamp < time / 1000 - 35 * 86400) fail('BILLING_RECONCILE');
  const receipt = await stripe.billing.meterEvents.create({
    event_name: meter.eventName, identifier, timestamp, payload,
  }, { idempotencyKey: identifier });
  if (receipt?.identifier !== identifier || receipt.timestamp !== timestamp || receipt.livemode !== config.live ||
      receipt.event_name !== meter.eventName || receipt.payload?.[meter.customerKey] !== account.customerId ||
      receipt.payload?.[meter.valueKey] !== String(total)) fail('BILLING_RECONCILE');
  return identifier;
}

async function syncTenant(ctx, tenantId) {
  const repo = await ctx.resolve(tenantId);
  const token = randomUUID();
  const now = ctx.now();
  const batch = await repo.claim({ tenantId, metric, token, now, leaseUntil: now + leaseMs, limit: 500 });
  if (batch === null) return { status: 'idle' };
  if (batch?.tenantId !== tenantId || batch.token !== token || !validId(batch.id) ||
      batch.leaseUntil !== now + leaseMs || !Number.isSafeInteger(batch.attempt) || batch.attempt < 1 ||
      !Number.isSafeInteger(batch.firstAttemptAt) || batch.firstAttemptAt > now) fail();
  const claim = { tenantId, token, id: batch.id };
  let identifier;
  try {
    if (batch.attempt > maxAttempts || now - batch.firstAttemptAt >= horizon) fail('BILLING_RECONCILE');
    identifier = await send(ctx, repo, tenantId, batch);
  } catch (error) {
    const reason = error?.code === 'BILLING_RECONCILE' ? 'reconcile' : category(error);
    const failedAt = ctx.now();
    const delay = Math.floor(1000 * 2 ** Math.min(batch.attempt - 1, 7) * (1 + ctx.random()));
    const retry = ['temporary', 'network', 'rate_limit'].includes(reason) &&
      batch.attempt < maxAttempts && failedAt + delay < batch.firstAttemptAt + horizon;
    const status = retry ? 'retrying' : 'failed';
    if (await repo.reject({ ...claim, status, reason, failedAt, nextRetryAt: retry ? failedAt + delay : null }) !== true) fail();
    return { status };
  }
  // If the acknowledgement is lost, only the expired lease may recover this
  // same immutable batch. Never create a replacement or mark Stripe rejected.
  if (await repo.complete({ ...claim, identifier, syncedAt: ctx.now() }) !== true) fail();
  return { status: 'synced' };
}

function scheduler(ctx) {
  let timer;
  let running;
  let stopped = false;
  async function cycle() {
    const ids = await ctx.store.dueTenants({ now: ctx.now(), limit: 100 });
    if (!Array.isArray(ids) || !ids.every(validId)) fail();
    const totals = { synced: 0, retrying: 0, failed: 0, idle: 0, unavailable: 0 };
    for (const id of new Set(ids)) {
      if (stopped) break;
      try { totals[(await syncTenant(ctx, id)).status]++; }
      catch { totals.unavailable++; }
    }
    return totals;
  }
  function runOnce() {
    if (stopped) fail();
    return running ??= cycle().finally(() => { running = undefined; });
  }
  return {
    runOnce,
    start() {
      if (timer || stopped) return;
      timer = setInterval(async () => {
        try {
          const result = await runOnce();
          if (result.failed || result.unavailable) console.error('Billing synchronization requires attention');
        } catch { console.error('Billing synchronization unavailable'); }
      }, ctx.config.intervalMs);
      timer.unref();
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}

module.exports = { syncTenant, scheduler };
