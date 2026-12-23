'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackendConfig } = require('../src/config/runtime');
const { createDatabaseHooks } = require('../src/tenant-integration');
const { createTenantHandlers } = require('../src/tenant-handlers');

const env = {
  AUTH_JWT_SECRET: require('node:crypto').randomBytes(32).toString('base64url'),
  AUTH_REFRESH_TOKEN_PEPPER: require('node:crypto').randomBytes(32).toString('base64url'),
  NODE_ENV: 'production', PORT: '5000', CLIENT_URL: 'https://client.example',
  MONGO_URI: 'mongodb://registry.example', MONGO_DB_NAME: 'registry',
};
const config = loadBackendConfig(env);
const tenantOnly = loadBackendConfig({
  NODE_ENV: 'test', MONGO_URI: env.MONGO_URI, MONGO_DB_NAME: env.MONGO_DB_NAME,
});
const acme = {
  id: 'a'.repeat(24), slug: 'acme', name: 'Acme', status: 'active',
  _internal: { database: 'db_a' },
};
const globex = {
  id: 'b'.repeat(24), slug: 'globex', name: 'Globex', status: 'active',
  _internal: { database: 'db_b' },
};
const branding = {
  displayName: 'Custom', primaryColor: '#112233', secondaryColor: '#667788',
  logoUrl: '', supportEmail: '',
};

function setup({ records = { acme, globex }, brand = null, models, close, connect } = {}) {
  const calls = [];
  const master = {};
  const database = {
    connectMasterDatabase: connect,
    getMasterConnection: () => master,
    closeMasterDatabase: async () => calls.push('close master'),
    createMasterDatabaseProvider({ masterConnection }) {
      assert.equal(masterConnection, master);
      return {
        tenantRepository: {
          async findBySlug(slug) {
            calls.push(slug);
            return records[slug] ?? null;
          },
        },
        tenantBrandingRepository: {
          async findByTenantId(tenantId) {
            calls.push(tenantId);
            return brand;
          },
        },
      };
    },
    createTenantConnectionManager: ({ uri }) => {
      assert.equal(uri, env.MONGO_URI);
      return { uri };
    },
    createTenantModelRegistry: ({ modelDefinitions }) => ({ modelDefinitions }),
    createTenantDatabaseProvider: ({ connectionManager, modelRegistry }) => {
      assert.equal(connectionManager.uri, env.MONGO_URI);
      assert.deepEqual(modelRegistry.modelDefinitions, []);
      return {
        async getTenantModels(record) {
          calls.push(record._internal.database);
          return models ? models(record) : { Example: record._internal.database };
        },
        closeAll: close || (async () => calls.push('close tenants')),
      };
    },
  };
  const hooks = createDatabaseHooks(database, tenantOnly);
  const container = hooks.buildContainer({ masterConnection: hooks.getDatabaseConnection() });
  const handlers = createTenantHandlers({ getTenantContainer: () => container });
  return { calls, hooks, container, handlers };
}

test('full production config requires both database settings and excludes them from JSON', () => {
  assert.equal(config.mongoDbName, 'registry');
  assert.equal(config.mongoUri, env.MONGO_URI);
  assert.doesNotMatch(JSON.stringify(config), /registry/);
  assert.equal(loadBackendConfig({}).port, 5000);
  for (const MONGO_URI of [undefined, '', 'https://example.org', 'mongodb:///', 'mongodb://bad host']) {
    assert.throws(() => loadBackendConfig({ ...env, MONGO_URI }), /MONGO_URI/);
  }
  for (const MONGO_DB_NAME of [undefined, '', 'a/b', 'db.name', 'x'.repeat(65)]) {
    assert.throws(() => loadBackendConfig({ ...env, MONGO_DB_NAME }), /MONGO_DB_NAME/);
  }
  assert.throws(() => loadBackendConfig({ MONGO_URI: env.MONGO_URI }), /MONGO_DB_NAME/);
});

test('registry middleware gets one frozen identity without access to raw records', async () => {
  const { container, calls } = setup();
  const { tenantService } = container;
  assert.ok(Object.isFrozen(tenantService));
  assert.equal(tenantService.getTenantBySlug, undefined);
  assert.equal(container.brandingService.getBrandingForVerifiedTenant, undefined);
  const verified = await tenantService.getActiveTenant('acme');
  assert.deepEqual(calls, ['acme']);
  assert.deepEqual(verified, { id: acme.id, slug: 'acme', name: 'Acme', status: 'active' });
  assert.ok(Object.isFrozen(verified));
  assert.deepEqual(await tenantService.getPublicTenantContext('acme'),
    { slug: 'acme', name: 'Acme', status: 'active' });
});

