'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { createDatabaseHooks } = require('../src/tenant-integration');
const { loadBackendConfig } = require('../src/config/runtime');
const { runtimeFixture } = require('./fixtures/rbac-runtime');

function isRbacConfigurationError(error) {
  return error?.code === 'RBAC_CONFIGURATION_ERROR' && error.statusCode === 500;
}

const key = () => randomBytes(32).toString('base64url');
const productionConfig = loadBackendConfig({
  NODE_ENV: 'production', CLIENT_URL: 'https://client.example', PORT: '5000',
  MONGO_URI: 'mongodb://registry.example', MONGO_DB_NAME: 'registry',
  AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key(),
});
const authStorage = () => ({
  identityRepository: { findByEmail() {}, findById() {}, create() {} },
  membershipRepositoryProvider: () => ({}),
  sessionRepositoryProvider: () => ({}),
  registrationPolicy: () => ({ allowed: false }),
  withRegistration: async (_, work) => work({ identityRepository: {}, membershipRepository: {} }),
});

function baseDatabase(overrides = {}) {
  return {
    createTenantConnectionManager: () => ({}),
    createTenantModelRegistry: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels: () => ({}),
      closeAll: () => {},
    }),
    closeMasterDatabase: () => {},
    createMasterDatabaseProvider: () => ({
      tenantRepository: { findById: () => null, findBySlug: () => null },
      tenantBrandingRepository: { findByTenantId: () => null },
    }),
    ...overrides,
  };
}

test('production composition fails fast when createRbacStorage is missing and never activates legacy RBAC', () => {
  const fixture = runtimeFixture();
  let legacyCalls = 0;
  const database = baseDatabase({
    createRoleRepository: () => { legacyCalls += 1; return {}; },
    createPermissionRepository: () => { legacyCalls += 1; return {}; },
    createRolePermissionRepository: () => { legacyCalls += 1; return {}; },
  });
  const hooks = createDatabaseHooks(database, productionConfig, [], authStorage, undefined,
    undefined, { allowLegacyRbac: false });
  assert.throws(() => hooks.buildContainer({ masterConnection: {} }), isRbacConfigurationError);
  assert.equal(legacyCalls, 0);

  assert.throws(() => fixture.hooks(undefined, undefined, { allowLegacyRbac: false })
    .buildContainer({ masterConnection: {} }), isRbacConfigurationError);
  assert.equal(legacyCalls, 0);
});

test('production composition fails fast when the tenant provider lacks getTenantModels', () => {
  let storageCalls = 0;
  const database = baseDatabase({
    createRbacStorage: () => { storageCalls += 1; return {}; },
    createTenantDatabaseProvider: () => ({ closeAll: () => {} }),
  });
  const hooks = createDatabaseHooks(database, productionConfig, [], authStorage, undefined,
    undefined, { allowLegacyRbac: false });
  assert.throws(() => hooks.buildContainer({ masterConnection: {} }), isRbacConfigurationError);
  assert.equal(storageCalls, 0);
});

test('production composition fails fast when master connection is missing', () => {
  const database = baseDatabase({
    createRbacStorage: () => { throw new Error('storage must not be reached'); },
  });
  const hooks = createDatabaseHooks(database, productionConfig, [], authStorage, undefined,
    undefined, { allowLegacyRbac: false });
  assert.throws(() => hooks.buildContainer({}), isRbacConfigurationError);
});

test('production composition builds adapter with required dependencies and closes over provided master', () => {
  const database = baseDatabase({
    createRbacStorage: () => ({ read() {}, write() {}, initialize() {} }),
    createTenantDatabaseProvider: () => ({
      getTenantModels: () => ({}),
      getProvisioningTenantModels: () => ({}),
      closeAll: () => {},
    }),
  });
  const hooks = createDatabaseHooks(database, productionConfig, [], authStorage, undefined,
    undefined, { allowLegacyRbac: false });
  const masterConnection = { readyState: 1, db: () => ({}), getClient: () => ({}) };
  const container = hooks.buildContainer({ masterConnection });
  assert.equal(typeof container, 'object');
});

