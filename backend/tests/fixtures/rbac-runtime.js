'use strict';

// In-memory contract data for runtime tests only. No driver or MongoDB.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { tenant } = require('./rbac');
const { loadBackendConfig } = require('../../src/config/runtime');
const { createDatabaseHooks } = require('../../src/tenant-integration');

function runtimeFixture() {
  const key = () => randomBytes(32).toString('base64url');
  const config = loadBackendConfig({
    NODE_ENV: 'test', CLIENT_URL: 'https://client.example', PORT: '5000',
    MONGO_URI: 'mongodb://registry.example', MONGO_DB_NAME: 'registry',
    AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key(),
  });
  const names = ['Membership', 'Session', 'Role', 'Permission', 'RolePermission'];
  const states = new Map(['a', 'b'].map(letter => {
    const id = letter.repeat(24);
    const record = { id, status: 'active', _internal: { database: 'tenant_' + letter } };
    const models = Object.fromEntries(names.map(name => [name, {}]));
    return [id, { ...tenant(id), record, models }];
  }));
  const [a, b] = states.values();
  b.members[0].role = 'viewer';
  const selected = [];
  const master = {
    tenantRepository: {
      findById: ({ tenantId }) => states.get(tenantId)?.record ?? null,
      findBySlug: assert.fail,
    },
    tenantBrandingRepository: { findByTenantId: assert.fail },
    identityRepository: { findByEmail: assert.fail, findById: assert.fail, create: assert.fail },
  };
  const database = {
    authModelDefinitions: names.map(name => ({ name, schema: {} })),
    createMasterDatabaseProvider: () => master,
    createTenantModelRegistry: ({ modelDefinitions }) => modelDefinitions,
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: ({ modelRegistry }) => ({
      getTenantModels(record) {
        const state = states.get(record.id);
        assert.equal(record, state.record);
        selected.push(record.id);
        return Object.fromEntries(modelRegistry.map(({ name }) => [name, state.models[name]]));
      },
      closeAll() {},
    }),
    withRegistration: assert.fail,
    createSessionRepository: assert.fail,
  };
  for (const name of ['Membership', 'Role', 'Permission', 'RolePermission']) {
    database['create' + name + 'Repository'] = args => {
      const state = states.get(args.tenantId);
      assert.equal(args[name], state.models[name]);
      if (name === 'RolePermission') {
        assert.equal(args.Role, state.models.Role);
        assert.equal(args.Permission, state.models.Permission);
      }
      return state.repositories[name[0].toLowerCase() + name.slice(1) + 'Repository'];
    };
  }
  function hooks(injected, settings = config, options = {}) {
    return createDatabaseHooks(database, settings, [], undefined, undefined, injected,
      { allowLegacyRbac: true, ...options });
  }
  return { database, master, hooks, a, b, selected };
}
module.exports = { runtimeFixture };
