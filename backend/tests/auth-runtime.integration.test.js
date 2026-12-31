'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const baseConfig = require('../src/config/env');
const { appRuntime, createAppRuntime } = require('../src/runtime/app-runtime');
const {
  createApplicationContainer,
  createRuntimeIntegrationLifecycle,
} = require('../src/integration/tenant-registry.adapter');
const { createServerLifecycle } = require('../src/server');
const { authenticate } = require('../src/middleware/auth.middleware');
const { ServiceError } = require('../src/utils/service-error');
const { createAuthService } = require('../src/modules/auth/auth.service');
const { createTokenService } = require('../src/modules/auth/access');

const makeSecret = (label) => crypto.createHash('sha256').update(label).digest('base64url');

const AUTH_CONFIG = Object.freeze({
  secret: makeSecret('phase1b-jwt-secret'),
  pepper: makeSecret('phase1b-refresh-pepper'),
  issuer: 'tenantos',
  audience: 'tenantos-api',
  seconds: 900,
  days: 7,
});

const TENANT_ID = '64b7f0c2a1b2c3d4e5f60718';
const USER_ID = '64b7f0c2a1b2c3d4e5f60719';
const SESSION_ID = '8a4f32b1-5b0a-4e2f-9f77-0b5a1c2d3e4f';
const TOKEN_ID = '4f6f33a2-77c4-4a6c-9f0b-6d8d9e1a2b3c';
const MASTER_URI = 'mongodb://127.0.0.1:27017';
const MASTER_NAME = 'tenantos_master';
const TENANT_DB = 'tenant_acme';
const PRIVATE_CREDENTIAL = 'private-tenant-db-credential';

const activeTenantRecord = Object.freeze({
  id: TENANT_ID,
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
  plan: 'growth',
  frontendOrigin: 'https://acme.example.com',
  _internal: {
    database: TENANT_DB,
    credentials: PRIVATE_CREDENTIAL,
  },
});

const silentLogger = { log() {}, warn() {}, error() {} };

function runtimeConfig(overrides = {}) {
  return Object.freeze({
    ...baseConfig,
    port: 0,
    mongoUri: MASTER_URI,
    mongoDbName: MASTER_NAME,
    ...overrides,
  });
}

