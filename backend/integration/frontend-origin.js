'use strict';

// Combined checkout. Exercise the real M4 model normalizer and repository.
// Only the Mongoose query boundary is simulated, including concurrent changes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTenantRepository } = require('../../database/src');
const { normalizeFrontendOrigin } = require('../../database/src/models/tenant.model');
const { createDatabaseHooks, createTenantIntegration } = require('../src/tenant-integration');

const tenantId = 'a'.repeat(24);
const initial = 'https://old.example';
const safe = { name: 'Acme', slug: 'acme', status: 'active' };

function setup(race) {
  const stored = { ...safe, _id: tenantId, frontendOrigin: initial, _internal: { database: 'db_acme' } };
  const query = data => ({ select() { return this; }, lean: async () => structuredClone(data) });
  const Tenant = {
    findById(id) {
      assert.equal(id, tenantId);
      return query({ _id: id, slug: stored.slug });
    },
    findOne(filter) {
      assert.deepEqual(filter, filter.slug ? { slug: 'acme' } : { _id: tenantId });
      return query(stored);
    },
    findOneAndUpdate(filter, change, options) {
      assert.deepEqual(filter, { _id: tenantId, status: 'active', '_internal.database': 'db_acme' });
      assert.deepEqual(options, { runValidators: true, returnDocument: 'after' });
      race?.(stored);
      if (stored.status !== filter.status || stored._internal.database !== filter['_internal.database']) {
        return query(null);
      }
      if (change.$unset) {
        assert.deepEqual(change, { $unset: { frontendOrigin: 1 } });
        delete stored.frontendOrigin;
      } else {
        assert.deepEqual(change, { $set: { frontendOrigin: 'https://new.example' } });
        Object.assign(stored, change.$set);
      }
      return query(stored);
    },
  };
  const hooks = createDatabaseHooks({
    normalizeFrontendOrigin,
    createMasterDatabaseProvider: () => ({
      Tenant, tenantRepository: createTenantRepository({ Tenant }),
      tenantBrandingRepository: { findByTenantId: assert.fail },
    }),
    createTenantConnectionManager: () => ({}),
    createTenantModelRegistry: () => ({}),
    createTenantDatabaseProvider: () => ({ getTenantModels: assert.fail }),
  }, { isTest: true, mongoDbName: 'registry' });
  const { tenantService } = hooks.buildContainer({ masterConnection: {} });
  const api = createTenantIntegration({ tenantService });
  return { stored, tenantService, patch: frontendOrigin => api.updateFrontendOrigin({ tenantId, frontendOrigin }) };
}

test('M2 hooks and M4 repository normalize set, unset explicitly and revoke browser origin access', async () => {
  const { stored, tenantService, patch } = setup();
  assert.deepEqual(await patch('https://NEW.example:443/'), { ...safe, frontendOrigin: 'https://new.example' });
  assert.equal(await tenantService.allowsBrowserOrigin('acme', 'https://new.example', tenantId), true);
  assert.deepEqual(await patch(null), { ...safe, frontendOrigin: null });
  assert.equal(Object.hasOwn(stored, 'frontendOrigin'), false);
  assert.equal(await tenantService.allowsBrowserOrigin('acme', 'https://new.example', tenantId), false);
});

test('M4 atomic predicates prevent both writes after suspension or database reassignment', async () => {
  for (const race of [row => { row.status = 'suspended'; }, row => { row._internal.database = 'db_other'; }]) {
    for (const value of [null, 'https://new.example']) {
      const { stored, patch } = setup(race);
      await assert.rejects(patch(value), { code: 'TENANT_NOT_FOUND' });
      assert.equal(stored.frontendOrigin, initial);
    }
  }
});
