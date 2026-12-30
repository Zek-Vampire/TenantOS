'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  billingCustomerSchema,
  createBillingCustomerModel,
} = require('../../src/models/billing-customer.model');

const {
  WEBHOOK_STATUSES,
  webhookIdempotencySchema,
  createWebhookIdempotencyModel,
} = require('../../src/models/webhook-idempotency.model');

const connection = mongoose.createConnection();

const BillingCustomer =
  createBillingCustomerModel(connection);

const WebhookIdempotency =
  createWebhookIdempotencyModel(connection);

test.after(async () => {
  await connection.destroy();
});

function customer(overrides = {}) {
  return new BillingCustomer({
    tenantId: new mongoose.Types.ObjectId(),
    customerId: 'cus_test123',
    livemode: false,
    ...overrides,
  });
}

function webhook(overrides = {}) {
  return new WebhookIdempotency({
    eventId: 'evt_test123',
    type: 'customer.subscription.updated',
    livemode: false,
    fingerprint: 'a'.repeat(64),
    customerId: 'cus_test123',
    subscriptionId: 'sub_test123',
    ...overrides,
  });
}

function hasUniqueIndex(schema, keys) {
  return schema.indexes().some(([fields, options]) => {
    return options.unique === true &&
      JSON.stringify(fields) === JSON.stringify(keys);
  });
}

test('BillingCustomer accepts a valid trusted mapping', async () => {
  await customer().validate();
});

test('BillingCustomer requires tenant ownership', async () => {
  await assert.rejects(
    customer({ tenantId: null }).validate()
  );
});

test('BillingCustomer rejects invalid tenant identifiers', async () => {
  await assert.rejects(
    customer({ tenantId: 'invalid' }).validate()
  );
});

test('BillingCustomer requires a Stripe customer identifier', async () => {
  await assert.rejects(
    customer({ customerId: null }).validate()
  );
});

test('BillingCustomer rejects malformed customer identifiers', async () => {
  await assert.rejects(
    customer({ customerId: 'sub_wrong' }).validate()
  );
});

test('BillingCustomer requires explicit Stripe mode', async () => {
  await assert.rejects(
    customer({ livemode: undefined }).validate()
  );
});

test('BillingCustomer supports test and live mode', async () => {
  await customer({ livemode: false }).validate();
  await customer({ livemode: true }).validate();
});

test('BillingCustomer defines immutable ownership fields', () => {
  for (const field of ['tenantId', 'customerId', 'livemode']) {
    assert.equal(
      billingCustomerSchema.path(field).options.immutable,
      true
    );
  }
});

test('BillingCustomer uniquely indexes tenant ownership', () => {
  assert.equal(
    hasUniqueIndex(billingCustomerSchema, { tenantId: 1 }),
    true
  );
});

test('BillingCustomer uniquely indexes Stripe customer identity', () => {
  assert.equal(
    hasUniqueIndex(billingCustomerSchema, { customerId: 1 }),
    true
  );
});

test('BillingCustomer rejects arbitrary payment credentials', () => {
  assert.throws(() => customer({
    cardNumber: 'not-allowed',
  }));
});

test('WebhookIdempotency has safe initial processing state', async () => {
  const row = webhook();

  await row.validate();

  assert.equal(row.status, 'pending');
  assert.equal(row.attempts, 0);
  assert.equal(row.fence, 0);
  assert.equal(row.tenantId, null);
  assert.equal(row.leaseOwner, null);
  assert.equal(row.leaseToken, null);
  assert.equal(row.leaseExpiresAt, null);
});

test('WebhookIdempotency requires event identity', async () => {
  await assert.rejects(
    webhook({ eventId: null }).validate()
  );
});

test('WebhookIdempotency rejects malformed event identity', async () => {
  await assert.rejects(
    webhook({ eventId: 'cus_wrong' }).validate()
  );
});

test('WebhookIdempotency requires a trusted event type', async () => {
  await assert.rejects(
    webhook({ type: null }).validate()
  );
});

test('WebhookIdempotency rejects malformed fingerprints', async () => {
  await assert.rejects(
    webhook({ fingerprint: 'bad' }).validate()
  );
});

test('WebhookIdempotency requires explicit Stripe mode', async () => {
  await assert.rejects(
    webhook({ livemode: undefined }).validate()
  );
});

