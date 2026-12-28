'use strict';

// Run in the approved combined checkout per DAY_6_SERVICES_INTEGRATION.md.
// Driver calls are simulated. Unrelated lifecycle probes fail on any RBAC storage access.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

Object.assign(process.env, {
  AUTH_JWT_SECRET: require('node:crypto').randomBytes(32).toString('base64url'),
  AUTH_REFRESH_TOKEN_PEPPER: require('node:crypto').randomBytes(32).toString('base64url'),
  NODE_ENV: 'production', CLIENT_URL: 'https://tenantos.example', PORT: '5000',
  ROOT_DOMAIN: 'tenantos.example', RESERVED_SUBDOMAINS: 'www,api,admin,app',
  MONGO_URI: 'mongodb://registry.example', MONGO_DB_NAME: 'registry',
});

const { createRequire } = require('node:module');
const mongoose = createRequire(require.resolve('../../database/package.json'))('mongoose');
const { createTenantHandlers } = require('../src/tenant-handlers');
const { createDatabaseHooks } = require('../src/tenant-integration');
const { loadBackendConfig } = require('../src/config/runtime');
const database = require('../src/database-bindings');

test('official master provider binds both repositories to one master connection', async (t) => {
  assert.equal(database, require('../../database/src/index.js'));
  const master = mongoose.createConnection();
  const { Tenant, TenantBranding, tenantRepository, tenantBrandingRepository } =
    database.createMasterDatabaseProvider({ masterConnection: master });
  assert.equal(Tenant.db, master);
  assert.equal(TenantBranding.db, master);
  const _id = new mongoose.Types.ObjectId();
  const tenantId = String(_id);
  const branding = {
    displayName: 'Acme', primaryColor: '#123456', secondaryColor: '#ABCDEF',
    logoUrl: '', supportEmail: '',
  };
  t.mock.method(Tenant.collection, 'findOne', async (filter, options) => {
    if (filter.slug === 'missing') return null;
    assert.deepEqual(filter, { slug: 'acme' });
    assert.notEqual(options.projection?.['_internal.database'], 0);
    return { _id, slug: 'acme', name: 'Acme', status: 'active', _internal: { database: 'db_a' } };
  });
  t.mock.method(TenantBranding.collection, 'findOne', async (filter) => {
    assert.deepEqual(filter, { tenantId });
    return { tenantId, branding: { ...branding, privateField: true }, privateMetadata: true };
  });
  assert.equal(await tenantRepository.findBySlug('missing'), null);
  const record = await tenantRepository.findBySlug('acme');
  assert.equal(record.id, tenantId);
  assert.equal(record._internal.database, 'db_a');
  assert.deepEqual(await tenantBrandingRepository.findByTenantId(record.id), { tenantId, branding });

  const { createServices } = require('../src/services');
  const { tenantService, tenantConfigService } = createServices({
    tenantRepository, brandingRepository: tenantBrandingRepository,
  });
  const identity = { slug: 'acme', name: 'Acme', status: 'active' };
  assert.deepEqual(await tenantService.getPublicTenantContext('acme'), identity);
  assert.deepEqual(await tenantConfigService.getPublicTenantConfig('acme'), { ...identity, branding });
  await assert.rejects(tenantService.getPublicTenantContext('missing'),
    { code: 'TENANT_NOT_FOUND', statusCode: 404 });
});

