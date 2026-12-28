'use strict';

// Dedicated MongoDB only. Uses test-mode hooks with real registry storage.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const db = require('../../database/src');
const { normalizeFrontendOrigin } = require('../../database/src/models/tenant.model');
const { createDatabaseHooks, createTenantIntegration } = require('../src/tenant-integration');

test('real MongoDB set and removal preserve tenant scope and atomic lifecycle checks', async t => {
  const mongoUri = process.env.TENANTOS_TEST_MONGODB_URI;
  assert.equal(mongoUri, 'mongodb://127.0.0.1:27018');
  const mongoDbName = 'origin_' + randomUUID().replaceAll('-', '');
  const hooks = createDatabaseHooks({ ...db, normalizeFrontendOrigin }, { isTest: true, mongoUri, mongoDbName });
  await hooks.connectDatabase();
  const masterConnection = hooks.getDatabaseConnection();
  t.after(async () => {
    try {
      assert.equal(masterConnection.name, mongoDbName);
      await masterConnection.dropDatabase();
    } finally {
      await hooks.closeTenantConnections();
      await hooks.closeDatabase();
    }
  });
  const { tenantService } = hooks.buildContainer({ masterConnection });
  const { Tenant } = masterConnection.models;
  const api = createTenantIntegration({ tenantService });
  const [acme, other] = await Tenant.create(['acme', 'other'].map(slug => ({
    name: slug, slug, status: 'active', _internal: { database: 'db_' + slug },
    frontendOrigin: 'https://' + slug + '.example',
  })));
  const tenantId = String(acme._id);
  const patch = frontendOrigin => api.updateFrontendOrigin({ tenantId, frontendOrigin });
  const safe = { name: 'acme', slug: 'acme', status: 'active' };
  const origin = 'https://new.example';
  assert.deepEqual(await patch('https://NEW.example:443/'), { ...safe, frontendOrigin: origin });
  const find = () => Tenant.collection.findOne({ _id: acme._id });
  assert.equal((await find()).frontendOrigin, origin);

  // Interleave a real competing write between the repository read and its
  // conditional update. The original query and MongoDB predicate still run.
  const original = Tenant.findOneAndUpdate;
  for (const change of [{ status: 'suspended' }, { '_internal.database': 'db_reassigned' }]) {
    const race = t.mock.method(Tenant, 'findOneAndUpdate', function (...args) {
      const query = original.apply(this, args);
      const execute = query.exec.bind(query);
      query.exec = async () => {
        await Tenant.collection.updateOne({ _id: acme._id }, { $set: change });
        return execute();
      };
      return query;
    });
    await assert.rejects(patch(null), { code: 'TENANT_NOT_FOUND' });
    race.mock.restore();
    assert.equal((await find()).frontendOrigin, origin);
    await Tenant.collection.updateOne({ _id: acme._id },
      { $set: { status: 'active', '_internal.database': 'db_acme' } });
  }
  assert.deepEqual(await patch(null), { ...safe, frontendOrigin: null });
  assert.equal(Object.hasOwn(await find(), 'frontendOrigin'), false);
  assert.equal(await tenantService.allowsBrowserOrigin('acme', origin, tenantId), false);
  assert.equal((await Tenant.findById(other._id)).frontendOrigin, 'https://other.example');
});
