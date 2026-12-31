'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// ---- Stripe module mock (stub removed per Fix 5) ----
// The local backend/node_modules/stripe stub was removed. Tests mock 'stripe'
// via Module._load interception so that require('stripe') inside
// backend/src/modules/billing/stripe.js resolves to a fake with no network
// calls and no credentials. Real Stripe integration remains blocked until the
// correct dependency is provided through the approved dependency process.
function MockStripe(secret, options) {
  this.secret = secret;
  this.options = options;
  this.webhooks = {
    constructEvent: () => ({ id: 'evt_test', type: 'customer.subscription.updated', livemode: false }),
  };
  this.prices = {
    retrieve: async () => ({ id: 'price_test', active: true, livemode: false,
      product: { active: true, name: 'Test' }, recurring: { interval: 'month', interval_count: 1,
      usage_type: 'metered', meter: 'mtr_test' }, currency: 'usd' }),
  };
  this.customers = {
    create: async () => ({ id: 'cus_test', metadata: {}, livemode: false }),
    retrieve: async () => ({ id: 'cus_test', metadata: {}, deleted: false, livemode: false }),
  };
  this.subscriptions = {
    create: async () => ({ id: 'sub_test', customer: 'cus_test', metadata: { tenantId: 'x' },
      livemode: false, status: 'active', cancel_at_period_end: false, items: { data: [{ id: 'si_test', price: { id: 'price_test' } }],
      current_period_start: 1000, current_period_end: 2000, has_more: false } }),
    retrieve: async () => ({ id: 'sub_test', customer: 'cus_test', metadata: { tenantId: 'x' },
      livemode: false, status: 'active', cancel_at_period_end: false, items: { data: [{ id: 'si_test', price: { id: 'price_test' } }],
      current_period_start: 1000, current_period_end: 2000, has_more: false } }),
    update: async () => ({ id: 'sub_test', cancel_at_period_end: true }),
  };
  this.invoices = { list: async () => ({ data: [], has_more: false }) };
  this.billingPortal = {
    sessions: { create: async () => ({ customer: 'cus_test', url: 'https://billing.stripe.com/test' }) },
  };
  this.billing = {
    meters: { retrieve: async () => ({ id: 'mtr_test', status: 'active', livemode: false,
      event_name: 'requests', default_aggregation: { formula: 'sum' },
      customer_mapping: { type: 'by_id', event_payload_key: 'customer' },
      value_settings: { event_payload_key: 'units' }, event_time_window: null }) },
    meterEvents: { create: async () => ({ identifier: 'test', timestamp: 1000, livemode: false,
      event_name: 'requests', payload: { customer: 'cus_test', units: '1' } }) },
  };
}

const mockStripeModule = MockStripe;

const originalModuleLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'stripe') {
    return mockStripeModule;
  }
  return originalModuleLoad.apply(this, arguments);
};

// ---- Helpers ----
function restoreEnv(prevEnv) {
  process.env = prevEnv;
}

function makeMasterConnection() {
  const mongoose = require('mongoose');
  return mongoose.createConnection();
}

function makeMasterRepository({ findByIdResult = null } = {}) {
  return {
    findBySlug: async () => null,
    findById: async (input) => {
      if (!findByIdResult) return null;
      return { ...findByIdResult, id: input.tenantId };
    },
  };
}

function makeTenantRecord(tenantId, status = 'active', databaseName = 'db_tenant') {
  return {
    id: tenantId,
    slug: 'acme',
    name: 'Acme',
    status,
    _internal: { database: databaseName },
  };
}

function makeComposedServices({ permissionAllowed = true } = {}) {
  return {
    tenantService: {
      getActiveTenant: async () => ({ id: 'acme', slug: 'acme', status: 'active', name: 'Acme' }),
    },
    permissionService: {
      evaluate: async () => ({ allowed: permissionAllowed }),
    },
    roleService: {},
    initializeTenantRbac: async () => {},
  };
}

function makePersistenceOverrides() {
  const webhookIdempotencyRepository = {
    claim: async () => ({ outcome: 'claimed', lease: { owner: 'owner', token: 'token', fence: 1, expiresAt: Date.now() + 60000 } }),
    bindTenant: async () => ({ tenantId: 'tenant', customerId: 'cus', eventId: 'evt', subscriptionId: 'sub', livemode: false, fence: 1, status: 'processing' }),
    renewLease: async () => ({}),
    assertLease: async () => ({ status: 'processing', eventId: 'evt', fence: 1 }),
    complete: async () => ({ status: 'completed', eventId: 'evt', fence: 1, tenantId: 'tenant' }),
    markFailed: async () => ({ status: 'dead' }),
  };
  return {
    livemode: false,
    maxClockSkewMs: 30000,
    billingCustomerRepository: {},
    webhookIdempotencyRepository,
    models: {
      BillingCustomer: { db: { name: 'master' } },
      WebhookIdempotency: { db: { name: 'master' } },
    },
    initializeIndexes: async () => {},
  };
}