// Exercise Godson's default factory separately. start() injects different hooks.
test('registry adapter loads the official provider and services and preserves branded failures', async (t) => {
  const { createTenantRegistryContainer } = require('../src/integration/tenant-registry.adapter');
  const { ServiceError, SERVICE_ERROR_BRAND } = require('../src/utils/service-error');
  const services = require('../src/services');
  const master = mongoose.createConnection();
  const provider = t.mock.method(database, 'createMasterDatabaseProvider');
  const compose = t.mock.method(services, 'createServices');
  const { tenantService } = createTenantRegistryContainer({ masterConnection: master });
  assert.equal(provider.mock.callCount(), 1);
  assert.equal(compose.mock.callCount(), 1);
  const { Tenant, tenantRepository, tenantBrandingRepository } = provider.mock.calls[0].result;
  const dependencies = compose.mock.calls[0].arguments[0];
  assert.equal(dependencies.tenantRepository, tenantRepository);
  assert.equal(dependencies.brandingRepository, tenantBrandingRepository);

  const _id = new mongoose.Types.ObjectId();
  const cause = new Error('private driver detail');
  const reads = t.mock.method(Tenant.collection, 'findOne', async ({ slug }) => {
    if (slug === 'offline') throw cause;
    if (slug === 'missing') return null;
    return {
      _id, slug, frontendOrigin: 'https://acme.example', name: slug === 'broken' ? null : 'Acme',
      status: slug === 'paused' ? 'suspended' : 'active',
      _internal: { database: 'db_a' },
    };
  });
  const identity = await tenantService.getActiveTenant('acme');
  assert.ok(Object.isFrozen(identity));
  assert.equal(reads.mock.callCount(), 1);
  for (const [slug, code, statusCode] of [
    ['missing', 'TENANT_NOT_FOUND', 404],
    ['paused', 'TENANT_INACTIVE', 403],
    ['broken', 'INVALID_TENANT_RECORD', 500],
  ]) {
    await assert.rejects(tenantService.getActiveTenant(slug), { code, statusCode });
  }
  await assert.rejects(tenantService.getActiveTenant('offline'), (error) => {
    assert.ok(error instanceof ServiceError);
    assert.equal(error[SERVICE_ERROR_BRAND], true);
    assert.equal(error.statusCode, 503);
    assert.equal(error.cause, cause);
    assert.equal(error.message, 'Unable to look up tenant');
    assert.equal(error.internalMessage, 'Tenant repository lookup failed');
    assert.deepEqual(JSON.parse(JSON.stringify(error)), {
      success: false, error: { code: 'TENANT_REPOSITORY_FAILURE', message: error.message },
    });
    return true;
  });
  assert.deepEqual(identity, { id: String(_id), frontendOrigin: 'https://acme.example', slug: 'acme', name: 'Acme', status: 'active' });
});

test('concurrent requests reuse one connection and reject changed assignments', async () => {
  const opened = [];
  const manager = database.createTenantConnectionManager({
    uri: 'mongodb://registry.example',
    createConnection(uri, { dbName }) {
      opened.push(dbName);
      return { asPromise: async () => ({ readyState: 1, async close() {} }) };
    },
  });
  const record = { id: 'a'.repeat(24), status: 'active', _internal: { database: 'db_a' } };
  try {
    const [first, second] = await Promise.all([
      manager.getTenantConnection(record), manager.getTenantConnection(record),
    ]);
    assert.equal(first, second);
    await assert.rejects(manager.getTenantConnection({ ...record, _internal: { database: 'db_b' } }),
      /configuration mismatch/);
    assert.deepEqual(opened, ['db_a']);
  } finally {
    await manager.closeAllTenantConnections();
  }
});

function get(server, slug, path) {
  return new Promise((resolve, reject) => {
    const request = http.get({
      hostname: '127.0.0.1', port: server.address().port,
      path: '/api/v1/tenant/' + path + '?slug=other&database=other',
      headers: {
        host: slug + '.tenantos.example', 'x-tenant-id': 'other',
        'x-forwarded-host': 'other.tenantos.example',
      },
    }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(body) }));
    });
    request.on('error', reject);
  });
}

test('real Express lifecycle remains unready on simulated MongoDB failure', async () => {
  const { createServerLifecycle } = require('../src/server');
  const { createAppRuntime } = require('../src/runtime/app-runtime');
  const runtime = createAppRuntime();
  const config = loadBackendConfig();
  const logs = [];
  const lifecycle = createServerLifecycle({
    runtime, appConfig: config,
    logger: { log() {}, error: (message) => logs.push(message) },
    ...createDatabaseHooks({
      ...database,
      async connectMasterDatabase() { throw new Error('private-detail'); },
      // Pair the simulated open with its own close. Real shutdown is process-final.
      async closeMasterDatabase() {},
    }, config),
  });
  assert.deepEqual(await lifecycle.initializeDatabase(), { ready: false, reason: 'connection-failed' });
  assert.equal(runtime.getReadiness().ready, false);
  assert.doesNotMatch(logs.join(''), /private-detail/);
  await lifecycle.shutdown();
});

