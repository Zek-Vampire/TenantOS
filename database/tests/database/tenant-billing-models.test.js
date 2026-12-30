'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  billingModelDefinitions,
  createTenantBillingModelRegistry,
} = require('../../src/models/tenant-billing-model-registry');

const {
  createTenantAuthModelRegistry,
} = require('../../src/models/tenant-auth-model-registry');

const connection = mongoose.createConnection();

const registry = createTenantBillingModelRegistry();
const models = registry.getModels(connection);

const tenantId = new mongoose.Types.ObjectId();

test.after(async () => {
  await connection.destroy();
});

function snapshot(overrides = {}) {
  return {
    id: 'sub_test123',
    itemId: 'si_test123',
    priceId: 'price_test123',
    planName: 'Test billing plan',
    interval: 'month',
    intervalCount: 1,
    currency: 'USD',
    priceCents: 1000,
    status: 'active',
    cancelAtPeriodEnd: false,
    start: 1700000000,
    end: 1702592000,
    meter: {
      id: 'mtr_test123',
      eventName: 'api_requests',
      customerKey: 'stripe_customer_id',
      valueKey: 'value',
    },
    ...overrides,
  };
}

function usage(overrides = {}) {
  return {
    tenantId,
    id: 'request-one',
    metric: 'api_requests',
    quantity: 1,
    subscriptionId: 'sub_test123',
    itemId: 'si_test123',
    meterId: 'mtr_test123',
    start: 1700000000,
    end: 1702592000,
    at: 1700000100,
    method: 'GET',
    path: '/api/v1/projects',
    ...overrides,
  };
}

function batch(overrides = {}) {
  return {
    tenantId,
    id: 'batch-one',
    metric: 'api_requests',
    customerId: 'cus_test123',
    subscriptionId: 'sub_test123',
    itemId: 'si_test123',
    meterId: 'mtr_test123',
    start: 1700000000,
    end: 1702592000,
    candidateIds: ['request-one'],
    ...overrides,
  };
}

test('Registers all eight tenant billing models', () => {
  assert.equal(Object.keys(models).length, 8);
  assert.equal(billingModelDefinitions.length, 8);
});

test('Reuses billing models on the same connection', () => {
  assert.equal(registry.getModels(connection), models);
});

test('Billing models coexist with all five authentication and RBAC models', () => {
  const auth = createTenantAuthModelRegistry()
    .getModels(connection);

  assert.equal(Object.keys(auth).length, 5);
  assert.equal(Object.keys(connection.models).length, 13);

  for (const name of [
    'Membership',
    'Session',
    'Role',
    'Permission',
    'RolePermission',
  ]) {
    assert.ok(auth[name]);
  }
});

test('Billing models remain isolated across tenant connections', async () => {
  const other = mongoose.createConnection();

  try {
    const otherModels = registry.getModels(other);

    for (const name of Object.keys(models)) {
      assert.notEqual(models[name], otherModels[name]);
    }
  } finally {
    await other.destroy();
  }
});

test('BillingAccountState has safe initial defaults', async () => {
  const account = new models.BillingAccountState({
    tenantId,
  });

  await account.validate();

  assert.equal(account.revision, 0);
  assert.equal(account.customerId, null);
  assert.equal(account.subscription, null);
  assert.equal(account.pendingCommit, null);
  assert.equal(account.openReservations.customer, null);
  assert.equal(account.openReservations.subscribe, null);
});

test('BillingAccountState rejects subscription without customer', async () => {
  await assert.rejects(
    new models.BillingAccountState({
      tenantId,
      subscription: snapshot(),
    }).validate()
  );
});

test('BillingAccountState accepts normalized subscription binding', async () => {
  await new models.BillingAccountState({
    tenantId,
    customerId: 'cus_test123',
    subscription: snapshot(),
  }).validate();
});

test('BillingAccountState rejects negative revision', async () => {
  await assert.rejects(
    new models.BillingAccountState({
      tenantId,
      revision: -1,
    }).validate()
  );
});

test('Subscription accepts a normalized metered snapshot', async () => {
  await new models.Subscription({
    tenantId,
    customerId: 'cus_test123',
    sourceRevision: 1,
    ...snapshot(),
  }).validate();
});

test('Subscription supports licensed pricing', async () => {
  await new models.Subscription({
    tenantId,
    customerId: 'cus_test123',
    sourceRevision: 1,
    ...snapshot({ meter: null }),
  }).validate();
});

test('Subscription rejects malformed billing periods', async () => {
  await assert.rejects(
    new models.Subscription({
      tenantId,
      customerId: 'cus_test123',
      sourceRevision: 1,
      ...snapshot({ end: 1700000000 }),
    }).validate()
  );
});

test('Subscription rejects unsupported statuses', async () => {
  await assert.rejects(
    new models.Subscription({
      tenantId,
      customerId: 'cus_test123',
      sourceRevision: 1,
      ...snapshot({ status: 'unknown' }),
    }).validate()
  );
});

test('SubscriptionPeriod preserves historical binding', async () => {
  await new models.SubscriptionPeriod({
    tenantId,
    subscriptionId: 'sub_test123',
    itemId: 'si_test123',
    meterId: 'mtr_test123',
    start: 1700000000,
    end: 1702592000,
    effectiveFromAt: 1700000000000,
    sourceRevision: 1,
    snapshot: snapshot(),
  }).validate();
});

test('UsageRecord accepts a canonical billable event', async () => {
  const event = new models.UsageRecord(usage());

  await event.validate();

  assert.equal(event.batchId, null);
});

test('UsageRecord rejects zero usage quantities', async () => {
  await assert.rejects(
    new models.UsageRecord(
      usage({ quantity: 0 })
    ).validate()
  );
});