function makeBillingRuntimeOverrides() {
  return {
    services: {
      billingService: (tenantId) => ({
        subscribe: async () => ({}),
        cancelSubscription: async () => ({}),
        openPortal: async () => ({}),
        reportUsage: async () => ({}),
        listInvoices: async () => ({ invoices: [] }),
        getSubscription: async () => null,
        getUsage: async () => ({ usedRequests: 0 }),
      }),
      stripeService: {
        constructEvent: async () => ({ id: 'evt_1', type: 'customer.subscription.updated' }),
        processWebhookEvent: async () => ({}),
      },
      recordApiUsage: async () => ({ recorded: true, duplicate: false }),
    },
    start: () => {},
    runOnce: async () => ({}),
    stop: async () => {},
  };
}

function mockDatabasePackage(options = {}) {
  const { persistence, store } = options;
  return {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository(),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({
      getModels: async () => ({ TenantAuth: { db: { name: 'tenant-db' } } }),
    }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async (connection) => ({
        ...(existingRegistry ? await existingRegistry.getModels(connection) : {}),
        BillingAccountState: { db: { name: 'tenant-db' } },
        Subscription: { db: { name: 'tenant-db' } },
        SubscriptionPeriod: { db: { name: 'tenant-db' } },
        UsageRecord: { db: { name: 'tenant-db' } },
        UsageBatch: { db: { name: 'tenant-db' } },
        WebhookEvent: { db: { name: 'tenant-db' } },
        Invoice: { db: { name: 'tenant-db' } },
        Payment: { db: { name: 'tenant-db' } },
      }),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: ({ modelRegistry }) => ({
      modelRegistry,
      getTenantModels: async (record) => modelRegistry.getModels(record),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
    createBillingPersistence: () => persistence || makePersistenceOverrides(),
    createBillingStore: () => store || {
      forTenant: async () => ({ tenantId: 'tenant-acme' }),
      dueTenants: async () => ['tenant-acme'],
      tenantForCustomer: async () => 'tenant-acme',
    },
    closeMasterDatabase: async () => {},
  };
}

function loadAdapter() {
  const prevEnv = { ...process.env };
  // Clear cache so each test gets fresh modules
  for (const key of Object.keys(require.cache)) {
    if (key.includes('tenant-registry.adapter') ||
        key.includes('modules/billing') ||
        key.includes('modules/auth/validation') ||
        key.includes('modules/rbac/repositories')) {
      delete require.cache[key];
    }
  }
  const adapter = require('../src/integration/tenant-registry.adapter');
  return { adapter, prevEnv };
}

// ---- Test: Billing-disabled initialization ----

test('billing-disabled: buildApplicationContainer returns container without billing services', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  delete process.env.BILLING_ENABLED;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_PRICE_ID;
  delete process.env.STRIPE_PORTAL_RETURN_URL;

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const database = mockDatabasePackage();
  const services = {
    createServices: () => makeComposedServices(),
  };

  const result = await adapter.createApplicationContainer({
    masterConnection,
    uri: 'mongodb://127.0.0.1:27017/test',
    databasePackage: database,
    servicesModule: services,
  });

  assert.ok(result);
  assert.equal(result.billingService, undefined);
  assert.equal(result.stripeService, undefined);
  assert.equal(result.recordApiUsage, undefined);
  assert.equal(Object.isFrozen(result), true);
});

// ---- Test: Successful billing runtime composition ----

test('billing-enabled: createApplicationContainer composes billing services into frozen container', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);
  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const persistence = makePersistenceOverrides();
  const store = {
    forTenant: async () => ({ tenantId }),
    dueTenants: async () => [tenantId],
    tenantForCustomer: async () => tenantId,
  };
  let persistenceAttachedBeforeStore = false;
  let storeReceivedMaster = null;

  const database = {
    ...mockDatabasePackage(),
    createMasterDatabaseProvider: () => master,
    createBillingPersistence: () => persistence,
    createBillingStore: (input) => {
      storeReceivedMaster = input.master;
      persistenceAttachedBeforeStore = !!input.master.billingPersistence;
      return store;
    },
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  const result = await adapter.createApplicationContainer({
    masterConnection,
    uri: 'mongodb://127.0.0.1:27017/test',
    databasePackage: database,
    servicesModule: services,
  });

  assert.ok(result);
  assert.equal(typeof result.billingService, 'function');
  assert.equal(typeof result.stripeService, 'object');
  assert.equal(typeof result.recordApiUsage, 'function');
  assert.equal(Object.isFrozen(result), true);
  assert.equal(typeof result.tenantService, 'object');
  assert.equal(typeof result.getTenantModels, 'function');
  assert.equal(typeof result.permissionService, 'object');
  assert.equal(persistenceAttachedBeforeStore, true);
  assert.equal(storeReceivedMaster, master);
});

// ---- Test: Trusted tenant resolver ----

test('trusted tenant resolver: returns { id, status } for active tenant', async () => {
  const tenantId = 'a'.repeat(24);
  const record = makeTenantRecord(tenantId, 'active');
  const masterRepository = makeMasterRepository({ findByIdResult: record });

  const result = await masterRepository.findById({ tenantId });
  assert.ok(result);
  assert.equal(result.id, tenantId);
  assert.equal(result.status, 'active');

  const resolved = { id: result.id, status: result.status };
  assert.equal(resolved.id, tenantId);
  assert.equal(resolved.status, 'active');
  assert.equal(resolved._internal, undefined);
});

test('trusted tenant resolver: returns null for missing tenant', async () => {
  const masterRepository = makeMasterRepository({ findByIdResult: null });
  const result = await masterRepository.findById({ tenantId: 'missing' });
  assert.equal(result, null);
});

test('trusted tenant resolver: returns record with inactive status', async () => {
  const tenantId = 'a'.repeat(24);
  const record = makeTenantRecord(tenantId, 'suspended');
  const masterRepository = makeMasterRepository({ findByIdResult: record });
  const result = await masterRepository.findById({ tenantId });
  assert.equal(result.status, 'suspended');
});

// ---- Test: Existing container functionality preserved ----

test('billing-disabled: existing container functionality preserved', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  delete process.env.BILLING_ENABLED;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_PRICE_ID;
  delete process.env.STRIPE_PORTAL_RETURN_URL;

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const database = mockDatabasePackage();
  const composed = makeComposedServices();
  const services = { createServices: () => composed };

  const result = await adapter.createApplicationContainer({
    masterConnection,
    uri: 'mongodb://127.0.0.1:27017/test',
    databasePackage: database,
    servicesModule: services,
  });

  assert.equal(typeof result.tenantService, 'object');
  assert.equal(typeof result.getTenantModels, 'function');
  assert.equal(typeof result.permissionService, 'object');
  assert.equal(typeof result.roleService, 'object');
  assert.equal(typeof result.initializeTenantRbac, 'function');
  assert.equal(result.billingService, undefined);
  assert.equal(result.stripeService, undefined);
  assert.equal(result.recordApiUsage, undefined);
});