test('Express, services, Mongoose queries and provider with simulated connections', async (t) => {
  const master = mongoose.createConnection();
  const app = require('../src/app');
  const { start } = require('../src/start');
  const { appRuntime } = require('../src/runtime/app-runtime');
  const router = require('../src/routes/tenant.routes');
  const tenants = { db_acme: mongoose.createConnection(), db_globex: mongoose.createConnection() };
  // This suite simulates driver I/O including retention migration and index creation.
  t.mock.method(mongoose.Collection.prototype, 'createIndex', async () => 'index');
  t.mock.method(mongoose.Collection.prototype, 'updateMany', async () => ({ modifiedCount: 0 }));
  const opened = [];
  const closed = [];
  const ids = { acme: new mongoose.Types.ObjectId(), globex: new mongoose.Types.ObjectId() };
  const branding = {
    displayName: 'Custom', primaryColor: '#123456', secondaryColor: '#ABCDEF',
    logoUrl: 'https://assets.example/logo', supportEmail: 'contact@example.org',
  };
  const Tenant = database.createTenantModel(master);
  const TenantBranding = database.createTenantBrandingModel(master);
  t.mock.method(Tenant.collection, 'findOne', async ({ slug }) => {
    if (slug === 'unknown') return null;
    if (slug === 'offline') throw new Error('private driver detail');
    return {
      _id: ids[slug] || ids.acme, name: slug, slug,
      status: slug === 'paused' ? 'suspended' : 'active',
      _internal: { database: 'db_' + slug },
    };
  });
  t.mock.method(TenantBranding.collection, 'findOne', async ({ tenantId }) =>
    tenantId === String(ids.acme) ? { tenantId, branding } : null);
  t.mock.method(mongoose, 'createConnection', (uri, { dbName }) => {
    opened.push(dbName);
    const connection = dbName === 'registry' ? master : tenants[dbName];
    connection.asPromise = async () => connection;
    connection.close = async () => closed.push(dbName);
    return connection;
  });
  // Simulate the driver's open state without attempting a MongoDB socket.
  Object.defineProperty(master, 'readyState', { value: 1 });
  const listen = app.listen.bind(app);
  t.mock.method(app, 'listen', () => listen(0, '127.0.0.1'));
  const { resolveTenantDatabase } = createTenantHandlers(appRuntime);
  const selected = new Map();
  router.get('/probe', resolveTenantDatabase, (req, res) => {
    selected.set(req.tenant.slug, req.tenantDb.Example.db);
    res.json({ slug: req.tenant.slug });
  });
  const masterProvider = t.mock.method(database, 'createMasterDatabaseProvider');
  const manager = t.mock.method(database, 'createTenantConnectionManager');
  const provider = t.mock.method(database, 'createTenantDatabaseProvider');
  assert.equal(appRuntime.getReadiness().ready, false);
  const lifecycle = start({
    rbacRepositoryProvider: assert.fail,
    modelDefinitions: [{ name: 'Example', schema: new mongoose.Schema({ label: String }) }],
  });
  t.after(() => lifecycle.shutdown());
  const server = lifecycle.getServer();
  if (!server.listening) await once(server, 'listening');
  assert.deepEqual(await lifecycle.getInitialization(), { ready: true });
  const container = appRuntime.getTenantContainer();
  assert.deepEqual(Object.keys(container).sort(), [
    'authService', 'brandingService', 'permissionService', 'resolveTenantDatabase', 'roleService',
    'tenantConfigService', 'tenantService',
  ]);
  assert.equal(typeof container.authService.authenticateAccessToken, 'function');
  assert.equal(appRuntime.getTenantContainer().authService, container.authService);
  assert.equal(appRuntime.getReadiness().ready, true);
  assert.throws(() => start(), /already initiated/);
  assert.equal(manager.mock.callCount(), 1);
  assert.equal(provider.mock.callCount(), 1);
  for (const slug of ['acme', 'globex']) {
    assert.deepEqual(await get(server, slug, ''), {
      status: 200, body: { success: true, data: { slug, name: slug, status: 'active' } },
    });
  }
  assert.deepEqual(await get(server, 'offline', ''), {
    status: 503,
    body: { success: false, error: {
      code: 'TENANT_REPOSITORY_FAILURE', message: 'Unable to look up tenant',
    } },
  });
  assert.deepEqual(await get(server, 'acme', 'config'), {
    status: 200, body: { success: true, data: { slug: 'acme', name: 'acme', status: 'active', branding } },
  });
  const other = await get(server, 'globex', 'config');
  assert.equal(other.body.data.branding.displayName, 'globex');
  assert.equal(other.body.data.status, 'active');
  assert.deepEqual(opened, ['registry']);
  for (const slug of ['acme', 'globex']) {
    assert.deepEqual(await get(server, slug, 'probe'), {
      status: 200, body: { slug },
    });
  }
  assert.equal(selected.get('acme'), tenants.db_acme);
  assert.equal(selected.get('globex'), tenants.db_globex);
  assert.equal((await get(server, 'paused', 'probe')).status, 403);
  const unknown = await get(server, 'unknown', 'config');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'TENANT_NOT_FOUND');
  assert.equal(masterProvider.mock.callCount(), 1);
  assert.deepEqual(opened, ['registry', 'db_acme', 'db_globex']);
  await lifecycle.shutdown();
  assert.equal(appRuntime.getReadiness().ready, false);
  assert.deepEqual(closed.sort(), opened.sort());
});