test('missing database assignment permits master reads and denies resource resolution', async () => {
  const { _internal, ...unassigned } = globex;
  const { container, calls } = setup({ records: { globex: unassigned } });
  const identity = { slug: 'globex', name: 'Globex', status: 'active' };
  assert.deepEqual(await container.tenantService.getPublicTenantContext('globex'), identity);
  const { branding, ...context } = await container.tenantConfigService.getPublicTenantConfig('globex');
  assert.deepEqual(context, identity);
  assert.equal(branding.displayName, 'Globex');
  await assert.rejects(container.resolveTenantDatabase('globex'),
    { code: 'INVALID_TENANT_RECORD', statusCode: 500 });
  assert.deepEqual(calls, ['globex', 'globex', globex.id, 'globex']);
});

test('registry identity preserves branded errors and sanitizes repository diagnostics', async () => {
  const { ServiceError, SERVICE_ERROR_BRAND } = require('../src/utils/service-error');
  const cause = new Error('private registry detail');
  const { container } = setup({ records: { get acme() { throw cause; } } });
  await assert.rejects(container.tenantService.getActiveTenant('acme'), (error) => {
    assert.ok(error instanceof ServiceError);
    assert.equal(error[SERVICE_ERROR_BRAND], true);
    assert.equal(error.cause, cause);
    assert.equal(error.internalMessage, 'Tenant repository lookup failed');
    assert.equal(error.message, 'Unable to look up tenant');
    assert.equal(error.statusCode, 503);
    assert.deepEqual(JSON.parse(JSON.stringify(error)), {
      success: false, error: { code: 'TENANT_REPOSITORY_FAILURE', message: error.message },
    });
    return true;
  });
});

test('config handler selects custom branding once and omits all private metadata', async () => {
  const { calls, handlers } = setup({ brand: { tenantId: acme.id, branding, private: true } });
  let body;
  const res = {
    status(code) { assert.equal(code, 200); return this; },
    json(value) { body = value; },
  };
  await handlers.publicConfig({ tenantContext: { slug: 'acme' }, query: { slug: 'globex' } }, res);
  assert.deepEqual(body, { success: true, data: { slug: 'acme', name: 'Acme', status: 'active', branding } });
  assert.deepEqual(calls, ['acme', acme.id]);
});

test('null selects default branding and mismatch fails closed', async () => {
  const { container } = setup();
  assert.equal((await container.brandingService.getTenantBranding('acme')).displayName, 'Acme');
  const other = setup({ brand: { tenantId: globex.id, branding } });
  await assert.rejects(other.container.tenantConfigService.getPublicTenantConfig('acme'),
    { code: 'BRANDING_TENANT_MISMATCH' });
});

test('concurrent requests use only verified database assignments, ignoring client overrides', async () => {
  const { handlers } = setup();
  await Promise.all([acme, globex].map(async (tenant) => {
    const other = tenant === acme ? globex : acme;
    const req = {
      tenantContext: { slug: tenant.slug }, tenant: other, tenantDb: other._internal.database,
      headers: { 'x-tenant-id': other.id }, query: { database: other._internal.database },
      body: { tenantId: other.id, slug: other.slug },
    };
    let continued = false;
    await handlers.resolveTenantDatabase(req, {}, () => { continued = true; });
    assert.equal(continued, true);
    assert.equal(req.tenant.id, tenant.id);
    assert.equal(req.tenant._internal, undefined);
    assert.equal(req.tenantDb.Example, tenant._internal.database);
    assert.ok(!Object.keys(req).includes('tenantDb'));
  }));
});

test('missing context, invalid slug and unknown tenants cannot select a database', async () => {
  const { calls, handlers, container } = setup();
  await assert.rejects(handlers.resolveTenantDatabase({ body: acme }), { code: 'INVALID_TENANT_SLUG' });
  await assert.rejects(container.resolveTenantDatabase({ slug: 'acme' }), { code: 'INVALID_TENANT_SLUG' });
  await assert.rejects(container.resolveTenantDatabase('missing'), { code: 'TENANT_NOT_FOUND' });
  assert.deepEqual(calls, ['missing']);
});

test('suspended, mismatched and malformed records never reach tenant models', async () => {
  for (const change of [
    { status: 'suspended' }, { slug: 'globex' }, { id: 'undefined' }, { id: ' ' },
    ...[undefined, 'REGISTRY', 'admin', 'a/b', ' db', 'x'.repeat(65)].map(
      (database) => ({ _internal: { database } })),
  ]) {
    const { calls, container } = setup({ records: { acme: { ...acme, ...change } } });
    await assert.rejects(container.resolveTenantDatabase('acme'), { name: 'ServiceError' });
    assert.deepEqual(calls, ['acme']);
  }
});