function createFakeDatabasePackage({ calls = [], closeAllError = null } = {}) {
  const masterConnection = { readyState: 1, tag: 'fake-master-connection' };
  let connected = false;

  const tenantRepository = {
    async findBySlug(slug) {
      calls.push(['tenantRepository.findBySlug', slug]);
      return slug === 'acme' ? activeTenantRecord : null;
    },
    async findById({ tenantId } = {}) {
      calls.push(['tenantRepository.findById', tenantId]);
      if (tenantId !== TENANT_ID) {
        return null;
      }
      return {
        id: TENANT_ID,
        status: 'active',
        _internal: { database: TENANT_DB },
      };
    },
  };

  const tenantBrandingRepository = {
    async findByTenantId(tenantId) {
      calls.push(['tenantBrandingRepository.findByTenantId', tenantId]);
      return null;
    },
  };

  const identityRepository = {
    async findById({ userId } = {}) {
      calls.push(['identityRepository.findById', userId]);
      if (userId !== USER_ID) {
        return null;
      }
      return { id: USER_ID, email: 'user@example.com', name: 'Test User', status: 'active' };
    },
    async findByEmail({ email } = {}) {
      calls.push(['identityRepository.findByEmail', email]);
      return null;
    },
    async create() {
      throw new Error('identity create is not used in this test');
    },
  };

  const membershipRepository = {
    async findByUserId({ tenantId, userId } = {}) {
      calls.push(['membershipRepository.findByUserId', tenantId, userId]);
      if (tenantId !== TENANT_ID || userId !== USER_ID) {
        return null;
      }
      return { tenantId, userId, role: 'member', status: 'active' };
    },
    async create() {
      throw new Error('membership create is not used in this test');
    },
  };

  const sessionRepository = {
    async create() {
      throw new Error('session create is not used in this test');
    },
    async findById({ tenantId, sessionId } = {}) {
      calls.push(['sessionRepository.findById', tenantId, sessionId]);
      if (tenantId !== TENANT_ID || sessionId !== SESSION_ID) {
        return null;
      }
      return {
        tenantId,
        userId: USER_ID,
        sessionId,
        expiresAt: new Date(Date.now() + 120_000),
        revokedAt: null,
      };
    },
    async findByRefreshTokenHash() {
      return null;
    },
    async rotate() {
      throw new Error('session rotate is not used in this test');
    },
    async revoke() {
      throw new Error('session revoke is not used in this test');
    },
  };

  const databasePackage = {
    async connectMasterDatabase(options) {
      calls.push(['connectMasterDatabase', options.uri, options.dbName]);
      connected = true;
      return masterConnection;
    },
    getMasterConnection() {
      calls.push(['getMasterConnection']);
      if (!connected) {
        throw new Error('Master database is not connected');
      }
      return masterConnection;
    },
    async closeMasterDatabase() {
      calls.push(['closeMasterDatabase']);
      connected = false;
    },
    createMasterDatabaseProvider({ masterConnection: connection }) {
      calls.push(['createMasterDatabaseProvider', connection === masterConnection]);
      return {
        tenantRepository,
        tenantBrandingRepository,
        identityRepository,
      };
    },
    createTenantAuthModelRegistry() {
      calls.push(['createTenantAuthModelRegistry']);
      return {
        getModels(connection) {
          calls.push(['registry.getModels', connection.tenantId, connection.dbName]);
          return {
            Membership: { modelName: 'Membership' },
            Session: { modelName: 'Session' },
          };
        },
      };
    },
    createBillingTenantModelRegistry({ existingRegistry }) {
      calls.push(['createBillingTenantModelRegistry']);
      return {
        async getModels(connection) {
          const existing = await existingRegistry.getModels(connection);
          return {
            ...existing,
            BillingAccountState: { modelName: 'BillingAccountState' },
            Subscription: { modelName: 'Subscription' },
          };
        },
      };
    },
    createTenantConnectionManager({ uri }) {
      calls.push(['createTenantConnectionManager', uri]);
      let acceptingNewConnections = true;
      return {
        stopAcceptingNewConnections() {
          calls.push(['manager.stopAcceptingNewConnections']);
          acceptingNewConnections = false;
        },
        async getTenantConnection(tenant) {
          if (!acceptingNewConnections) {
            throw new Error('Tenant connection manager is shutting down');
          }
          if (!tenant || tenant.status !== 'active') {
            throw new Error('Only active tenants can access their database');
          }
          const dbName = tenant._internal?.database;
          if (typeof dbName !== 'string' || !dbName.trim()) {
            throw new Error('Tenant database name is missing');
          }
          calls.push(['manager.getTenantConnection', tenant.id, tenant.status, dbName]);
          return { tenantId: tenant.id, dbName };
        },
        async closeAllTenantConnections() {
          calls.push(['manager.closeAllTenantConnections']);
          if (closeAllError) {
            throw closeAllError;
          }
        },
      };
    },
    createTenantDatabaseProvider({ connectionManager, modelRegistry }) {
      calls.push(['createTenantDatabaseProvider']);
      return {
        async getTenantModels(tenant) {
          calls.push(['provider.getTenantModels', tenant.id]);
          const connection = await connectionManager.getTenantConnection(tenant);
          return modelRegistry.getModels(connection);
        },
        stopAcceptingNewConnections() {
          calls.push(['provider.stopAcceptingNewConnections']);
          return connectionManager.stopAcceptingNewConnections();
        },
        async closeAll() {
          calls.push(['provider.closeAll']);
          return connectionManager.closeAllTenantConnections();
        },
      };
    },
    createMembershipRepository({ Membership, tenantId }) {
      calls.push(['createMembershipRepository', tenantId, Boolean(Membership)]);
      return membershipRepository;
    },
    createSessionRepository({ Session, tenantId }) {
      calls.push(['createSessionRepository', tenantId, Boolean(Session)]);
      return sessionRepository;
    },
    createRoleRepository() {
      return { findById: assert.fail, findByKey: assert.fail, findAll: assert.fail,
        create: assert.fail, update: assert.fail, delete: assert.fail };
    },
    createPermissionRepository() {
      return { findByKey: assert.fail, findByResourceAndAction: assert.fail,
        findAll: assert.fail, findByIds: assert.fail };
    },
    createRolePermissionRepository() {
      return { findPermissionsByRoleId: assert.fail, assignPermissions: assert.fail,
        removePermission: assert.fail };
    },
    async withRegistration() {
      calls.push(['withRegistration']);
      throw new Error('Registration is disabled');
    },
  };

  return { databasePackage, calls, masterConnection };
}