test('shutdown during master startup closes the late connection once without publishing readiness', async () => {
  const { createServerLifecycle } = require('../src/server');
  const runtime = require('../src/runtime/app-runtime').createAppRuntime();
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const calls = [];
  const config = loadBackendConfig();
  const lifecycle = createServerLifecycle({
    runtime, appConfig: config,
    ...createDatabaseHooks({
      ...database,
      connectMasterDatabase() { started.resolve(); return pending.promise; },
      closeMasterDatabase() { calls.push('close'); },
      createTenantConnectionManager() { calls.push('manager'); },
    }, config),
  });
  const initialization = lifecycle.initializeDatabase();
  await started.promise;
  const shutdown = lifecycle.shutdown();
  assert.equal(runtime.getReadiness().ready, false);
  pending.resolve();
  assert.deepEqual(await initialization, { ready: false, reason: 'shutting-down' });
  await shutdown;
  assert.deepEqual(calls, ['close']);
  assert.equal(runtime.getReadiness().ready, false);
});

test('application config reads the Express environment module before validating runtime fields', t => {
  const envPath = require.resolve('../src/config/env');
  const cached = require.cache[envPath];
  const previous = process.env.PORT;
  t.after(() => {
    process.env.PORT = previous;
    if (cached) require.cache[envPath] = cached;
    else delete require.cache[envPath];
  });
  process.env.PORT = 'invalid';
  require.cache[envPath] = { loaded: true, get exports() { process.env.PORT = '5012'; return {}; } };
  assert.equal(require('../src/config/runtime').loadApplicationConfig().port, 5012);
});

test('real lifecycle reports tenant close failure and still closes master after failed composition', async () => {
  const runtime = require('../src/runtime/app-runtime').createAppRuntime();
  const config = loadBackendConfig();
  const calls = [];
  const errors = [];
  const hooks = createDatabaseHooks({
    ...database,
    connectMasterDatabase() {},
    getMasterConnection: () => mongoose.createConnection(),
    createTenantConnectionManager: () => ({
      stopAcceptingNewConnections() { calls.push('stop'); },
      getTenantConnection() { assert.fail(); },
      closeTenantConnection() {},
      async closeAllTenantConnections() { calls.push('tenant'); throw Error('private detail'); },
    }),
    closeMasterDatabase() { calls.push('master'); },
  }, config, [], () => { throw Error('failed composition'); });
  const lifecycle = require('../src/server').createServerLifecycle({
    ...hooks, runtime, appConfig: config, logger: { log() {}, error(message) { errors.push(message); } },
  });
  assert.deepEqual(await lifecycle.initializeDatabase(), { ready: false, reason: 'connection-failed' });
  assert.equal(runtime.getReadiness().ready, false);
  const integrated = require('../src/start').withCleanupStatus(lifecycle, hooks);
  const shutdown = integrated.shutdown();
  assert.equal(integrated.shutdown(), shutdown);
  assert.deepEqual(await shutdown, { ok: false, cleanupFailures: ['tenant'],
    httpShutdownFailed: false, tenantCleanupFailed: true, masterCleanupFailed: false });
  assert.equal(integrated.shutdown(), shutdown);
  assert.deepEqual(calls, ['stop', 'tenant', 'master']);
  assert.match(errors.join(' '), /Tenant connection cleanup failed/);
  assert.doesNotMatch(errors.join(' '), /private detail/);
});