test('provider exceptions never expose driver details in API errors', async () => {
  const { container } = setup({ models() { throw new Error('private-detail'); } });
  await assert.rejects(container.resolveTenantDatabase('acme'), (error) => {
    assert.equal(error.statusCode, 503);
    assert.deepEqual(error.toJSON(), {
      success: false, error: { code: 'TENANT_DATABASE_UNAVAILABLE', message: 'Tenant database unavailable' },
    });
    return true;
  });
});

test('connection failure reaches the lifecycle without private diagnostics', async () => {
  const hooks = createDatabaseHooks({
    async connectMasterDatabase() { throw new Error('private-detail'); },
  }, tenantOnly);
  const opening = hooks.connectDatabase();
  await assert.rejects(opening, { message: 'Master database connection failed' });
  assert.equal(hooks.connectDatabase(), opening);
});

test('shutdown closes both pools once and prevents delayed initialization', async () => {
  const { hooks, calls } = setup();
  await Promise.all([hooks.closeTenantConnections(), hooks.closeTenantConnections()]);
  await Promise.all([hooks.closeDatabase(), hooks.closeDatabase()]);
  assert.deepEqual(calls, ['close tenants', 'close master']);
  assert.throws(() => hooks.buildContainer({ masterConnection: {} }));
});

test('master cleanup runs even if tenant shutdown fails', async () => {
  const { hooks, calls } = setup({ close() { throw new Error('private-detail'); } });
  await assert.rejects(hooks.closeTenantConnections(), { message: 'Tenant database cleanup failed' });
  await hooks.closeDatabase();
  assert.deepEqual(calls, ['close master']);
});

test('HTTP error brand preserves codes without serializing private server diagnostics', () => {
  const { ServiceError, SERVICE_ERROR_BRAND } = require('../src/utils/service-error');
  for (const publicMessage of [undefined, '', '  ', { value: 'private-detail' }]) {
    const error = new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR', message: 'private-detail', publicMessage,
      cause: new Error('private-detail'),
    });
    assert.equal(error[SERVICE_ERROR_BRAND], true);
    assert.equal(error.hasPublicMessage(), false);
    assert.equal(error.getPublicMessage(), null);
    assert.equal(error.message, 'Internal server error');
    assert.doesNotMatch(JSON.stringify(error), /private-detail/);
    assert.doesNotMatch(JSON.stringify({ ...error }), /private-detail/);
  }
});

test('readiness cannot use a container without the official branding repository interface', () => {
  const hooks = createDatabaseHooks({
    createTenantModelRegistry: () => ({}),
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({}),
    createMasterDatabaseProvider: () => ({
      tenantRepository: { async findBySlug() {} },
      tenantBrandingRepository: {},
    }),
  }, tenantOnly);
  assert.throws(() => hooks.buildContainer({ masterConnection: {} }),
    { message: 'Tenant container initialization failed' });
});

test('repository failures retain the diagnostic without exposing it or the driver cause', async () => {
  const records = {
    get acme() { throw new Error('private-driver-detail'); },
  };
  const { container } = setup({ records });
  await assert.rejects(container.tenantConfigService.getPublicTenantConfig('acme'), (error) => {
    assert.equal(error.internalMessage, 'Tenant repository lookup failed');
    assert.equal(error.message, 'Unable to look up tenant');
    assert.equal(error.cause.message, 'private-driver-detail');
    assert.equal(error.statusCode, 503);
    assert.deepEqual(error.toJSON(), {
      success: false, error: { code: 'TENANT_REPOSITORY_FAILURE', message: error.message },
    });
    assert.doesNotMatch(JSON.stringify({ ...error }), /lookup failed|private-driver-detail/);
    return true;
  });
});

test('HTTP diagnostics remain internal with explicit and fallback public messages', () => {
  const { ServiceError } = require('../src/utils/service-error');
  const missing = new ServiceError({
    code: 'TENANT_NOT_FOUND', statusCode: 404,
    message: 'lookup failed for a missing record', publicMessage: 'Tenant not found',
  });
  const failure = new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR', message: 'internal only',
  });
  assert.equal(missing.internalMessage, 'lookup failed for a missing record');
  assert.equal(missing.message, 'Tenant not found');
  assert.equal(failure.internalMessage, 'internal only');
  assert.equal(failure.message, 'Internal server error');
  for (const error of [missing, failure]) {
    assert.equal(error.toJSON().error.message, error.message);
    assert.ok(!JSON.stringify(error).includes(error.internalMessage));
    assert.ok(!error.stack.includes(error.internalMessage));
  }
});

