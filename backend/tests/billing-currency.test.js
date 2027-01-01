'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./fixtures/billing');
const { getBillingCurrencyExponent, stripeCurrency } = require('../src/modules/billing/currency');

const invalid = { code: 'BILLING_CONFIGURATION_ERROR' };
const unavailable = { code: 'BILLING_UNAVAILABLE' };

for (const [code, exponent, amount] of [['USD', 2, 14900], ['INR', 2, 14950], ['JPY', 0, 500]]) {
  test(code + ' preserves provider minor units for licensed and metered prices and signed invoices', async () => {
    const raw = code.toLowerCase();
    assert.equal(getBillingCurrencyExponent(raw), exponent);
    assert.equal(getBillingCurrencyExponent(code), exponent);
    assert.equal(stripeCurrency(raw), code);
    for (const type of ['licensed', 'metered']) {
      const f = fixture();
      f.price.currency = raw;
      f.price.unit_amount = amount;
      f.price.recurring.usage_type = type;
      const sub = await f.api.subscribe(f.actor);
      assert.equal(sub.currency, code);
      assert.equal(sub.priceCents, amount);
      assert.equal(sub.metered, type === 'metered');
      const base = f.stripe.invoices.list().data[0];
      f.stripe.invoices.list = () => ({ has_more: true, data: [
        { ...base, currency: raw, amount_due: -amount, amount_paid: 0 },
        { ...base, id: 'in_next', currency: raw, amount_due: amount, amount_paid: -1 },
      ] });
      const page = await f.api.listInvoices(f.actor);
      assert.equal(page.hasMore, true);
      assert.deepEqual(page.invoices.map(i => [i.currency, i.amountDue, i.amountPaid]),
        [[code, -amount, 0], [code, amount, -1]]);
    }
  });
}

const unsupported = ['eur', 'zzz', 'krw', 'isk', 'ugx', 'twd', 'huf', 'UsD', ' usd', 'usd ', 'us', 'usd1',
  'u$d', 'ｕｓｄ', null, undefined, 123, ['usd'], {}, ''];
test('unknown codes, unapproved zero-decimal currencies and special cases fail before Stripe writes', async () => {
  for (const value of [...unsupported, 'USD']) {
    if (value !== 'USD') assert.equal(getBillingCurrencyExponent(value), undefined);
    const f = fixture();
    f.price.currency = value;
    await assert.rejects(f.api.subscribe(f.actor), invalid);
    assert.deepEqual(f.calls, []);
    assert.equal(f.account.customerId, null);
  }
});

const badAmounts = [undefined, 1.25, '100', false, {}, NaN, Infinity, 2 ** 53, -(2 ** 53)];
test('price preserves explicit null, zero and safe integer boundaries without coercion', async () => {
  for (const amount of [null, 0, Number.MAX_SAFE_INTEGER]) {
    const f = fixture();
    f.price.unit_amount = amount;
    assert.equal((await f.api.subscribe(f.actor)).priceCents, amount);
  }
  for (const amount of [...badAmounts, -1]) {
    const f = fixture();
    f.price.unit_amount = amount;
    await assert.rejects(f.api.subscribe(f.actor), invalid);
    assert.deepEqual(f.calls, []);
  }
});

test('invoice rows fail closed on either missing or unsafe amount, unsupported currency or missing pagination', async () => {
  const f = fixture();
  await f.api.subscribe(f.actor);
  const base = f.stripe.invoices.list().data[0];
  for (const patch of [...unsupported.map(currency => ({ currency })),
    ...[null, ...badAmounts].flatMap(value => [{ amount_due: value }, { amount_paid: value }])]) {
    f.stripe.invoices.list = () => ({ has_more: false, data: [base, { ...base, id: 'in_bad', ...patch }] });
    await assert.rejects(f.api.listInvoices(f.actor), unavailable);
  }
  f.stripe.invoices.list = () => ({ data: [] });
  await assert.rejects(f.api.listInvoices(f.actor), unavailable);
});

test('billing calls allow only the verified principal and enforce read and update independently', async () => {
  const f = fixture();
  const keys = ['priceId', 'subscriptionId', 'customerId', 'email', 'successUrl', 'cancelUrl', 'name',
    'quantity', 'metric', 'periodStart', 'periodEnd', 'idempotencyKey', 'options', 'returnUrl', 'tenantId'];
  const denied = { code: 'BILLING_FORBIDDEN' };
  for (const [name, operation] of Object.entries(f.api)) {
    for (const key of keys) await assert.rejects(operation({ ...f.actor, [key]: 'bad' }), denied);
    const permission = ['getSubscription', 'getUsage', 'listInvoices'].includes(name) ? 'read' : 'update';
    f.permissions.delete(permission);
    await assert.rejects(operation(f.actor), denied);
    f.permissions.add(permission);
  }
  assert.equal(f.calls.length, 0);
});