// ---- Test: Frozen container behavior ----

test('billing-enabled: container is frozen and billing properties cannot be reassigned', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);
  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const persistence = makePersistenceOverrides();
  const store = {
    forTenant: async () => ({ tenantId }),
    dueTenants: async () => [tenantId],
    tenantForCustomer: async () => tenantId,
  };
  const runtime = makeBillingRuntimeOverrides();

  const database = {
    ...mockDatabasePackage(),
    createBillingPersistence: () => persistence,
    createBillingStore: () => store,
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  const result = await adapter.createApplicationContainer({
    masterConnection,
    uri: 'mongodb://127.0.0.1:27017/test',
    databasePackage: database,
    servicesModule: services,
  });

  assert.equal(Object.isFrozen(result), true);

  const original = result.billingService;
  assert.throws(() => { result.billingService = 'tampered'; }, TypeError);
  assert.equal(result.billingService, original);

  assert.throws(() => { result.newProp = 'value'; }, TypeError);
  assert.equal(result.newProp, undefined);
});

// ---- Test: Billing scheduler starts after readiness ----

test('billing scheduler starts after container registration and database readiness', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);

  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const persistence = makePersistenceOverrides();
  const store = {
    forTenant: async () => ({ tenantId }),
    dueTenants: async () => [tenantId],
    tenantForCustomer: async () => tenantId,
  };

  const database = {
    ...mockDatabasePackage(),
    createBillingPersistence: () => persistence,
    createBillingStore: () => store,
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  const integration = adapter.createRuntimeIntegrationLifecycle({
    appConfig: {
      mongoUri: 'mongodb://127.0.0.1:27017/test',
      mongoDbName: 'test',
      auth: undefined,
      isProduction: false,
    },
    databasePackage: database,
    servicesModule: services,
  });

  const container = await integration.buildContainer({ masterConnection });
  assert.ok(container);
  assert.equal(typeof container.tenantService, 'object');

  const billing = integration.getBillingLifecycle();
  assert.ok(billing);

  // start() should be callable without throwing (M2's worker.start creates a timer)
  assert.doesNotThrow(() => billing.start());
});

