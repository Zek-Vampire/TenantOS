'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  setupTestDatabase,
  teardownTestDatabase,
  isCleanupComplete,
  getCleanupError,
  getTestDatabaseName,
  TEST_DATABASE_PREFIX,
} = require('../helpers/test-database');

const {
  createTenantConnectionManager,
} = require('../../src/database/tenant-connection-manager');

const {
  validateTestUri,
} = require('../helpers/test-uri');

const dbName = getTestDatabaseName();
assert.equal(
  dbName.startsWith(TEST_DATABASE_PREFIX),
  true,
  'Test database name must start with tenantos_test_ prefix'
);

const FAILURE_PORT = 27018;
const FAILURE_URI = `mongodb://127.0.0.1:${FAILURE_PORT}/${dbName}`;
const failureValidation = validateTestUri(FAILURE_URI);
assert.equal(failureValidation.databaseName, dbName);
assert.equal(failureValidation.host, '127.0.0.1');

const WORKING_URI = process.env.TENANTOS_TEST_MONGODB_URI;

const RUN_SUFFIX = `${Date.now().toString(36)}-${process.pid}`;
let seq = 0;
function makeTenantId(label) {
  return `tenant-test-lifecycle-${RUN_SUFFIX}-${label}-${++seq}`;
}

function makeTenant(label) {
  const id = makeTenantId(label);
  return {
    id,
    slug: `life-${label}`,
    status: 'active',
    _internal: {
      database: `tenantos_test_l${seq}`,
    },
  };
}

let testDbConnection;
let tenantConnectionManager;
let tenantDatabaseProvider;

test.before(async () => {
  const ctx = await setupTestDatabase();
  testDbConnection = ctx.mongooseConnection;
  tenantConnectionManager = ctx.tenantConnectionManager;
  tenantDatabaseProvider = ctx.tenantDatabaseProvider;
});

test.after(async () => {
  await teardownTestDatabase();

  if (!isCleanupComplete()) {
    throw new Error(`Test cleanup incomplete: ${getCleanupError() || 'unknown error'}`);
  }
});

function createManager({ uri, maxCachedConnections = 5, maxPoolSize = 1 }) {
  return createTenantConnectionManager({
    uri,
    maxCachedConnections,
    maxPoolSize,
  });
}

async function closeManagerSafely(manager) {
  try {
    await manager.closeAllTenantConnections();
  } catch {
  }
}

test('capacity released after individual tenant closure', async () => {
  const manager = createManager({
    uri: WORKING_URI,
    maxCachedConnections: 2,
    maxPoolSize: 1,
  });

  try {
    const tenantA = makeTenant('cap-a');
    const tenantB = makeTenant('cap-b');
    const tenantC = makeTenant('cap-c');

    await manager.getTenantConnection(tenantA);
    await manager.getTenantConnection(tenantB);

    await assert.rejects(
      manager.getTenantConnection(tenantC),
      /capacity reached/
    );

    await manager.closeTenantConnection(tenantA.id);

    await manager.getTenantConnection(tenantC);

    await manager.closeTenantConnection(tenantB.id);
    await manager.closeTenantConnection(tenantC.id);
  } finally {
    await closeManagerSafely(manager);
  }
});

test('closeAll prevents new tenant connections', async () => {
  const manager = createManager({
    uri: WORKING_URI,
    maxCachedConnections: 5,
    maxPoolSize: 1,
  });

  try {
    const tenantA = makeTenant('shutdown-a');
    const tenantB = makeTenant('shutdown-b');

    await manager.getTenantConnection(tenantA);

    await manager.closeAllTenantConnections();

    await assert.rejects(
      manager.getTenantConnection(tenantB),
      /shutting down/
    );
  } finally {
    await closeManagerSafely(manager);
  }
});

test('closeAll closes existing connections', async () => {
  const manager = createManager({
    uri: WORKING_URI,
    maxCachedConnections: 5,
    maxPoolSize: 1,
  });

  try {
    const tenantA = makeTenant('close-a');

    const connection = await manager.getTenantConnection(tenantA);
    assert.equal(connection.readyState, 1);

    await manager.closeAllTenantConnections();

    assert.equal(connection.readyState, 0);
  } finally {
    await closeManagerSafely(manager);
  }
});

test('closeAll is idempotent', async () => {
  const manager = createManager({
    uri: WORKING_URI,
    maxCachedConnections: 5,
    maxPoolSize: 1,
  });

  try {
    const tenantA = makeTenant('idem-a');

    await manager.getTenantConnection(tenantA);

    const firstShutdown = manager.closeAllTenantConnections();
    const secondShutdown = manager.closeAllTenantConnections();

    assert.equal(firstShutdown, secondShutdown);

    await firstShutdown;
    await secondShutdown;
  } finally {
    await closeManagerSafely(manager);
  }
});

test('real MongoDB connection failure is propagated and does not cache', async () => {
  const manager = createManager({
    uri: FAILURE_URI,
    maxCachedConnections: 5,
    maxPoolSize: 1,
  });

  try {
    const tenantA = makeTenant('fail-a');

    await assert.rejects(
      manager.getTenantConnection(tenantA)
    );

    await assert.rejects(
      manager.getTenantConnection(tenantA)
    );
  } finally {
    await closeManagerSafely(manager);
  }
});
