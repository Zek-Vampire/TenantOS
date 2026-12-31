'use strict';

// Combined snapshot only. Exercise the actual M4 public factories without
// opening a socket, initializing indexes or attempting any persistent writes.
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const database = require('../../database/src');
const { createBilling } = require('../src/modules/billing');
const { fixture } = require('../tests/fixtures/billing');

test('M4 billing store and separate master repository compose with M2 offline', async t => {
  const masterConnection = mongoose.createConnection();
  const tenantConnection = mongoose.createConnection();
  t.after(async () => Promise.all([masterConnection.destroy(), tenantConnection.destroy()]));
  const master = database.createMasterDatabaseProvider({ masterConnection });
  const persistence = database.createBillingPersistence({
    masterConnection, livemode: false, maxClockSkewMs: 30000,
    webhookPolicy: { leaseDurationMs: 60000, maxAttempts: 5, baseRetryDelayMs: 1000, maxRetryDelayMs: 10000 },
  });
  master.billingPersistence = persistence;
  const modelRegistry = database.createBillingTenantModelRegistry();
  const models = modelRegistry.getModels(tenantConnection);
  assert.ok(models.Session && models.WebhookEvent && models.UsageBatch);
  const provider = database.createTenantDatabaseProvider({ modelRegistry, connectionManager: {
    getTenantConnection: assert.fail, closeTenantConnection: assert.fail,
    closeAllTenantConnections: assert.fail, stopAcceptingNewConnections: assert.fail,
  } });
  const store = database.createBillingStore({ masterConnection, master, provider });
  const f = fixture();
  const runtime = createBilling({ ...f.dependencies, store,
    webhookIdempotencyRepository: persistence.webhookIdempotencyRepository });
  t.after(() => runtime.stop());
  const payload = JSON.stringify({ id: 'evt_sample', type: 'customer.subscription.updated',
    livemode: false, created: f.start, data: { object: { object: 'subscription', id: f.sub.id, customer: f.customer.id } } });
  const signature = f.stripe.webhooks.generateTestHeaderString({ payload, secret: f.config.webhook });
  const event = await runtime.services.stripeService.constructEvent(Buffer.from(payload), signature);
  assert.equal(event.providerCreatedAt, f.start);
  assert.equal(masterConnection.readyState, 0);
  assert.equal(tenantConnection.readyState, 0);
});