test('WebhookIdempotency rejects unsupported processing statuses', async () => {
  await assert.rejects(
    webhook({ status: 'unknown' }).validate()
  );
});

test('WebhookIdempotency defines all five lifecycle statuses', () => {
  assert.deepEqual(WEBHOOK_STATUSES, [
    'pending',
    'processing',
    'failed',
    'completed',
    'dead',
  ]);
});

test('WebhookIdempotency rejects negative attempt counts', async () => {
  await assert.rejects(
    webhook({ attempts: -1 }).validate()
  );
});

test('WebhookIdempotency rejects fractional attempt counts', async () => {
  await assert.rejects(
    webhook({ attempts: 1.5 }).validate()
  );
});

test('WebhookIdempotency rejects unsafe fencing values', async () => {
  await assert.rejects(
    webhook({
      fence: Number.MAX_SAFE_INTEGER + 1,
    }).validate()
  );
});

test('WebhookIdempotency rejects invalid lease timestamps', async () => {
  await assert.rejects(
    webhook({ leaseExpiresAt: -1 }).validate()
  );
});

test('WebhookIdempotency rejects malformed lease tokens', async () => {
  await assert.rejects(
    webhook({ leaseToken: 'invalid' }).validate()
  );
});

test('WebhookIdempotency accepts a UUID lease token', async () => {
  await webhook({
    status: 'processing',
    attempts: 1,
    fence: 1,
    leaseOwner: 'worker-one',
    leaseToken: '12345678-1234-4234-8234-123456789abc',
    leaseExpiresAt: Date.now() + 60000,
  }).validate();
});

test('WebhookIdempotency rejects raw webhook payload fields', () => {
  assert.throws(() => webhook({
    rawPayload: 'not-allowed',
  }));
});

test('WebhookIdempotency rejects signature storage', () => {
  assert.throws(() => webhook({
    stripeSignature: 'not-allowed',
  }));
});

test('WebhookIdempotency uniquely indexes event identity', () => {
  assert.equal(
    hasUniqueIndex(
      webhookIdempotencySchema,
      { eventId: 1 }
    ),
    true
  );
});

test('WebhookIdempotency indexes retry and expired lease discovery', () => {
  const indexes = webhookIdempotencySchema.indexes();

  assert.ok(indexes.some(([fields]) =>
    fields.status === 1 && fields.nextRetryAt === 1
  ));

  assert.ok(indexes.some(([fields]) =>
    fields.status === 1 && fields.leaseExpiresAt === 1
  ));
});

test('Billing schemas do not activate automatic TTL retention', () => {
  for (const schema of [
    billingCustomerSchema,
    webhookIdempotencySchema,
  ]) {
    for (const [, options] of schema.indexes()) {
      assert.equal(options.expireAfterSeconds, undefined);
    }
  }
});

test('Billing schemas disable automatic index and collection creation', () => {
  for (const schema of [
    billingCustomerSchema,
    webhookIdempotencySchema,
  ]) {
    assert.equal(schema.options.autoIndex, false);
    assert.equal(schema.options.autoCreate, false);
  }
});

test('Webhook lease credentials are excluded from ordinary queries', () => {
  assert.equal(
    webhookIdempotencySchema.path('leaseToken').options.select,
    false
  );

  assert.equal(
    webhookIdempotencySchema.path('leaseOwner').options.select,
    false
  );
});

test('Master billing factories reuse connection-local models', () => {
  assert.equal(
    createBillingCustomerModel(connection),
    BillingCustomer
  );

  assert.equal(
    createWebhookIdempotencyModel(connection),
    WebhookIdempotency
  );
});

test('Master billing models remain separate across connections', async () => {
  const otherConnection = mongoose.createConnection();

  try {
    assert.notEqual(
      createBillingCustomerModel(otherConnection),
      BillingCustomer
    );

    assert.notEqual(
      createWebhookIdempotencyModel(otherConnection),
      WebhookIdempotency
    );
  } finally {
    await otherConnection.destroy();
  }
});

test('Master billing factories reject invalid connections', () => {
  assert.throws(
    () => createBillingCustomerModel(null),
    TypeError
  );

  assert.throws(
    () => createWebhookIdempotencyModel(null),
    TypeError
  );
});
