'use strict';

// Run against a combined snapshot. M2 services and M3 normalizers are real.
// Only storage and Stripe responses are simulated.
const test = require('node:test');
const assert = require('node:assert/strict');
const { isDeepStrictEqual, inspect } = require('node:util');
const { fixture } = require('../tests/fixtures/billing');

let metrics, contract;
test.before(async () => {
  metrics = await import('../../frontend/src/features/billing/metrics.js');
  contract = await import('../../frontend/src/features/billing/billingContract.js');
});

function field(projection, name, expected, actual) {
  if (isDeepStrictEqual(actual, expected)) return;
  const kind = expected === null ? 'NULLABILITY LOSS' :
    name === 'hasMore' ? 'PAGINATION METADATA LOSS' : 'FIELD OR VALUE LOSS';
  assert.fail(['M3 BILLING CONTRACT FAILURE', 'Projection: ' + projection, 'Field: ' + name,
    'M2 expected: ' + inspect(expected), 'M3 received: ' + inspect(actual), 'Classification: ' + kind,
    'Owner: M3', 'Required action: Preserve the original ' + name + ' value, including explicit nulls.'].join('\n'));
}

function fields(projection, expected, actual, keys) {
  for (const key of keys) {
    assert.ok(Object.hasOwn(expected, key), 'Missing M2 field ' + projection + '.' + key);
    field(projection, key, expected[key], actual?.[key]);
  }
}

const subscriptionKeys = ['planName', 'status', 'interval', 'intervalCount', 'currency', 'priceCents',
  'metered', 'cancelAtPeriodEnd', 'renewsOn', 'periodStart', 'periodEnd', 'paymentMethod'];
for (const status of ['active', 'trialing', 'incomplete', 'incomplete_expired', 'past_due', 'unpaid', 'paused',
  'canceled', 'licensed', 'scheduled']) {
  test('Subscription preserves all M2 fields for ' + status, async () => {
    const f = fixture();
    if (status === 'licensed') {
      f.price.recurring.usage_type = 'licensed';
      f.price.recurring.interval_count = 3;
      f.price.unit_amount = 14900;
    } else if (status !== 'scheduled') f.sub.status = status;
    await f.api.subscribe(f.actor);
    if (status === 'scheduled') await f.api.cancelSubscription(f.actor);
    const dto = await f.api.getSubscription(f.actor);
    assert.equal(dto.status, ['scheduled', 'licensed'].includes(status) ? 'active' : status);
    assert.equal(dto.metered, status !== 'licensed');
    assert.equal(dto.priceCents, dto.metered ? null : 14900);
    assert.equal(dto.paymentMethod, null);
    assert.equal(dto.cancelAtPeriodEnd, status === 'scheduled');
    if (['scheduled', 'incomplete_expired', 'canceled'].includes(status)) assert.equal(dto.renewsOn, null);
    for (const normalize of [contract.normalizeNullableSubscription, metrics.cleanSubscription]) {
      fields('Subscription', dto, normalize(structuredClone(dto)), subscriptionKeys);
    }
  });
}

test('Subscription distinguishes no plan from invalid data', async () => {
  const f = fixture();
  const dto = await f.api.getSubscription(f.actor);
  assert.equal(dto, null);
  assert.equal(contract.normalizeNullableSubscription(dto), null);
  assert.equal(metrics.cleanSubscription(dto), null);
  assert.throws(() => contract.normalizeNullableSubscription({ planName: ' ' }), { code: 'INVALID_BILLING_RESPONSE' });
  assert.equal(metrics.cleanSubscription({}), null);
});

async function usage(syncStatus, lastSyncedAt, empty = false) {
  const f = fixture();
  await f.api.subscribe(f.actor);
  if (!empty) {
    await f.record('earlier', { completedAt: f.start * 1000 });
    await f.record('today', { method: 'POST', path: '/api/v1/tasks' });
    f.rows[1].quantity = 10000000;
  }
  const read = f.repo.usage;
  f.repo.usage = async input => ({ ...await read(input), syncStatus, lastSyncedAt });
  return f.api.getUsage(f.actor);
}

function checkUsage(dto) {
  const view = metrics.cleanUsage(structuredClone(dto));
  fields('Usage', dto, view, ['metric', 'periodStart', 'periodEnd', 'usedRequests', 'syncStatus']);
  for (const name of ['includedRequests', 'seatsIncluded', 'seatsUsed', 'retryCount', 'attempts', 'nextRetryAt']) {
    assert.ok(view[name] == null, 'M3 invented ' + name);
  }
  for (const [key, keys] of [['daily', ['date', 'requests']], ['endpoints', ['method', 'path', 'requests']]]) {
    field('Usage', key + '.length', dto[key].length, view[key]?.length);
    dto[key].forEach((row, i) => {
      const match = key === 'daily' ? view.daily[i] :
        view.endpoints.find(item => item.path === row.path && item.method === row.method);
      fields('Usage.' + key + '[' + i + ']', row, match ?? view[key][i], keys);
    });
  }
  field('Usage', 'lastSyncedAt', dto.lastSyncedAt, view.lastSyncedAt);
}