async function buildContainer(fake, authConfig = AUTH_CONFIG) {
  return await createApplicationContainer({
    masterConnection: fake.masterConnection,
    uri: MASTER_URI,
    databasePackage: fake.databasePackage,
    authConfig,
    masterName: MASTER_NAME,
  });
}

test('runtime container is frozen, exposes only services, and composes providers in order', async () => {
  const fake = createFakeDatabasePackage();
  const container = await buildContainer(fake);

  assert.equal(Object.isFrozen(container), true);
  assert.deepEqual(Object.keys(container).sort(), ['authService', 'getTenantModels', 'initializeTenantRbac', 'permissionService', 'roleService', 'tenantService']);
  assert.equal(Object.isFrozen(container.tenantService), true);
  assert.deepEqual(Object.keys(container.tenantService), ['getActiveTenant', 'updateFrontendOrigin']);
  assert.equal(Object.isFrozen(container.authService), true);
  assert.equal(typeof container.authService.authenticateAccessToken, 'function');

  for (const forbidden of [
    'provider',
    'database',
    'databasePackage',
    'masterConnection',
    'tenantRepository',
    'identityRepository',
    'membershipRepository',
    'sessionRepository',
    'tenantConfigService',
    'brandingService',
    'resolveTenantDatabase',
  ]) {
    assert.equal(Object.hasOwn(container, forbidden), false, `must not expose ${forbidden}`);
  }

  const callNames = fake.calls.map((call) => call[0]);
  const masterIndex = callNames.indexOf('createMasterDatabaseProvider');
  const registryIndex = callNames.indexOf('createTenantAuthModelRegistry');
  const managerIndex = callNames.indexOf('createTenantConnectionManager');
  const providerIndex = callNames.indexOf('createTenantDatabaseProvider');

  assert.ok(masterIndex >= 0);
  assert.ok(masterIndex < registryIndex);
  assert.ok(registryIndex < managerIndex);
  assert.ok(managerIndex < providerIndex);
  assert.deepEqual(fake.calls[managerIndex], ['createTenantConnectionManager', MASTER_URI]);

  const tenant = await container.tenantService.getActiveTenant('acme');

  assert.equal(Object.isFrozen(tenant), true);
  assert.deepEqual(tenant, {
    id: TENANT_ID,
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'active',
    frontendOrigin: 'https://acme.example.com',
  });
  assert.deepEqual(Object.keys(tenant).sort(), ['frontendOrigin', 'id', 'name', 'slug', 'status'].sort());

  const raw = JSON.stringify(tenant);
  for (const secret of ['_internal', TENANT_DB, PRIVATE_CREDENTIAL, 'plan', 'growth']) {
    assert.equal(raw.includes(secret), false, `tenant identity leaked ${secret}`);
  }
});

