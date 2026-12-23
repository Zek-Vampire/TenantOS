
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

test('does not retry failed tenant connection closes and retains failure details', async () => {
  const connection = {
    readyState: 1,
    closeCalls: 0,

    async close() {
      this.closeCalls += 1;
      throw new Error('Temporary close failure');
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

  const shutdownPromise = manager.closeAllTenantConnections();

  await assert.rejects(
    shutdownPromise,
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
      message: 'Tenant database connection cleanup failed',
    },
  });

  // Changing the returned snapshot must not alter internal tracking.
  failures[0].tenantId = 'changed-tenant';

  assert.equal(
    manager.getFailedTenantConnectionClosures()[0].tenantId,
    'tenant-a'
  );

  // Repeated shutdown calls share the original failed promise.
  assert.equal(
    manager.closeAllTenantConnections(),
    shutdownPromise
  );

  await assert.rejects(
    manager.closeAllTenantConnections(),
    /failed to close/
  );

  // The failed connection must never be closed a second time.
  assert.equal(connection.closeCalls, 1);
  assert.equal(connection.readyState, 1);

  // The failure record must remain available.
  assert.equal(
    manager.getFailedTenantConnectionClosures().length,
    1
  );
});

test('surfaces failed cleanup when a pending connection resolves during global shutdown', async () => {
  const factory = createDeferredFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const firstRequest = manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  await factory.started;

  const shutdown = manager.closeAllTenantConnections();

  const connection = createMockConnection();

  connection.close = async function () {
    this.closeCalls += 1;

    throw new Error(
      'Sensitive MongoDB cleanup failure: mongodb://user:password@example.com'
    );
  };

  factory.resolve(connection);

  await assert.rejects(
    firstRequest,
    /Tenant database connection cleanup failed/
  );

  await assert.rejects(
    shutdown,
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.ok(error.errors.length > 0);

      return true;
    }
  );

  assert.equal(connection.closeCalls, 1);
  assert.equal(connection.readyState, 1);

  const repeatedShutdown = manager.closeAllTenantConnections();

  assert.strictEqual(repeatedShutdown, shutdown);

  await assert.rejects(
    repeatedShutdown,
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.ok(error.errors.length > 0);

      return true;
    }
  );

  assert.equal(connection.closeCalls, 1);
});

test('reports multiple tenant cleanup failures without retrying either close', async () => {
  const connections = new Map();

  function createConnection(uri, options) {
    const connection = {
      readyState: 1,
      closeCalls: 0,

      async close() {
        this.closeCalls += 1;

        throw new Error(
          `Sensitive cleanup failure for ${options.dbName}: mongodb://user:password@example.com`
        );
      },
    };

    connections.set(options.dbName, connection);

    return {
      asPromise: () => Promise.resolve(connection),
    };
  }

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection,
  });

  await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  await manager.getTenantConnection(
    createTenant('tenant-b', 'db_b')
  );

  const firstShutdown = manager.closeAllTenantConnections();

  await assert.rejects(
    firstShutdown,
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.errors.length, 2);

      for (const cleanupError of error.errors) {
        assert.equal(
          cleanupError.message,
          'Tenant database connection cleanup failed'
        );

        assert.equal(
          cleanupError.message.includes('mongodb://'),
          false
        );
      }

      return true;
    }
  );

  const connectionA = connections.get('db_a');
  const connectionB = connections.get('db_b');

  assert.equal(connectionA.closeCalls, 1);
  assert.equal(connectionB.closeCalls, 1);
  assert.equal(connectionA.readyState, 1);
  assert.equal(connectionB.readyState, 1);

  const failures = manager.getFailedTenantConnectionClosures();

  assert.equal(failures.length, 2);

  assert.deepEqual(
    failures.map((failure) => failure.tenantId).sort(),
    ['tenant-a', 'tenant-b']
  );

  for (const failure of failures) {
    assert.equal(
      failure.error.message,
      'Tenant database connection cleanup failed'
    );
  }

  const repeatedShutdown = manager.closeAllTenantConnections();

  assert.strictEqual(repeatedShutdown, firstShutdown);

  await assert.rejects(repeatedShutdown, AggregateError);

  assert.equal(connectionA.closeCalls, 1);
  assert.equal(connectionB.closeCalls, 1);
});

test('does not retry failed individual tenant cleanup during repeated or global closure', async () => {
  let signalCloseStarted;

  const closeStarted = new Promise((resolve) => {
    signalCloseStarted = resolve;
  });

  const connection = {
    readyState: 1,
    closeCalls: 0,

    async close() {
      this.closeCalls += 1;
      signalCloseStarted();

      throw new Error(
        'Sensitive cleanup failure: mongodb://user:password@example.com'
      );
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

  const firstClose = manager.closeTenantConnection('tenant-a');
  const concurrentClose = manager.closeTenantConnection('tenant-a');

  assert.strictEqual(concurrentClose, firstClose);

  await closeStarted;

  await assert.rejects(
    firstClose,
    (error) => {
      assert.equal(
        error.message,
        'Tenant database connection cleanup failed'
      );

      assert.equal(
        error.message.includes('mongodb://'),
        false
      );

      return true;
    }
  );

  assert.equal(connection.closeCalls, 1);
  assert.equal(connection.readyState, 1);

  await assert.rejects(
    manager.closeTenantConnection('tenant-a'),
    /Tenant database connection cleanup failed/
  );

  assert.equal(connection.closeCalls, 1);

  const failures = manager.getFailedTenantConnectionClosures();

  assert.equal(failures.length, 1);
  assert.equal(failures[0].tenantId, 'tenant-a');
  assert.equal(
    failures[0].error.message,
    'Tenant database connection cleanup failed'
  );

  await assert.rejects(
    manager.closeAllTenantConnections(),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.errors.length, 1);
      return true;
    }
  );

  assert.equal(connection.closeCalls, 1);
  assert.equal(connection.readyState, 1);
});