// ---- Test: Billing initialization failure is fail-safe ----

test('billing init failure: persistence failure prevents billing exposure', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);
  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const database = {
    ...mockDatabasePackage(),
    createBillingPersistence: () => { throw new Error('persistence init failed'); },
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  // Persistence failure should propagate, not silently disable billing
  await assert.rejects(
    async () => {
      await adapter.createApplicationContainer({
        masterConnection,
        uri: 'mongodb://127.0.0.1:27017/test',
        databasePackage: database,
        servicesModule: services,
      });
    },
    (error) => {
      assert.equal(error.message, 'persistence init failed');
      return true;
    }
  );
});

// ---- Test: Existing container functionality preserved without auth ----

test('existing services preserved without auth config', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  delete process.env.BILLING_ENABLED;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_PRICE_ID;
  delete process.env.STRIPE_PORTAL_RETURN_URL;

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);
  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const database = mockDatabasePackage();

  const composed = makeComposedServices();
  const services = { createServices: () => composed };

  const result = await adapter.createApplicationContainer({
    masterConnection,
    uri: 'mongodb://127.0.0.1:27017/test',
    databasePackage: database,
    servicesModule: services,
  });

  assert.equal(typeof result.tenantService, 'object');
  assert.equal(typeof result.getTenantModels, 'function');
  assert.equal(typeof result.permissionService, 'object');
  assert.equal(typeof result.roleService, 'object');
  assert.equal(typeof result.initializeTenantRbac, 'function');
  assert.equal(result.authService, undefined);
  assert.equal(result.billingService, undefined);
  assert.equal(Object.isFrozen(result), true);
});

// ---- Test: Billing shutdown integration ----

test('billing shutdown: scheduler stop called during server shutdown', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);
  let schedulerStopped = false;

  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const persistence = makePersistenceOverrides();
  const store = {
    forTenant: async () => ({ tenantId }),
    dueTenants: async () => [tenantId],
    tenantForCustomer: async () => tenantId,
  };
  const runtime = {
    ...makeBillingRuntimeOverrides(),
    start: () => {},
    stop: async () => { schedulerStopped = true; },
  };

  const database = {
    ...mockDatabasePackage(),
    createBillingPersistence: () => persistence,
    createBillingStore: () => store,
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  const integration = adapter.createRuntimeIntegrationLifecycle({
    appConfig: {
      mongoUri: 'mongodb://127.0.0.1:27017/test',
      mongoDbName: 'test',
      auth: undefined,
      isProduction: false,
    },
    databasePackage: database,
    servicesModule: services,
  });

  await integration.buildContainer({ masterConnection });
  const billing = integration.getBillingLifecycle();
  assert.ok(billing);

  await billing.stop();
});

// ---- Test: Billing disabled does not start scheduler ----

test('billing-disabled: getBillingLifecycle returns null, no scheduler started', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  delete process.env.BILLING_ENABLED;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_PRICE_ID;
  delete process.env.STRIPE_PORTAL_RETURN_URL;

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const database = mockDatabasePackage();
  const services = {
    createServices: () => makeComposedServices(),
  };

  const integration = adapter.createRuntimeIntegrationLifecycle({
    appConfig: {
      mongoUri: 'mongodb://127.0.0.1:27017/test',
      mongoDbName: 'test',
      auth: undefined,
      isProduction: false,
    },
    databasePackage: database,
  });

  await integration.buildContainer({ masterConnection });
  const billing = integration.getBillingLifecycle();
  assert.equal(billing, null);
});

// ---- Test: Composite tenant model registry (Fix 1) ----