test('runtime exposed authService.authenticateAccessToken is callable and rejects bad tokens safely', async () => {
  const fake = createFakeDatabasePackage();
  const container = await buildContainer(fake);

  assert.equal(typeof container.authService.authenticateAccessToken, 'function');

  await assert.rejects(
    () => container.authService.authenticateAccessToken({
      accessToken: 'not-a-valid-access-token',
      tenantId: TENANT_ID,
    }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TOKEN_INVALID');
      assert.equal(error.statusCode, 401);
      assert.equal(error.getPublicMessage(), 'Authentication required');
      return true;
    }
  );
});

test('malformed authentication configuration fails safely before any provider is created', async () => {
  const fake = createFakeDatabasePackage();
  const badSecret = 'short-secret-value';

  await assert.rejects(
    async () => await buildContainer(fake, { ...AUTH_CONFIG, secret: badSecret }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      assert.equal(error.getPublicMessage(), 'Authentication unavailable');
      assert.equal(error.message.includes(badSecret), false);
      assert.equal(JSON.stringify(error).includes(badSecret), false);
      return true;
    }
  );

  assert.deepEqual(fake.calls, []);
});

test('production requires authentication configuration when the container is built', async () => {
  const fake = createFakeDatabasePackage();
  const appConfig = runtimeConfig({ isProduction: true, auth: undefined });
  const integration = createRuntimeIntegrationLifecycle({
    appConfig,
    databasePackage: fake.databasePackage,
  });

  await assert.rejects(
    async () => integration.buildContainer({ masterConnection: fake.masterConnection }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.getPublicMessage(), 'Authentication unavailable');
      return true;
    }
  );

  assert.deepEqual(fake.calls, []);
});

test('startup connects master first, composes the tenant provider, and closes tenant connections before master', async () => {
  const fake = createFakeDatabasePackage();
  const runtime = createAppRuntime();
  const appConfig = runtimeConfig({ auth: AUTH_CONFIG });
  const integration = createRuntimeIntegrationLifecycle({
    appConfig,
    databasePackage: fake.databasePackage,
  });
  const lifecycle = createServerLifecycle({
    appConfig,
    runtime,
    integration,
    logger: silentLogger,
  });

  const initialization = await lifecycle.initializeDatabase();

  assert.equal(initialization.ready, true);
  assert.equal(runtime.hasTenantContainer(), true);
  assert.equal(runtime.getReadiness().ready, true);

  const callNames = fake.calls.map((call) => call[0]);
  const expectedOrder = [
    'connectMasterDatabase',
    'getMasterConnection',
    'createMasterDatabaseProvider',
    'createTenantAuthModelRegistry',
    'createTenantConnectionManager',
    'createTenantDatabaseProvider',
  ];
  const positions = expectedOrder.map((name) => callNames.indexOf(name));

  for (let index = 0; index < positions.length; index += 1) {
    assert.ok(positions[index] >= 0, `missing call ${expectedOrder[index]}`);
    if (index > 0) {
      assert.ok(positions[index - 1] < positions[index], `${expectedOrder[index - 1]} must happen before ${expectedOrder[index]}`);
    }
  }

  assert.equal(callNames.includes('manager.closeAllTenantConnections'), false);

  await lifecycle.shutdown();
  await lifecycle.shutdown();

  const finalCallNames = fake.calls.map((call) => call[0]);
  const closeTenantIndex = finalCallNames.indexOf('manager.closeAllTenantConnections');
  const closeMasterIndex = finalCallNames.indexOf('closeMasterDatabase');

  assert.ok(closeTenantIndex >= 0);
  assert.ok(closeMasterIndex > closeTenantIndex, 'tenant connections must close before master');
  assert.equal(finalCallNames.filter((name) => name === 'provider.stopAcceptingNewConnections').length, 1);
  assert.equal(finalCallNames.filter((name) => name === 'provider.closeAll').length, 1);
  assert.equal(finalCallNames.filter((name) => name === 'closeMasterDatabase').length, 1);
  assert.ok(finalCallNames.indexOf('provider.stopAcceptingNewConnections') < closeTenantIndex);
  assert.equal(runtime.getReadiness().ready, false);
});