test('UsageRecord rejects fractional usage quantities', async () => {
  await assert.rejects(
    new models.UsageRecord(
      usage({ quantity: 1.5 })
    ).validate()
  );
});

test('UsageRecord rejects events before period start', async () => {
  await assert.rejects(
    new models.UsageRecord(
      usage({ at: 1699999999 })
    ).validate()
  );
});

test('UsageRecord rejects events at exclusive period end', async () => {
  await assert.rejects(
    new models.UsageRecord(
      usage({ at: 1702592000 })
    ).validate()
  );
});

test('UsageRecord rejects authentication routes', async () => {
  await assert.rejects(
    new models.UsageRecord(
      usage({ path: '/api/v1/auth/login' })
    ).validate()
  );
});

test('UsageRecord rejects billing routes', async () => {
  await assert.rejects(
    new models.UsageRecord(
      usage({ path: '/api/v1/billing/subscription' })
    ).validate()
  );
});

test('UsageRecord rejects raw URL query strings', async () => {
  await assert.rejects(
    new models.UsageRecord(
      usage({ path: '/api/v1/projects?secret=1' })
    ).validate()
  );
});

test('UsageBatch starts in building state', async () => {
  const row = new models.UsageBatch(batch());

  await row.validate();

  assert.equal(row.status, 'building');
  assert.equal(row.buildSlot, true);
  assert.equal(row.attempt, 0);
  assert.equal(row.firstAttemptAt, null);
});

test('UsageBatch rejects duplicate candidate identifiers', async () => {
  await assert.rejects(
    new models.UsageBatch(batch({
      candidateIds: ['request-one', 'request-one'],
    })).validate()
  );
});

test('UsageBatch rejects more than 500 candidate identifiers', async () => {
  await assert.rejects(
    new models.UsageBatch(batch({
      candidateIds: Array.from(
        { length: 501 },
        (_, index) => 'request-' + index
      ),
    })).validate()
  );
});

test('UsageBatch accepts a completed ready batch', async () => {
  await new models.UsageBatch(batch({
    status: 'ready',
    buildSlot: false,
    events: [usage()],
  })).validate();
});

test('UsageBatch rejects incomplete ready batches', async () => {
  await assert.rejects(
    new models.UsageBatch(batch({
      status: 'ready',
      buildSlot: false,
      events: [],
    })).validate()
  );
});

test('UsageBatch rejects cross-tenant event membership', async () => {
  await assert.rejects(
    new models.UsageBatch(batch({
      status: 'ready',
      buildSlot: false,
      events: [
        usage({
          tenantId: new mongoose.Types.ObjectId(),
        }),
      ],
    })).validate()
  );
});

test('UsageBatch rejects mismatched meter binding', async () => {
  await assert.rejects(
    new models.UsageBatch(batch({
      status: 'ready',
      buildSlot: false,
      events: [
        usage({
          meterId: 'mtr_other',
        }),
      ],
    })).validate()
  );
});

test('UsageBatch rejects incorrect build slot state', async () => {
  await assert.rejects(
    new models.UsageBatch(batch({
      status: 'ready',
      buildSlot: true,
      events: [usage()],
    })).validate()
  );
});

test('WebhookEvent accepts a fenced tenant receipt', async () => {
  await new models.WebhookEvent({
    tenantId,
    eventId: 'evt_test123',
    type: 'customer.subscription.updated',
    customerId: 'cus_test123',
    subscriptionId: 'sub_test123',
    fence: 1,
  }).validate();
});

test('WebhookEvent rejects missing fencing identity', async () => {
  await assert.rejects(
    new models.WebhookEvent({
      tenantId,
      eventId: 'evt_test123',
      type: 'customer.subscription.updated',
      customerId: 'cus_test123',
    }).validate()
  );
});

test('Invoice accepts integer minor-unit amounts', async () => {
  await new models.Invoice({
    tenantId,
    stripeInvoiceId: 'in_test123',
    stripeCustomerId: 'cus_test123',
    currency: 'USD',
    status: 'paid',
    amountDue: 1000,
    amountPaid: 1000,
    amountRemaining: 0,
  }).validate();
});

test('Payment accepts integer minor-unit amounts', async () => {
  await new models.Payment({
    tenantId,
    stripePaymentIntentId: 'pi_test123',
    stripeCustomerId: 'cus_test123',
    currency: 'USD',
    amount: 1000,
    status: 'succeeded',
  }).validate();
});

test('Payment rejects fractional monetary amounts', async () => {
  await assert.rejects(
    new models.Payment({
      tenantId,
      stripePaymentIntentId: 'pi_test123',
      stripeCustomerId: 'cus_test123',
      currency: 'USD',
      amount: 10.5,
      status: 'succeeded',
    }).validate()
  );
});

test('Payment rejects arbitrary payment credentials', () => {
  assert.throws(() => new models.Payment({
    cardNumber: 'not-allowed',
  }));
});

test('All billing schemas define tenant scope', () => {
  for (const model of Object.values(models)) {
    assert.equal(
      model.schema.path('tenantId').options.required,
      true
    );
  }
});

test('All billing schemas have a unique tenant-scoped index', () => {
  for (const model of Object.values(models)) {
    assert.ok(
      model.schema.indexes().some(
        ([fields, options]) =>
          fields.tenantId === 1 &&
          options.unique === true
      ),
      model.modelName
    );
  }
});

test('All billing schemas avoid automatic TTL deletion', () => {
  for (const model of Object.values(models)) {
    for (const [, options] of model.schema.indexes()) {
      assert.equal(options.expireAfterSeconds, undefined);
    }
  }
});

test('Registry rejects invalid connections', () => {
  assert.throws(
    () => registry.getModels(null),
    TypeError
  );
});