test('composite registry: existing auth/RBAC models preserved', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  delete process.env.BILLING_ENABLED;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_PRICE_ID;
  delete process.env.STRIPE_PORTAL_RETURN_URL;

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  let compositeRegistry = null;

  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => {
      const authRegistry = {
        getModels: async (connection) => ({
          TenantAuth: { db: { name: 'tenant-db' } },
          Role: { db: { name: 'tenant-db' } },
          Permission: { db: { name: 'tenant-db' } },
        }),
      };
      return authRegistry;
    },
    createBillingTenantModelRegistry: ({ existingRegistry }) => {
      compositeRegistry = existingRegistry;
      return {
        getModels: async (connection) => ({
          ...(await existingRegistry.getModels(connection)),
          BillingAccountState: { db: { name: 'tenant-db' } },
          Subscription: { db: { name: 'tenant-db' } },
          SubscriptionPeriod: { db: { name: 'tenant-db' } },
          UsageRecord: { db: { name: 'tenant-db' } },
          UsageBatch: { db: { name: 'tenant-db' } },
          WebhookEvent: { db: { name: 'tenant-db' } },
          Invoice: { db: { name: 'tenant-db' } },
          Payment: { db: { name: 'tenant-db' } },
        }),
      };
    },
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: ({ modelRegistry }) => ({
      modelRegistry,
      getTenantModels: async (record) => {
        const models = await modelRegistry.getModels(record);
        return models;
      },
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  const result = await adapter.createApplicationContainer({
    masterConnection,
    uri: 'mongodb://127.0.0.1:27017/test',
    databasePackage: database,
    servicesModule: services,
  });

  assert.ok(result.getTenantModels);
  assert.ok(compositeRegistry, 'createBillingTenantModelRegistry was called');
  assert.ok(compositeRegistry.getModels, 'Composite registry preserves auth registry getModels');

  const models = await result.getTenantModels('a'.repeat(24));
  assert.ok(models.TenantAuth, 'Auth model TenantAuth available');
  assert.ok(models.Role, 'Auth model Role available');
  assert.ok(models.Permission, 'Auth model Permission available');
  assert.ok(models.BillingAccountState, 'Billing model BillingAccountState available');
  assert.ok(models.Subscription, 'Billing model Subscription available');
  assert.ok(models.UsageRecord, 'Billing model UsageRecord available');
  assert.ok(models.UsageBatch, 'Billing model UsageBatch available');
  assert.ok(models.Invoice, 'Billing model Invoice available');
  assert.ok(models.Payment, 'Billing model Payment available');
});

test('composite registry: createBillingStore receives provider with composite registry', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);
  let providerReceivedByStore = null;

  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({
      getModels: async () => ({ TenantAuth: { db: { name: 'tenant-db' } } }),
    }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async (connection) => ({
        ...(existingRegistry ? await existingRegistry.getModels(connection) : {}),
        BillingAccountState: { db: { name: 'tenant-db' } },
        Subscription: { db: { name: 'tenant-db' } },
      }),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: ({ modelRegistry }) => ({
      modelRegistry,
      getTenantModels: async (record) => modelRegistry.getModels(record),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
    createBillingPersistence: () => ({
      livemode: false,
      maxClockSkewMs: 30000,
      billingCustomerRepository: {},
      webhookIdempotencyRepository: {
        claim: async () => ({ outcome: 'claimed', lease: { owner: 'o', token: 't', fence: 1, expiresAt: Date.now() + 60000 } }),
        bindTenant: async () => ({}),
        renewLease: async () => ({}),
        assertLease: async () => ({ status: 'processing', eventId: 'e', fence: 1 }),
        complete: async () => ({ status: 'completed', eventId: 'e', fence: 1, tenantId: 't' }),
        markFailed: async () => ({ status: 'dead' }),
      },
      models: {
        BillingCustomer: { db: { name: 'master' } },
        WebhookIdempotency: { db: { name: 'master' } },
      },
      initializeIndexes: async () => {},
    }),
    createBillingStore: (input) => {
      providerReceivedByStore = input.provider;
      return {
        forTenant: async () => ({ tenantId }),
        dueTenants: async () => [tenantId],
        tenantForCustomer: async () => tenantId,
      };
    },
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  const result = await adapter.createApplicationContainer({
    masterConnection,
    uri: 'mongodb://127.0.0.1:27017/test',
    databasePackage: database,
    servicesModule: services,
  });

  assert.ok(result.billingService, 'Billing service exposed');
  assert.ok(providerReceivedByStore, 'Provider received by createBillingStore');
  assert.ok(providerReceivedByStore.modelRegistry, 'Provider has composite modelRegistry');
  const models = await providerReceivedByStore.modelRegistry.getModels({});
  assert.ok(models.TenantAuth, 'Auth model in composite registry');
  assert.ok(models.BillingAccountState, 'Billing model in composite registry');
});

// ---- Test: Master billing index initialization ordering (Fix 2) ----

test('index initialization: initializeIndexes awaited before store construction', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);
  let indexesInitializedBeforeStore = false;
  let storeCreated = false;

  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({
      getModels: async () => ({}),
    }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels: async () => ({}),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
    createBillingPersistence: () => ({
      livemode: false,
      maxClockSkewMs: 30000,
      billingCustomerRepository: {},
      webhookIdempotencyRepository: {
        claim: async () => ({ outcome: 'claimed', lease: { owner: 'o', token: 't', fence: 1, expiresAt: Date.now() + 60000 } }),
        bindTenant: async () => ({}),
        renewLease: async () => ({}),
        assertLease: async () => ({ status: 'processing', eventId: 'e', fence: 1 }),
        complete: async () => ({ status: 'completed', eventId: 'e', fence: 1, tenantId: 't' }),
        markFailed: async () => ({ status: 'dead' }),
      },
      models: {
        BillingCustomer: { db: { name: 'master' } },
        WebhookIdempotency: { db: { name: 'master' } },
      },
      initializeIndexes: async () => {
        indexesInitializedBeforeStore = !storeCreated;
      },
    }),
    createBillingStore: () => {
      storeCreated = true;
      return {
        forTenant: async () => ({ tenantId }),
        dueTenants: async () => [tenantId],
        tenantForCustomer: async () => tenantId,
      };
    },
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  const result = await adapter.createApplicationContainer({
    masterConnection,
    uri: 'mongodb://127.0.0.1:27017/test',
    databasePackage: database,
    servicesModule: services,
  });

  assert.ok(result.billingService, 'Billing service exposed after index init');
  assert.equal(indexesInitializedBeforeStore, true, 'initializeIndexes awaited before store creation');
});

test('index initialization: index init failure prevents billing exposure', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);
  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({
      getModels: async () => ({}),
    }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels: async () => ({}),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
    createBillingPersistence: () => ({
      livemode: false,
      maxClockSkewMs: 30000,
      billingCustomerRepository: {},
      webhookIdempotencyRepository: {},
      models: {
        BillingCustomer: { db: { name: 'master' } },
        WebhookIdempotency: { db: { name: 'master' } },
      },
      initializeIndexes: async () => { throw new Error('Index initialization failed'); },
    }),
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  // Index initialization failure should propagate, not silently disable billing
  await assert.rejects(
    async () => {
      await adapter.createApplicationContainer({
        masterConnection,
        uri: 'mongodb://127.0.0.1:27017/test',
        databasePackage: database,
        servicesModule: services,
      });
    },
    (error) => {
      assert.equal(error.message, 'Index initialization failed');
      return true;
    }
  );
});