test('shutdown blocks new tenant connections immediately and closes tenants only after HTTP drain', async () => {
  const fake = createFakeDatabasePackage();
  const runtime = createAppRuntime();
  const appConfig = runtimeConfig({ auth: AUTH_CONFIG });
  const integration = createRuntimeIntegrationLifecycle({
    appConfig,
    databasePackage: fake.databasePackage,
  });
  let releaseDrain;
  const drainGate = new Promise((resolve) => {
    releaseDrain = resolve;
  });
  let drainRequested = false;
  const fakeServer = {
    on() {},
    once() {},
    close(callback) {
      drainRequested = true;
      drainGate.then(() => callback());
    },
  };
  const lifecycle = createServerLifecycle({
    expressApp: { listen: () => fakeServer },
    appConfig,
    runtime,
    integration,
    logger: silentLogger,
  });

  lifecycle.start({ port: 0, initializeDb: false });
  const initialization = await lifecycle.initializeDatabase();
  assert.equal(initialization.ready, true);

  const shutdown = lifecycle.shutdown();
  await new Promise((resolve) => setImmediate(resolve));

  const duringDrainNames = fake.calls.map((call) => call[0]);
  assert.equal(drainRequested, true);
  assert.equal(
    duringDrainNames.filter((name) => name === 'provider.stopAcceptingNewConnections').length,
    0
  );
  assert.equal(duringDrainNames.includes('provider.closeAll'), false);
  assert.equal(duringDrainNames.includes('closeMasterDatabase'), false);

  releaseDrain();
  const result = await shutdown;
  assert.equal(result.ok, true);

  const finalNames = fake.calls.map((call) => call[0]);
  assert.ok(
    finalNames.indexOf('provider.stopAcceptingNewConnections') <
      finalNames.indexOf('provider.closeAll')
  );
  assert.ok(finalNames.indexOf('provider.closeAll') < finalNames.indexOf('closeMasterDatabase'));
});

test('partial startup failure after provider creation closes tenant connections first and then master', async () => {
  const secret = 'runtime-failure-secret-password';
  const fake = createFakeDatabasePackage();
  const runtime = createAppRuntime();
  const logged = [];
  const appConfig = runtimeConfig({ auth: AUTH_CONFIG });
  const integration = createRuntimeIntegrationLifecycle({
    appConfig,
    databasePackage: fake.databasePackage,
    createAuthStorage() {
      throw new Error(`storage failed mongodb://admin:${secret}@127.0.0.1/${TENANT_DB}`);
    },
  });
  const lifecycle = createServerLifecycle({
    appConfig,
    runtime,
    integration,
    logger: {
      log() {},
      warn() {},
      error(message) {
        logged.push(String(message));
      },
    },
  });

  const initialization = await lifecycle.initializeDatabase();

  assert.equal(initialization.ready, false);
  assert.equal(initialization.reason, 'connection-failed');
  assert.equal(runtime.hasTenantContainer(), false);
  assert.equal(runtime.getReadiness().ready, false);

  const callNames = fake.calls.map((call) => call[0]);
  const closeTenantIndex = callNames.indexOf('manager.closeAllTenantConnections');
  const closeMasterIndex = callNames.indexOf('closeMasterDatabase');

  assert.ok(closeTenantIndex >= 0, 'tenant provider cleanup must run');
  assert.ok(closeMasterIndex > closeTenantIndex, 'master cleanup must run after tenant cleanup');

  const output = logged.join('\n');
  assert.equal(output.includes(secret), false);
  assert.equal(output.includes(TENANT_DB), false);
  assert.equal(output.includes('mongodb://admin'), false);

  await lifecycle.shutdown();
  const finalCallNames = fake.calls.map((call) => call[0]);
  assert.equal(finalCallNames.filter((name) => name === 'manager.closeAllTenantConnections').length, 1);
  assert.equal(finalCallNames.filter((name) => name === 'closeMasterDatabase').length, 1);
});