test('malformed registry IDs produce record errors instead of repository outages', async () => {
  const { container, calls } = setup({ records: { acme: { ...acme, id: 'undefined' } } });
  const expected = { code: 'INVALID_TENANT_RECORD', statusCode: 500 };
  await assert.rejects(container.tenantService.getPublicTenantContext('acme'), expected);
  await assert.rejects(container.tenantConfigService.getPublicTenantConfig('acme'), expected);
  assert.deepEqual(calls, ['acme', 'acme']);
});

test('draining blocks new model resolution and container recreation', async () => {
  const { hooks, container, calls } = setup();
  hooks.stopAcceptingTenantConnections();
  hooks.stopAcceptingTenantConnections();
  await assert.rejects(container.resolveTenantDatabase('acme'), { code: 'TENANT_DATABASE_UNAVAILABLE' });
  assert.deepEqual(calls, ['acme']);
  await assert.rejects(hooks.connectDatabase(), /shutting down/);
  assert.throws(() => hooks.buildContainer({}), /unavailable/);
  await hooks.closeTenantConnections();
  assert.deepEqual(calls, ['acme', 'close tenants']);
  await hooks.closeDatabase();
  assert.equal(calls.at(-1), 'close master');
});

test('shutdown before container creation waits for a single pending master open', async () => {
  const pending = Promise.withResolvers();
  const calls = [];
  const hooks = createDatabaseHooks({
    connectMasterDatabase() { calls.push('open'); return pending.promise; },
    closeMasterDatabase() { calls.push('close'); if (calls.length === 2) throw Error('driver secret'); },
  }, tenantOnly);
  const opening = hooks.connectDatabase();
  assert.equal(hooks.connectDatabase(), opening);
  await Promise.resolve();
  await hooks.closeTenantConnections();
  const closing = hooks.closeDatabase();
  assert.equal(closing, hooks.closeDatabase());
  await Promise.resolve();
  assert.deepEqual(calls, ['open']);
  pending.resolve();
  await opening;
  await assert.rejects(closing, { message: 'Master database cleanup failed' });
  assert.equal(hooks.closeDatabase(), closing);
  assert.deepEqual(calls, ['open', 'close']);
  assert.throws(() => hooks.buildContainer({}), /unavailable/);
});

test('failed provider factory drains its manager exactly once before master close', async () => {
  const calls = [];
  const hooks = createDatabaseHooks({
    createMasterDatabaseProvider: () => ({}),
    createTenantModelRegistry: () => ({}),
    createTenantConnectionManager: () => ({
      stopAcceptingNewConnections: () => calls.push('stop'),
      closeAllTenantConnections: () => calls.push('tenants'),
    }),
    createTenantDatabaseProvider() { throw Error('driver secret'); },
    closeMasterDatabase: () => calls.push('master'),
  }, tenantOnly);
  assert.throws(() => hooks.buildContainer({}), /initialization failed/);
  hooks.stopAcceptingTenantConnections();
  await Promise.all([hooks.closeTenantConnections(), hooks.closeDatabase()]);
  assert.deepEqual(calls, ['stop', 'tenants', 'master']);
});

test('Option C preserves rejected tenant cleanup and reports failure despite server success', async () => {
  const { withCleanupStatus } = require('../src/start');
  let attempts = 0;
  const { hooks, calls } = setup({ close() {
    attempts++;
    throw Error('private detail');
  } });
  const lifecycle = withCleanupStatus({ async shutdown() {
    const first = hooks.closeTenantConnections();
    assert.equal(hooks.closeTenantConnections(), first);
    await assert.rejects(first, { message: 'Tenant database cleanup failed' });
    assert.equal(hooks.closeTenantConnections(), first);
    await hooks.closeDatabase();
    return { ok: true };
  } }, hooks);
  const shutdown = lifecycle.shutdown();
  assert.equal(lifecycle.shutdown(), shutdown);
  assert.deepEqual(await shutdown, { ok: false, cleanupFailures: ['tenant'] });
  assert.equal(lifecycle.shutdown(), shutdown);
  assert.equal(attempts, 1);
  assert.deepEqual(calls, ['close master']);
});

test('origin handler rejects forged context and extra fields before service dispatch', async () => {
  const { handlers } = setup();
  const body = { frontendOrigin: 'https://acme.example' };
  const auth = { userId: 'user', tenantId: acme.id, role: 'owner' };
  for (const [req, statusCode] of [
    [{ body, tenant: acme }, 401],
    [{ body, auth }, 403],
    [{ body, auth, tenant: globex }, 403],
    [{ body, auth, tenant: { ...acme, status: 'suspended' } }, 403],
    [{ body: { ...body, tenantId: globex.id }, auth, tenant: acme }, 400],
    [{ body: { ...body, role: 'owner' }, auth, tenant: acme }, 400],
  ]) await assert.rejects(handlers.updateFrontendOrigin(req, {}), { statusCode });
});