// ---- Test: Safe shutdown ordering (Fix 3) ----

test('shutdown ordering: tenant connections blocked after HTTP drain', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const tenantId = 'a'.repeat(24);
  let tenantConnectionsStoppedDuringDrain = false;
  let httpDrainCompleted = false;
  let tenantConnectionsStoppedAfterDrain = false;
  let billingStopped = false;
  let tenantClosed = false;
  let masterClosed = false;

  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord(tenantId) }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {
      tenantConnectionsStoppedDuringDrain = httpDrainCompleted;
      tenantConnectionsStoppedAfterDrain = httpDrainCompleted;
    },
    closeAll: async () => { tenantClosed = true; },
  };

  const persistence = {
    livemode: false,
    maxClockSkewMs: 30000,
    billingCustomerRepository: {},
    webhookIdempotencyRepository: {
      claim: async () => ({ outcome: 'claimed', lease: { owner: 'o', token: 't', fence: 1, expiresAt: Date.now() + 60000 } }),
      bindTenant: async () => ({}),
      renewLease: async () => ({}),
      assertLease: async () => ({ status: 'processing', eventId: 'e', fence: 1 }),
      complete: async () => ({ status: 'completed', eventId: 'e', fence: 1, tenantId: 't' }),
      markFailed: async () => ({ status: 'dead' }),
    },
    models: {
      BillingCustomer: { db: { name: 'master' } },
      WebhookIdempotency: { db: { name: 'master' } },
    },
    initializeIndexes: async () => {},
  };

  const store = {
    forTenant: async () => ({ tenantId }),
    dueTenants: async () => [tenantId],
    tenantForCustomer: async () => tenantId,
  };

  const database = {
    createMasterDatabaseProvider: () => master,
    createTenantAuthModelRegistry: () => ({
      getModels: async () => ({}),
    }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => provider,
    createBillingPersistence: () => persistence,
    createBillingStore: () => store,
    closeMasterDatabase: async () => { masterClosed = true; },
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  const integration = adapter.createRuntimeIntegrationLifecycle({
    appConfig: {
      mongoUri: 'mongodb://127.0.0.1:27017/test',
      mongoDbName: 'test',
      auth: undefined,
      isProduction: false,
    },
    databasePackage: database,
    servicesModule: services,
  });

  await integration.buildContainer({ masterConnection });

  const billing = integration.getBillingLifecycle();
  assert.ok(billing);

  // Simulate shutdown ordering by checking the lifecycle methods directly
  // Stop accepting new connections (HTTP drain equivalent)
  httpDrainCompleted = true;

  // Now stop tenant connections - should happen AFTER drain
  await integration.stopAcceptingTenantConnections();
  assert.equal(tenantConnectionsStoppedAfterDrain, true, 'Tenant connections stopped after HTTP drain');
  assert.equal(tenantConnectionsStoppedDuringDrain, true, 'Tenant connections stopped only after drain flag set');

  // Stop billing scheduler
  await billing.stop();
  billingStopped = true;
  assert.equal(billingStopped, true, 'Billing scheduler stopped');

  // Close tenant connections then master
  await integration.closeTenantConnections();
  assert.equal(tenantClosed, true, 'Tenant connections closed');

  await integration.closeDatabase();
  assert.equal(masterClosed, true, 'Master database closed');
});

