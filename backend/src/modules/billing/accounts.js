'use strict';

const { stripeCurrency, isInvoiceAmount } = require('./currency');
const { isDeepStrictEqual } = require('node:util');
const { fail, key, inspectPrice } = require('./stripe');

const ended = new Set(['canceled', 'incomplete_expired']);
const states = new Set([...ended, 'active', 'incomplete', 'trialing', 'past_due', 'unpaid', 'paused']);
const validTime = n => Number.isSafeInteger(n) && n > 0 && n < 8640000000000;
const iso = seconds => new Date(seconds * 1000).toISOString();

function snapshot(sub, customerId, plan, live) {
  const items = sub?.items?.data;
  if (sub?.customer !== customerId || sub.livemode !== live || !/^sub_[a-zA-Z0-9]+$/.test(sub.id) ||
      !states.has(sub.status) || !Array.isArray(items) || items.length !== 1 || sub.items.has_more ||
      items[0].price?.id !== plan.priceId || !items[0].id) fail('BILLING_CONFLICT');
  const { current_period_start: start, current_period_end: end, id: itemId } = items[0];
  if (!validTime(start) || !validTime(end) || start >= end) fail('BILLING_CONFLICT');
  return { ...plan, id: sub.id, itemId, start, end, status: sub.status,
    cancelAtPeriodEnd: sub.cancel_at_period_end === true };
}

function project(sub) {
  if (!sub) return null;
  const { planName, status, interval, intervalCount, currency, priceCents, cancelAtPeriodEnd } = sub;
  return { planName, status, interval, intervalCount, currency, priceCents, cancelAtPeriodEnd,
    renewsOn: cancelAtPeriodEnd || ended.has(status) ? null : iso(sub.end),
    periodStart: iso(sub.start), periodEnd: iso(sub.end), metered: !!sub.meter, paymentMethod: null };
}

