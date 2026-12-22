
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantConnectionManager,
} = require('../../src/database/tenant-connection-manager');

function createMockConnection() {
  return {
    readyState: 1,
    closeCalls: 0,

    async close() {
      this.closeCalls += 1;
      this.readyState = 0;
    },
  };
}

function createTenant(id, database) {
  return {
    id,
    slug: id,
    name: id,
    status: 'active',
    _internal: { database },
  };
}

function createFactory() {
  const calls = [];
  const connections = [];

  function createConnection(uri, options) {
    calls.push({ uri, options });

    return {
      asPromise() {
        const connection = createMockConnection();
        connections.push(connection);
        return Promise.resolve(connection);
      },
    };
  }

  return { createConnection, calls, connections };
}

function createDeferredFactory() {
  const calls = [];
  let resolveConnection;
  let signalStarted;

  const started = new Promise((resolve) => {
    signalStarted = resolve;
  });

  function createConnection(uri, options) {
    calls.push({ uri, options });

    return {
      asPromise() {
        signalStarted();

        return new Promise((resolve) => {
          resolveConnection = resolve;
        });
      },
    };
  }

  return {
    createConnection,
    calls,
    started,

    resolve(connection) {
      if (!resolveConnection) {
        throw new Error('Connection creation has not started');
      }

      resolveConnection(connection);
    },
  };
}

test('uses the configured MongoDB pool size', async () => {
  const factory = createFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    maxPoolSize: 5,
    createConnection: factory.createConnection,
  });

  await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  assert.equal(factory.calls[0].options.maxPoolSize, 5);
  assert.equal(factory.calls[0].options.dbName, 'db_a');

  await manager.closeAllTenantConnections();
});

test('allows cached connections but rejects new tenants after stopping acceptance', async () => {
  const factory = createFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const connectionA = await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  manager.stopAcceptingNewConnections();

  const reusedConnection = await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  assert.strictEqual(reusedConnection, connectionA);

  await assert.rejects(
    manager.getTenantConnection(
      createTenant('tenant-b', 'db_b')
    ),
    /shutting down/
  );

  assert.equal(factory.calls.length, 1);

  await manager.closeAllTenantConnections();
});

test('rejects new connections at capacity without closing existing connections', async () => {
  const factory = createFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    maxCachedConnections: 2,
    createConnection: factory.createConnection,
  });

  const connectionA = await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  const connectionB = await manager.getTenantConnection(
    createTenant('tenant-b', 'db_b')
  );

  await assert.rejects(
    manager.getTenantConnection(
      createTenant('tenant-c', 'db_c')
    ),
    /capacity reached/
  );

  assert.equal(connectionA.readyState, 1);
  assert.equal(connectionB.readyState, 1);
  assert.equal(connectionA.closeCalls, 0);
  assert.equal(connectionB.closeCalls, 0);
  assert.equal(factory.calls.length, 2);

  await manager.closeAllTenantConnections();
});

test('rejects new tenants when all connection slots are pending', async () => {
  const factory = createDeferredFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    maxCachedConnections: 1,
    createConnection: factory.createConnection,
  });

  const firstRequest = manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  await assert.rejects(
    manager.getTenantConnection(
      createTenant('tenant-b', 'db_b')
    ),
    /capacity reached/
  );

  assert.equal(factory.calls.length, 1);

  factory.resolve(createMockConnection());

  await firstRequest;
  await manager.closeAllTenantConnections();
});

test('closes a connection created while shutdown is starting', async () => {
  const factory = createDeferredFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const firstRequest = manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  await factory.started;

  const firstRequestRejection = assert.rejects(
    firstRequest,
    /shutting down/
  );

  const shutdown = manager.closeAllTenantConnections();

  await assert.rejects(
    manager.getTenantConnection(
      createTenant('tenant-b', 'db_b')
    ),
    /shutting down/
  );

  const connection = createMockConnection();

  factory.resolve(connection);

  await firstRequestRejection;
  await shutdown;

  assert.equal(connection.readyState, 0);
  assert.equal(connection.closeCalls, 1);
});

test('closes a tenant connection when tenant closure starts during connection creation', async () => {
  const factory = createDeferredFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const firstRequest = manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  await factory.started;

  const tenantClose = manager.closeTenantConnection('tenant-a');

  const connection = createMockConnection();

  factory.resolve(connection);

  const createdConnection = await firstRequest;

  await tenantClose;

  assert.strictEqual(createdConnection, connection);
  assert.equal(connection.readyState, 0);
  assert.equal(connection.closeCalls, 1);

  await manager.closeTenantConnection('tenant-a');

  assert.equal(connection.closeCalls, 1);

  await manager.closeAllTenantConnections();
});