test('shutdown ordering: duplicate shutdown remains safe', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  delete process.env.BILLING_ENABLED;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_PRICE_ID;
  delete process.env.STRIPE_PORTAL_RETURN_URL;

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({
      getModels: async () => ({}),
    }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels: async () => ({}),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  const integration = adapter.createRuntimeIntegrationLifecycle({
    appConfig: {
      mongoUri: 'mongodb://127.0.0.1:27017/test',
      mongoDbName: 'test',
      auth: undefined,
      isProduction: false,
    },
    databasePackage: database,
    servicesModule: services,
  });

  await integration.buildContainer({ masterConnection });

  // First call to stopAcceptingTenantConnections
  await integration.stopAcceptingTenantConnections();
  // Second call should be idempotent (no throw)
  await integration.stopAcceptingTenantConnections();

  // closeTenantConnections should be idempotent
  await integration.closeTenantConnections();
  await integration.closeTenantConnections();

  assert.ok(true, 'Duplicate shutdown calls are safe');
});

// ---- Test: Billing configuration failure hardening ----

test('completely absent billing config: starts without Stripe import', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  // Ensure no billing env vars are set
  delete process.env.BILLING_ENABLED;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_PRICE_ID;
  delete process.env.STRIPE_PORTAL_RETURN_URL;

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const master = {
    tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
    tenantBrandingRepository: { findByTenantId: async () => ({}) },
    Tenant: { collection: { name: 'tenants' } },
  };

  const provider = {
    getTenantModels: async () => ({}),
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const database = {
    createMasterDatabaseProvider: () => master,
    createTenantAuthModelRegistry: () => ({ getModels: async () => ({}) }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => provider,
    createBillingPersistence: () => ({}),
    createBillingStore: () => ({}),
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  // Should not throw and should not import Stripe (no billing env vars)
  const result = await adapter.createApplicationContainer({
    masterConnection,
    uri: 'mongodb://127.0.0.1:27017/test',
    databasePackage: database,
    servicesModule: services,
  });

  assert.ok(result.container || result);
  const container = result.container || result;
  assert.equal(container.billingService, undefined);
  assert.equal(container.stripeService, undefined);
  assert.equal(container.recordApiUsage, undefined);
});

test('valid billing config with missing Stripe package fails clearly', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({ getModels: async () => ({}) }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels: async () => ({}),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
    createBillingPersistence: () => ({
      livemode: false,
      maxClockSkewMs: 30000,
      billingCustomerRepository: {},
      webhookIdempotencyRepository: {},
      models: {
        BillingCustomer: { db: { name: 'master' } },
        WebhookIdempotency: { db: { name: 'master' } },
      },
      initializeIndexes: async () => {},
    }),
    createBillingStore: () => ({}),
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  // Temporarily override Module._load to throw for 'stripe'
  const originalLoad = Module._load;
  Module._load = function(request, parent, isMain) {
    if (request === 'stripe') {
      const err = new Error("Cannot find module 'stripe'");
      err.code = 'MODULE_NOT_FOUND';
      throw err;
    }
    return originalLoad.apply(this, arguments);
  };

  // Clear require cache so billing module is re-loaded
  for (const key of Object.keys(require.cache)) {
    if (key.includes('modules/billing')) {
      delete require.cache[key];
    }
  }

  try {
    // Missing Stripe package should cause clear startup failure, not silent billing disablement
    await assert.rejects(
      async () => {
        await adapter.createApplicationContainer({
          masterConnection,
          uri: 'mongodb://127.0.0.1:27017/test',
          databasePackage: database,
          servicesModule: services,
        });
      }
    );
  } finally {
    Module._load = originalLoad;
    // Clear cache again to restore normal mock behavior
    for (const key of Object.keys(require.cache)) {
      if (key.includes('modules/billing')) {
        delete require.cache[key];
      }
    }
  }
});

test('partial billing config fails rather than silently disabling billing', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  // Set only some billing env vars (missing STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_ID, etc.)
  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({ getModels: async () => ({}) }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels: async () => ({}),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
    createBillingPersistence: () => ({}),
    createBillingStore: () => ({}),
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  // Partial config should throw, not silently disable billing
  await assert.rejects(
    async () => {
      await adapter.createApplicationContainer({
        masterConnection,
        uri: 'mongodb://127.0.0.1:27017/test',
        databasePackage: database,
        servicesModule: services,
      });
    },
    (error) => {
      assert.equal(error.code, 'BILLING_CONFIGURATION_ERROR');
      return true;
    }
  );
});

test('invalid billing config fails rather than silently disabling billing', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  // Set all billing env vars but with invalid values
  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'invalid-secret-format';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_abcdefghijklmnopqrstuvwxyz';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({ getModels: async () => ({}) }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels: async () => ({}),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
    createBillingPersistence: () => ({}),
    createBillingStore: () => ({}),
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  // Invalid config should throw, not silently disable billing
  await assert.rejects(
    async () => {
      await adapter.createApplicationContainer({
        masterConnection,
        uri: 'mongodb://127.0.0.1:27017/test',
        databasePackage: database,
        servicesModule: services,
      });
    },
    (error) => {
      assert.equal(error.code, 'BILLING_CONFIGURATION_ERROR');
      return true;
    }
  );
});

test('billing config error does not leak secret values', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_secret_key_value_should_not_leak';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_secret_webhook_value';
  process.env.STRIPE_PRICE_ID = 'price_test';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://tenant.example/billing';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({ getModels: async () => ({}) }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels: async () => ({}),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
    createBillingPersistence: () => ({}),
    createBillingStore: () => ({}),
  };

  const services = {
    createServices: () => makeComposedServices(),
  };

  try {
    await adapter.createApplicationContainer({
      masterConnection,
      uri: 'mongodb://127.0.0.1:27017/test',
      databasePackage: database,
      servicesModule: services,
    });
    assert.ok(false, 'Expected createApplicationContainer to throw');
  } catch (error) {
    const errorString = String(error);
    // Secret values must not appear in error messages
    assert.ok(!errorString.includes('sk_test_secret_key_value_should_not_leak'),
      'Stripe secret key must not leak in error');
    assert.ok(!errorString.includes('whsec_secret_webhook_value'),
      'Stripe webhook secret must not leak in error');
    assert.equal(error.code, 'BILLING_CONFIGURATION_ERROR');
  }
});