test('Option C hooks prevent retries even when the official manager permits them', async () => {
  const attempts = [];
  const manager = database.createTenantConnectionManager({
    uri: 'mongodb://registry.example',
    createConnection(uri, { dbName }) {
      return { asPromise: async () => ({
        readyState: 1,
        async close() {
          attempts.push(dbName);
          if (dbName === 'db_b' && attempts.filter(name => name === dbName).length === 1) {
            throw Error('transient driver failure');
          }
        },
      }) };
    },
  });
  const config = loadBackendConfig();
  const hooks = createDatabaseHooks({
    ...database,
    createTenantConnectionManager: () => manager,
    closeMasterDatabase: () => attempts.push('master'),
  }, config, [], undefined, undefined, assert.fail);
  hooks.buildContainer({ masterConnection: mongoose.createConnection() });
  for (const id of ['a', 'b']) {
    await manager.getTenantConnection({ id: id.repeat(24), status: 'active', _internal: { database: 'db_' + id } });
  }
  hooks.stopAcceptingTenantConnections();
  const failed = hooks.closeTenantConnections();
  assert.equal(failed, hooks.closeTenantConnections());
  await assert.rejects(failed, { message: 'Tenant database cleanup failed' });
  assert.equal(hooks.closeTenantConnections(), failed);
  await hooks.closeDatabase();
  assert.deepEqual(attempts, ['db_a', 'db_b', 'master']);
});

test('Option C waits for a pending tenant open and never reacquires it during shutdown', async () => {
  const pending = Promise.withResolvers();
  const opening = Promise.withResolvers();
  const calls = [];
  const manager = database.createTenantConnectionManager({
    uri: 'mongodb://registry.example',
    createConnection() {
      opening.resolve();
      return { asPromise: () => pending.promise };
    },
  });
  const hooks = createDatabaseHooks({
    ...database,
    createTenantConnectionManager: () => manager,
    closeMasterDatabase: () => calls.push('master'),
  }, loadBackendConfig(), [], undefined, undefined, assert.fail);
  hooks.buildContainer({ masterConnection: mongoose.createConnection() });
  const record = { id: 'a'.repeat(24), status: 'active', _internal: { database: 'db_a' } };
  const denied = assert.rejects(manager.getTenantConnection(record), /shutting down/);
  await opening.promise;
  hooks.stopAcceptingTenantConnections();
  const tenantClose = hooks.closeTenantConnections();
  const masterClose = hooks.closeDatabase();
  assert.equal(masterClose, hooks.closeDatabase());
  await Promise.resolve();
  assert.deepEqual(calls, []);
  pending.resolve({ readyState: 1, async close() { calls.push('tenant'); } });
  await Promise.all([denied, tenantClose, masterClose]);
  await assert.rejects(manager.getTenantConnection(record), /shutting down/);
  assert.deepEqual(calls, ['tenant', 'master']);
});

test('startup signal handler sets nonzero exit status for failed cleanup without leaking details', () => {
  const { spawnSync } = require('node:child_process');
  const child = spawnSync(process.execPath, ['-e', `
    const app = require('./src/app');
    const listen = app.listen.bind(app);
    app.listen = () => listen(0, '127.0.0.1');
    const db = require('./src/database-bindings');
    db.connectMasterDatabase = async () => {};
    db.getMasterConnection = () => require('mongoose').createConnection();
    db.closeMasterDatabase = async () => { throw Error('private-driver-value'); };
    const lifecycle = require('./src/start').start({ rbacRepositoryProvider: require('node:assert/strict').fail });
    lifecycle.getInitialization().then(result => {
      if (!result.ready) process.exit(2);
      process.emit('SIGTERM');
      lifecycle.shutdown().then(outcome => {
        if (outcome.ok || outcome.cleanupFailures.join() !== 'master') process.exit(3);
        console.log('verified master failure');
      });
    });
  `], { cwd: require('node:path').join(__dirname, '..'), encoding: 'utf8', timeout: 15000 });
  assert.equal(child.status, 1);
  assert.match(child.stdout, /verified master failure/);
  assert.doesNotMatch(child.stdout + child.stderr, /private-driver-value/);
});