for (const status of ['pending', 'syncing', 'retrying', 'failed', 'synced']) {
  test('Usage preserves ' + status + ', UTC buckets and high-volume endpoints', async () => {
    const dto = await usage(status, Date.UTC(2026, 1, 4, 11));
    assert.equal(dto.usedRequests, 10000001);
    assert.equal(dto.lastSyncedAt, '2026-02-04T11:00:00.000Z');
    assert.deepEqual(dto.daily.map(row => row.date), ['2026-02-01', '2026-02-04']);
    checkUsage(dto);
  });
}

test('Usage preserves zero, empty rows and explicit null lastSyncedAt', async () => {
  const dto = await usage('pending', null, true);
  assert.equal(dto.usedRequests, 0);
  assert.deepEqual(dto.daily, []);
  assert.deepEqual(dto.endpoints, []);
  assert.equal(dto.lastSyncedAt, null);
  checkUsage(dto);
});

test('Usage rejects malformed data, unsafe totals, invalid metrics and timestamps', async () => {
  const dto = await usage('failed', null);
  assert.equal(metrics.cleanUsage(null), null);
  assert.equal(metrics.cleanUsage({}), null);
  const invalid = metrics.cleanUsage({ ...dto, metric: 'spoof', periodStart: 'bad', lastSyncedAt: 'bad',
    usedRequests: Number.MAX_SAFE_INTEGER + 1 });
  for (const key of ['metric', 'periodStart', 'lastSyncedAt', 'usedRequests']) assert.ok(invalid[key] == null, key);
  assert.ok(invalid.dataQuality.invalidMetric);
});

test('Usage flags duplicate dates and endpoints without inflating counts', async () => {
  const dto = await usage('synced', null);
  dto.daily.push(dto.daily[0]);
  dto.endpoints.push(dto.endpoints[0]);
  const view = metrics.cleanUsage(dto);
  assert.ok(view.dataQuality.duplicateDailyDates.length);
  assert.ok(view.dataQuality.duplicateEndpoints.length);
  assert.equal(view.usedRequests, dto.usedRequests);
  assert.ok(view.endpoints.find(row => row.path === dto.endpoints[0].path)?.requests == null);
  assert.ok(view.daily.find(row => row.date === dto.daily[0].date)?.requests == null);
});

const invoiceKeys = ['id', 'status', 'created', 'amountDue', 'amountPaid', 'currency'];
for (const [name, more, rows] of [
  ['empty', false, []], ['paid', false, [['paid', 100, 100]]], ['open', true, [['open', 120, 0]]],
  ['signed and partial payments', true, [['open', 150, 40], ['draft', -50, -20],
    ['uncollectible', 999, 0], ['void', 0, 0]]],
]) {
  test('InvoicePage preserves ' + name + ' and hasMore=' + more, async () => {
    const f = fixture();
    await f.api.subscribe(f.actor);
    const base = f.stripe.invoices.list().data[0];
    f.stripe.invoices.list = () => ({ has_more: more, data: rows.map(([status, due, paid], i) =>
      ({ ...base, id: 'in_' + i, status, amount_due: due, amount_paid: paid })) });
    const dto = await f.api.listInvoices(f.actor);
    const page = contract.normalizeInvoicePageEnvelope({ success: true, data: structuredClone(dto) });
    field('InvoicePage', 'hasMore', more, page.hasMore);
    field('InvoicePage', 'invoices.length', rows.length, page.invoices.length);
    rows.forEach(([, due, paid], i) => {
      assert.equal(dto.invoices[i].amountDue, due);
      assert.equal(dto.invoices[i].amountPaid, paid);
      const row = page.invoices[i];
      fields('Invoice[' + i + ']', dto.invoices[i], row, invoiceKeys);
      for (const key of ['periodStart', 'periodEnd', 'pdfUrl', 'hostedInvoiceUrl', 'invoicePdf', 'amountCents']) {
        assert.ok(row[key] == null, 'M3 invented ' + key);
      }
    });
  });
}

test('Invoice rejects duplicate IDs and malformed envelopes', () => {
  const row = { id: 'in_duplicate', created: '2026-02-01T00:00:00Z', amountDue: 1, amountPaid: 0 };
  for (const input of [null, { invoices: {} }, { invoices: [row, row], hasMore: false }]) {
    assert.throws(() => contract.normalizeInvoicePageEnvelope(input), { code: 'INVALID_BILLING_RESPONSE' });
  }
});

test('Invoice invalid or missing amounts and dates stay unavailable', () => {
  for (const created of [undefined, 'bad']) {
    const row = contract.normalizeInvoiceDto({ id: 'in_invalid', status: 'bad', amountPaid: 2 ** 53,
      currency: '12', created });
    assert.equal(row.status, 'unknown');
    for (const name of ['currency', 'created', 'amountDue', 'amountPaid']) assert.equal(row[name], null);
  }
});

test('Usage keeps distinct canonical routes beyond the first 160 characters', async () => {
  const f = fixture();
  await f.api.subscribe(f.actor);
  const prefix = '/api/v1/' + 'resource/'.repeat(18);
  await f.record('a', { path: prefix + 'first' });
  await f.record('b', { path: prefix + 'second' });
  const dto = await f.api.getUsage(f.actor);
  assert.equal(dto.endpoints.length, 2);
  checkUsage(dto);
});