test('shutdown still closes master when tenant connection cleanup fails', async () => {
  const calls = [];
  const runtime = createAppRuntime();
  const lifecycle = createServerLifecycle({
    appConfig: runtimeConfig(),
    runtime,
    connectDatabase: async () => ({ readyState: 1 }),
    getDatabaseConnection: () => ({ readyState: 1 }),
    buildContainer: () =>
      Object.freeze({
        tenantService: Object.freeze({
          async getActiveTenant() {
            return { id: TENANT_ID, slug: 'acme', name: 'Acme', status: 'active' };
          },
        }),
      }),
    closeTenantConnections: async () => {
      calls.push('tenant');
      throw new Error('tenant close failed');
    },
    closeDatabase: async () => {
      calls.push('master');
    },
    logger: silentLogger,
  });

  const initialization = await lifecycle.initializeDatabase();
  assert.equal(initialization.ready, true);

  await lifecycle.shutdown();

  assert.deepEqual(calls, ['tenant', 'master']);
});

test('existing authentication middleware works with the composed authService and keeps the five-field contract', async () => {
  const fake = createFakeDatabasePackage();
  const container = await buildContainer(fake);
  const now = Math.floor(Date.now() / 1000);
  const accessToken = jwt.sign(
    {
      sub: USER_ID,
      tenantId: TENANT_ID,
      sid: SESSION_ID,
      jti: TOKEN_ID,
      iss: AUTH_CONFIG.issuer,
      aud: AUTH_CONFIG.audience,
      iat: now,
      exp: now + 60,
    },
    AUTH_CONFIG.secret,
    { algorithm: 'HS256' }
  );
  const verifiedTenant = Object.freeze({
    id: TENANT_ID,
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'active',
  });
  const req = {
    headers: { authorization: `Bearer ${accessToken}` },
    tenant: verifiedTenant,
  };

  appRuntime.reset();
  appRuntime.setTenantContainer(container);

  try {
    let nextCalls = 0;
    let nextError;

    await authenticate(req, {}, (error) => {
      nextCalls += 1;
      nextError = error;
    });

    assert.equal(nextCalls, 1);
    assert.equal(nextError, undefined);
    assert.equal(Object.isFrozen(req.auth), true);
    assert.deepEqual(Object.keys(req.auth), [
      'userId',
      'sessionId',
      'tenantId',
      'role',
      'tokenId',
    ]);
    assert.deepEqual(req.auth, {
      userId: USER_ID,
      sessionId: SESSION_ID,
      tenantId: TENANT_ID,
      role: 'member',
      tokenId: TOKEN_ID,
    });
    assert.deepEqual(req.tenant, verifiedTenant);

    const raw = JSON.stringify(req.auth);
    for (const secret of [TENANT_DB, PRIVATE_CREDENTIAL, AUTH_CONFIG.secret]) {
      assert.equal(raw.includes(secret), false);
    }

    const callNames = fake.calls.map((call) => call[0]);
    assert.ok(callNames.includes('provider.getTenantModels'));
    assert.ok(callNames.includes('createMembershipRepository'));
    assert.ok(callNames.includes('createSessionRepository'));
  } finally {
    appRuntime.reset();
  }
});