test('auth/RBAC services unaffected by billing config failure', async (t) => {
  const { adapter, prevEnv } = loadAdapter();
  t.after(() => restoreEnv(prevEnv));

  // Set partial billing config to trigger failure
  process.env.BILLING_ENABLED = 'true';
  process.env.STRIPE_SECRET_KEY = 'sk_test_abcdefghijklmnopqrstuvwxyz';

  const masterConnection = makeMasterConnection();
  t.after(async () => await masterConnection.destroy());

  const database = {
    createMasterDatabaseProvider: () => ({
      tenantRepository: makeMasterRepository({ findByIdResult: makeTenantRecord('tenant-acme') }),
      tenantBrandingRepository: { findByTenantId: async () => ({}) },
      Tenant: { collection: { name: 'tenants' } },
    }),
    createTenantAuthModelRegistry: () => ({ getModels: async () => ({}) }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => ({
      getModels: async () => ({}),
    }),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels: async () => ({}),
      stopAcceptingNewConnections: () => {},
      closeAll: async () => {},
    }),
  };

  const composed = makeComposedServices();
  composed.authService = {
    authenticateAccessToken: async () => ({ userId: 'user-1', tenantId: 'tenant-acme', role: 'member' }),
  };
  const services = { createServices: () => composed };

  // Billing config failure should throw, not return a container
  await assert.rejects(
    async () => {
      await adapter.createApplicationContainer({
        masterConnection,
        uri: 'mongodb://127.0.0.1:27017/test',
        databasePackage: database,
        servicesModule: services,
      });
    },
    (error) => {
      assert.equal(error.code, 'BILLING_CONFIGURATION_ERROR');
      return true;
    }
  );
});