test('rejects connection retrieval while an individual tenant connection is closing', async () => {
  let resolveClose;
  let signalCloseStarted;
  let createCalls = 0;

  const closeStarted = new Promise((resolve) => {
    signalCloseStarted = resolve;
  });

  const connection = {
    readyState: 1,
    closeCalls: 0,

    close() {
      this.closeCalls += 1;
      signalCloseStarted();

      return new Promise((resolve) => {
        resolveClose = () => {
          this.readyState = 0;
          resolve();
        };
      });
    },
  };

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: () => {
      createCalls += 1;

      return {
        asPromise: () => Promise.resolve(connection),
      };
    },
  });

  const tenant = createTenant('tenant-a', 'db_a');

  await manager.getTenantConnection(tenant);

  const tenantClose = manager.closeTenantConnection('tenant-a');

  await closeStarted;

  await assert.rejects(
    manager.getTenantConnection(tenant),
    /connection is closing/
  );

  assert.equal(createCalls, 1);
  assert.equal(connection.closeCalls, 1);
  assert.equal(connection.readyState, 1);

  resolveClose();

  await tenantClose;

  assert.equal(connection.readyState, 0);
  assert.equal(connection.closeCalls, 1);

  await manager.closeAllTenantConnections();
});

test('rejects invalid connection capacity configuration', () => {
  assert.throws(
    () =>
      createTenantConnectionManager({
        uri: 'mongodb://localhost:27017',
        maxCachedConnections: 0,
      }),
    /maxCachedConnections/
  );

  assert.throws(
    () =>
      createTenantConnectionManager({
        uri: 'mongodb://localhost:27017',
        maxPoolSize: 0,
      }),
    /maxPoolSize/
  );
});

test('reuses the same shutdown promise for concurrent shutdown calls', async () => {
  const factory = createFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  const firstShutdown = manager.closeAllTenantConnections();
  const secondShutdown = manager.closeAllTenantConnections();

  assert.equal(firstShutdown, secondShutdown);

  await Promise.all([firstShutdown, secondShutdown]);
});

test('does not close a connection twice when tenant closure overlaps global shutdown', async () => {
  let resolveClose;
  let signalCloseStarted;

  const closeStarted = new Promise((resolve) => {
    signalCloseStarted = resolve;
  });

  const connection = {
    readyState: 1,
    closeCalls: 0,

    close() {
      this.closeCalls += 1;
      signalCloseStarted();

      return new Promise((resolve) => {
        resolveClose = () => {
          this.readyState = 0;
          resolve();
        };
      });
    },
  };

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: () => ({
      asPromise: () => Promise.resolve(connection),
    }),
  });

  await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  const tenantClose = manager.closeTenantConnection('tenant-a');

  await closeStarted;

  const globalShutdown = manager.closeAllTenantConnections();

  assert.equal(connection.closeCalls, 1);

  resolveClose();

  await Promise.all([tenantClose, globalShutdown]);

  assert.equal(connection.closeCalls, 1);
  assert.equal(connection.readyState, 0);
});

test('handles a failed pending connection when closing a tenant', async () => {
  let rejectConnection;

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: () => ({
      asPromise: () =>
        new Promise((resolve, reject) => {
          rejectConnection = reject;
        }),
    }),
  });

  const firstRequest = manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  const firstRequestRejection = assert.rejects(
    firstRequest,
    /Temporary connection failure/
  );

  while (!rejectConnection) {
    await new Promise((resolve) => setImmediate(resolve));
  }

  rejectConnection(new Error('Temporary connection failure'));

  await firstRequestRejection;

  await assert.doesNotReject(
    manager.closeTenantConnection('tenant-a')
  );

  await assert.doesNotReject(
    manager.closeTenantConnection('tenant-a')
  );
});

test('retries failed tenant connection closes and tracks failures until successful cleanup', async () => {
  const connection = {
    readyState: 1,
    closeCalls: 0,

    async close() {
      this.closeCalls += 1;

      if (this.closeCalls === 1) {
        throw new Error('Temporary close failure');
      }

      this.readyState = 0;
    },
  };

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: () => ({
      asPromise: () => Promise.resolve(connection),
    }),
  });

  await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  assert.deepEqual(
    manager.getFailedTenantConnectionClosures(),
    []
  );

  await assert.rejects(
    manager.closeAllTenantConnections(),
    /failed to close/
  );

  assert.equal(connection.closeCalls, 1);
  assert.equal(connection.readyState, 1);

  const failures = manager.getFailedTenantConnectionClosures();

  assert.equal(failures.length, 1);
  assert.deepEqual(failures[0], {
    tenantId: 'tenant-a',
    dbName: 'db_a',
    error: {
      name: 'Error',
      message: 'Temporary close failure',
    },
  });

  // Changing the returned snapshot must not alter internal tracking.
  failures[0].tenantId = 'changed-tenant';

  assert.equal(
    manager.getFailedTenantConnectionClosures()[0].tenantId,
    'tenant-a'
  );

  // A later explicit shutdown retries the failed connection.
  await manager.closeAllTenantConnections();

  assert.equal(connection.closeCalls, 2);
  assert.equal(connection.readyState, 0);

  // Successful cleanup clears the failure record.
  assert.deepEqual(
    manager.getFailedTenantConnectionClosures(),
    []
  );
});