function makeAuthDeps(tokenService) {
  return {
    identityRepository: {
      findById: async () => ({ id: USER_ID, email: 'user@example.com', status: 'active' }),
      findByEmail: async () => ({ id: USER_ID, email: 'user@example.com', status: 'active', passwordHash: 'any' }),
      create: async () => ({ id: USER_ID, email: 'user@example.com', status: 'active' }),
    },
    membershipRepositoryProvider: async () => ({
      findByUserId: async () => ({ userId: USER_ID, status: 'active', role: 'member' }),
      create: async () => ({ userId: USER_ID, status: 'active', role: 'member' }),
    }),
    sessionRepositoryProvider: async () => ({
      create: async () => ({ sessionId: SESSION_ID, userId: USER_ID, expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      findById: async () => ({ sessionId: SESSION_ID, userId: USER_ID, expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      findByRefreshTokenHash: async () => ({ sessionId: SESSION_ID, userId: USER_ID, expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      rotate: async () => ({ sessionId: SESSION_ID, userId: USER_ID, expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      revoke: async () => ({ sessionId: SESSION_ID, userId: USER_ID, expiresAt: new Date(Date.now() + 120000), revokedAt: new Date() }),
    }),
    passwordService: { hash: async () => 'hash', verify: async () => true },
    tokenService,
    refreshService: {
      generate: () => ({ refreshToken: 'x', refreshTokenHash: 'y' }),
      digest: async () => 'z',
      deadline: () => new Date(Date.now() + 86400000),
    },
  };
}

function makeTokenTestService() {
  return createTokenService({
    secret: makeSecret('jwt-audit-secret'),
    issuer: AUTH_CONFIG.issuer,
    audience: AUTH_CONFIG.audience,
    seconds: AUTH_CONFIG.seconds,
  });
}

test('authenticateAccessToken rejects expired JWT through real token service', async () => {
  const tokenService = makeTokenTestService();
  const authService = createAuthService(makeAuthDeps(tokenService));
  const now = Math.floor(Date.now() / 1000);
  const expiredToken = jwt.sign(
    {
      sub: USER_ID, tenantId: TENANT_ID, sid: SESSION_ID, jti: TOKEN_ID,
      iss: AUTH_CONFIG.issuer, aud: AUTH_CONFIG.audience, iat: now - 120, exp: now - 60,
    },
    makeSecret('jwt-audit-secret'), { algorithm: 'HS256' }
  );

  await assert.rejects(
    () => authService.authenticateAccessToken({ accessToken: expiredToken, tenantId: TENANT_ID }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TOKEN_INVALID');
      assert.equal(error.statusCode, 401);
      assert.equal(error.getPublicMessage(), 'Authentication required');
      return true;
    }
  );
});

test('authenticateAccessToken rejects JWT with wrong issuer through real token service', async () => {
  const tokenService = makeTokenTestService();
  const authService = createAuthService(makeAuthDeps(tokenService));
  const now = Math.floor(Date.now() / 1000);
  const wrongIssuerToken = jwt.sign(
    {
      sub: USER_ID, tenantId: TENANT_ID, sid: SESSION_ID, jti: TOKEN_ID,
      iss: 'wrong-issuer', aud: AUTH_CONFIG.audience, iat: now, exp: now + 60,
    },
    makeSecret('jwt-audit-secret'), { algorithm: 'HS256' }
  );

  await assert.rejects(
    () => authService.authenticateAccessToken({ accessToken: wrongIssuerToken, tenantId: TENANT_ID }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TOKEN_INVALID');
      assert.equal(error.statusCode, 401);
      return true;
    }
  );
});

test('authenticateAccessToken rejects JWT with wrong audience through real token service', async () => {
  const tokenService = makeTokenTestService();
  const authService = createAuthService(makeAuthDeps(tokenService));
  const now = Math.floor(Date.now() / 1000);
  const wrongAudienceToken = jwt.sign(
    {
      sub: USER_ID, tenantId: TENANT_ID, sid: SESSION_ID, jti: TOKEN_ID,
      iss: AUTH_CONFIG.issuer, aud: 'wrong-audience', iat: now, exp: now + 60,
    },
    makeSecret('jwt-audit-secret'), { algorithm: 'HS256' }
  );

  await assert.rejects(
    () => authService.authenticateAccessToken({ accessToken: wrongAudienceToken, tenantId: TENANT_ID }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TOKEN_INVALID');
      assert.equal(error.statusCode, 401);
      return true;
    }
  );
});