test('production selects the adapter path only and does not invoke legacy factories', () => {
  let legacyCalls = 0;
  const database = baseDatabase({
    createRbacStorage: () => ({ read() {}, write() {}, initialize() {} }),
    createTenantDatabaseProvider: () => ({
      getTenantModels: () => ({}),
      getProvisioningTenantModels: () => ({}),
      closeAll: () => {},
    }),
    createRoleRepository: () => { legacyCalls += 1; return {}; },
    createPermissionRepository: () => { legacyCalls += 1; return {}; },
    createRolePermissionRepository: () => { legacyCalls += 1; return {}; },
  });
  const hooks = createDatabaseHooks(database, productionConfig, [], authStorage, undefined,
    undefined, { allowLegacyRbac: false });
  const masterConnection = { readyState: 1, db: () => ({}), getClient: () => ({}) };
  const container = hooks.buildContainer({ masterConnection });
  assert.equal(legacyCalls, 0);
  assert.equal(typeof container.permissionService, 'object');
  assert.equal(typeof container.roleService, 'object');
});

test('production rejects allowLegacyRbac true immediately and ignores option overrides', () => {
  let legacyCalls = 0;
  const database = baseDatabase({
    createRoleRepository: () => { legacyCalls += 1; return {}; },
    createPermissionRepository: () => { legacyCalls += 1; return {}; },
    createRolePermissionRepository: () => { legacyCalls += 1; return {}; },
  });
  assert.throws(() => createDatabaseHooks(database, productionConfig, [], authStorage, undefined,
    undefined, { allowLegacyRbac: true }), isRbacConfigurationError);
  assert.throws(() => createDatabaseHooks(database, productionConfig, [], authStorage, undefined,
    undefined, { allowLegacyRbac: true, isProduction: false, isTest: true }),
  isRbacConfigurationError);
  assert.equal(legacyCalls, 0);
  const stagingConfig = loadBackendConfig({
    NODE_ENV: 'staging', CLIENT_URL: 'https://client.example', PORT: '5000',
    MONGO_URI: 'mongodb://registry.example', MONGO_DB_NAME: 'registry',
    AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key(),
  });
  assert.throws(() => createDatabaseHooks(database, stagingConfig, [], authStorage, undefined,
    undefined, { allowLegacyRbac: true }), isRbacConfigurationError);
  assert.equal(legacyCalls, 0);
});

test('production with allowLegacyRbac false initializes the adapter path only', () => {
  let legacyCalls = 0;
  const database = baseDatabase({
    createRbacStorage: () => ({ read() {}, write() {}, initialize() {} }),
    createTenantDatabaseProvider: () => ({
      getTenantModels: () => ({}),
      getProvisioningTenantModels: () => ({}),
      closeAll: () => {},
    }),
    createRoleRepository: () => { legacyCalls += 1; return {}; },
    createPermissionRepository: () => { legacyCalls += 1; return {}; },
    createRolePermissionRepository: () => { legacyCalls += 1; return {}; },
  });
  const hooks = createDatabaseHooks(database, productionConfig, [], authStorage, undefined,
    undefined, { allowLegacyRbac: false });
  const masterConnection = { readyState: 1, db: () => ({}), getClient: () => ({}) };
  const container = hooks.buildContainer({ masterConnection });
  assert.equal(legacyCalls, 0);
  assert.equal(typeof container.permissionService, 'object');
  assert.equal(typeof container.roleService, 'object');
});

test('development and test allow explicit legacy opt-in only in non-production environments', async () => {
  const development = loadBackendConfig({
    NODE_ENV: 'development', MONGO_URI: 'mongodb://registry.example', MONGO_DB_NAME: 'registry',
    AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key(),
  });
  const devFixture = runtimeFixture();
  const devContainer = devFixture.hooks(undefined, development)
    .buildContainer({ masterConnection: {} });
  assert.deepEqual(await devContainer.permissionService.evaluate({
    principal: { userId: 'u', tenantId: devFixture.a.record.id, role: 'manager' },
    resource: 'projects', action: 'create',
  }), { allowed: true });

  const testFixture = runtimeFixture();
  const testContainer = testFixture.hooks().buildContainer({ masterConnection: {} });
  assert.deepEqual(await testContainer.permissionService.evaluate({
    principal: { userId: 'u', tenantId: testFixture.a.record.id, role: 'manager' },
    resource: 'projects', action: 'create',
  }), { allowed: true });

  const fixture = runtimeFixture();
  assert.ok(fixture.hooks().buildContainer({ masterConnection: {} }));
  assert.throws(() => fixture.hooks(undefined, undefined, { allowLegacyRbac: false })
    .buildContainer({ masterConnection: {} }), isRbacConfigurationError);
});