function accounts({ stripe, config, now }, repo, tenantId) {
  async function read() {
    const account = await repo.account({ tenantId });
    if (account?.tenantId !== tenantId || !Number.isSafeInteger(account.revision) || account.revision < 0 ||
        (account.customerId !== null && !/^cus_[a-zA-Z0-9]+$/.test(account.customerId)) ||
        (account.subscription !== null && (!account.customerId || !account.subscription?.id))) fail();
    return account;
  }

  function check(customer, id) {
    if (!/^cus_[a-zA-Z0-9]+$/.test(customer?.id) || customer.deleted || customer.livemode !== config.live ||
        customer.metadata?.tenantId !== tenantId || (id && customer.id !== id)) fail('BILLING_CONFLICT');
    return customer;
  }

  async function customer(account) {
    if (!account.customerId) fail('BILLING_NOT_FOUND');
    return check(await stripe.customers.retrieve(account.customerId), account.customerId);
  }

  async function save(account, patch) {
    const result = await repo.commit({ tenantId, expectedRevision: account.revision, ...patch });
    if (result?.tenantId !== tenantId) fail();
    if (result.duplicate && patch.eventId) return { duplicate: true };
    if (result.applied !== true) fail(patch.eventId ? 'BILLING_UNAVAILABLE' : 'BILLING_CONFLICT');
    return { duplicate: false };
  }

  // Reservations survive restarts. Do not recreate a remote object after
  // Stripe's idempotency retention window if the local receipt went missing.
  async function reserve(account, kind) {
    const fingerprint = key(kind, tenantId, config.live, account.customerId, config.priceId);
    const op = await repo.reserve({ tenantId, kind, fingerprint, expectedRevision: account.revision, now: now() });
    if (op?.tenantId !== tenantId || op.fingerprint !== fingerprint || typeof op.id !== 'string' ||
        !op.id || !Number.isSafeInteger(op.startedAt) ||
        op.startedAt > now() || now() - op.startedAt >= 23 * 3600000) fail('BILLING_RECONCILE');
    return { idempotencyKey: key(tenantId, kind, op.id), reservationId: op.id };
  }

  async function ensureCustomer() {
    const account = await read();
    if (account.customerId) return customer(account);
    const { idempotencyKey, reservationId } = await reserve(account, 'customer');
    const created = check(await stripe.customers.create({ metadata: { tenantId } }, { idempotencyKey }));
    await save(account, { customerId: created.id, operation: 'customer', reservationId });
    return created;
  }

  async function current(account) {
    if (!account.subscription) fail('BILLING_NOT_FOUND');
    const sub = await stripe.subscriptions.retrieve(account.subscription.id);
    if (sub.id !== account.subscription.id || sub.customer !== account.customerId ||
        sub.metadata?.tenantId !== tenantId || sub.livemode !== config.live) fail('BILLING_CONFLICT');
    return sub;
  }

  async function refresh(account, eventId, lease) {
    const sub = await current(account);
    const plan = await inspectPrice(stripe, config);
    const subscription = snapshot(sub, account.customerId, plan, config.live);
    if (!eventId && isDeepStrictEqual(account.subscription, subscription)) return { subscription };
    const patch = { subscription };
    if (eventId !== undefined) {
      if (!lease?.claim || typeof lease.assert !== 'function') fail('BILLING_RECONCILE');
      await lease.assert();
      patch.eventId = eventId;
      patch.webhookClaim = lease.claim;
    }
    const receipt = await save(account, patch);
    return { subscription, ...receipt };
  }

  async function subscribe() {
    const plan = await inspectPrice(stripe, config);
    const mapped = await ensureCustomer();
    const account = await read();
    if (mapped.id !== account.customerId) fail('BILLING_CONFLICT');
    if (account.subscription) {
      const previous = await current(account);
      if (!ended.has(previous.status)) {
        const subscription = snapshot(previous, mapped.id, plan, config.live);
        if (!isDeepStrictEqual(account.subscription, subscription)) await save(account, { subscription });
        return project(subscription);
      }
    }
    const { idempotencyKey, reservationId } = await reserve(account, 'subscribe');
    const created = await stripe.subscriptions.create({
      customer: mapped.id, items: [{ price: config.priceId }], metadata: { tenantId },
      payment_behavior: 'default_incomplete',
    }, { idempotencyKey });
    if (created.metadata?.tenantId !== tenantId) fail('BILLING_CONFLICT');
    const subscription = snapshot(created, mapped.id, plan, config.live);
    await save(account, { subscription, operation: 'subscribe', reservationId });
    return project(subscription);
  }

  async function cancelSubscription() {
    const account = await read();
    await customer(account);
    const sub = await current(account);
    const plan = await inspectPrice(stripe, config);
    const existing = snapshot(sub, account.customerId, plan, config.live);
    if (!['active', 'trialing', 'past_due'].includes(existing.status)) fail('BILLING_CONFLICT');
    const updated = existing.cancelAtPeriodEnd ? sub : await stripe.subscriptions.update(sub.id,
      { cancel_at_period_end: true }, { idempotencyKey: key(tenantId, 'cancel', sub.id, account.revision) });
    const subscription = snapshot(updated, account.customerId, plan, config.live);
    if (subscription.id !== sub.id || !subscription.cancelAtPeriodEnd) fail('BILLING_CONFLICT');
    await save(account, { subscription });
    return project(subscription);
  }

  async function openPortal() {
    const { id } = await customer(await read());
    const session = await stripe.billingPortal.sessions.create({ customer: id, return_url: config.returnUrl });
    if (session.customer !== id || URL.parse(session.url)?.protocol !== 'https:') fail();
    return { url: session.url };
  }

  async function listInvoices() {
    const { id } = await customer(await read());
    const page = await stripe.invoices.list({ customer: id, limit: 50 });
    if (!Array.isArray(page?.data) || typeof page.has_more !== 'boolean') fail();
    const invoices = page.data.map(row => {
      const currency = stripeCurrency(row.currency);
      if (!/^in_[a-zA-Z0-9]+$/.test(row.id) || !currency ||
          !['draft', 'open', 'paid', 'uncollectible', 'void'].includes(row.status) ||
          row.customer !== id || row.livemode !== config.live || !validTime(row.created) ||
          !isInvoiceAmount(row.amount_due) || !isInvoiceAmount(row.amount_paid)) fail();
      return { id: row.id, status: row.status, created: iso(row.created), amountDue: row.amount_due,
        amountPaid: row.amount_paid, currency };
    });
    return { invoices, hasMore: page.has_more };
  }

  return { read, customer, current, refresh, subscribe, cancelSubscription, openPortal, listInvoices,
    async getSubscription() {
      const account = await read();
      if (!account.subscription) return null;
      await customer(account);
      return project((await refresh(account)).subscription);
    },
    async webhook(event, lease) {
      if (!event?.id || !lease?.claim) fail('BILLING_RECONCILE');
      const account = await read();
      if (!account.customerId) fail('BILLING_NOT_FOUND');
      if (account.customerId !== event.customer) fail('BILLING_CONFLICT');
      if (await repo.received({ tenantId, eventId: event.id }) === true) return { duplicate: true };
      if (!account.subscription) fail('BILLING_NOT_FOUND');
      if (account.subscription.id !== event.subscription) fail('BILLING_CONFLICT');
      await customer(account);
      const { duplicate } = await refresh(account, event.id, lease);
      return { duplicate };
    },
  };
}

module.exports = { accounts, iso, snapshot };
