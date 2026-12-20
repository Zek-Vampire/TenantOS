'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const mongoose = require('mongoose');

const config = require('../src/config/env');
const { createServerLifecycle } = require('../src/server');
const { appRuntime } = require('../src/runtime/app-runtime');

// A configured copy of the real config. It has no real connection string
// values in it: the tests inject fake connect/close functions instead.
const testConfig = Object.freeze({
  ...config,
  port: 0,
  mongoUri: 'mongodb://127.0.0.1:27017',
  mongoDbName: 'tenantos_test',
});

const fakeModel = {
  findOne() {
    return {
      select() {
        return this;
      },
      lean() {
        return Promise.resolve(null);
      },
    };
  },
};

// Connection-like object. It opens nothing and needs no MongoDB server.
function createFakeConnection() {
  return {
    readyState: 0,
    models: {},
    model() {
      return fakeModel;
    },
  };
}

function createFakeContainer() {
  return Object.freeze({
    tenantService: Object.freeze({
      async getActiveTenant(slug) {
        return {
          id: `tenant-${slug}`,
          slug,
          name: 'Test Tenant',
          status: 'active',
        };
      },
    }),
  });
}

// TEST DOUBLE - NOT THE OFFICIAL PACKAGE.
// The official database package is not present in this checkout. This mirrors
// origin/Rojin database/src/database/master-connection.js promise ordering:
// async connect/close wrappers, the then/catch/finally connection chain, and a
// close that awaits connectionPromise.catch(() => {}) before closing the
// captured masterConnection. openConnection replaces
// mongoose.createConnection(...).asPromise().
function createRojinMasterConnectionTestDouble({ openConnection }) {
  let masterConnection = null;
  let connectionPromise = null;

  async function connectMasterDatabase({ uri, dbName }) {
    if (typeof uri !== 'string' || !uri.trim()) {
      throw new Error('MongoDB connection URI is required');
    }

    if (typeof dbName !== 'string' || !dbName.trim()) {
      throw new Error('Master database name is required');
    }

    if (masterConnection?.readyState === 1) {
      return masterConnection;
    }

    if (connectionPromise) {
      return connectionPromise;
    }

    connectionPromise = openConnection(uri, dbName)
      .then((connection) => {
        masterConnection = connection;
        return connection;
      })
      .catch((error) => {
        masterConnection = null;
        throw error;
      })
      .finally(() => {
        connectionPromise = null;
      });

    return connectionPromise;
  }

  function getMasterConnection() {
    if (!masterConnection || masterConnection.readyState !== 1) {
      throw new Error('Master database is not connected');
    }

    return masterConnection;
  }

  async function closeMasterDatabase() {
    if (connectionPromise) {
      await connectionPromise.catch(() => {});
    }

    if (masterConnection) {
      const connection = masterConnection;
      masterConnection = null;
      await connection.close();
    }
  }

  return {
    connectMasterDatabase,
    getMasterConnection,
    closeMasterDatabase,
  };
}

const silentLogger = { log() {}, warn() {}, error() {} };

function startListening(lifecycle, options = {}) {
  const server = lifecycle.start({ port: 0, ...options });

  return new Promise((resolve, reject) => {
    if (server.listening) {
      resolve(server);
      return;
    }

    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });
}

function request(port, path, host = 'tenantos.local') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers: { Host: host, Connection: 'close' },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let body = raw;
          try {
            body = JSON.parse(raw);
          } catch {
            body = raw;
          }
          resolve({ status: res.statusCode, body });
        });
      }
    );

    req.on('error', reject);
    req.end();
  });
}

test.beforeEach(() => {
  appRuntime.reset();
});

test.after(() => {
  appRuntime.reset();
});

test('HTTP server starts when MongoDB is unavailable', async () => {
  const failingConnect = () => Promise.reject(new Error('connect ECONNREFUSED'));
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: failingConnect,
    getDatabaseConnection: () => {
      throw new Error('not connected');
    },
    closeDatabase: async () => {},
    logger: silentLogger,
  });

  const server = await startListening(lifecycle);

  try {
    assert.equal(server.listening, true);
    const response = await request(server.address().port, '/api/v1/health');
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  } finally {
    await lifecycle.shutdown();
  }
});

test('liveness endpoint returns 200 without MongoDB', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: () => Promise.reject(new Error('no database')),
    getDatabaseConnection: () => {
      throw new Error('not connected');
    },
    closeDatabase: async () => {},
    logger: silentLogger,
  });

  const server = await startListening(lifecycle);

  try {
    const port = server.address().port;

    for (const host of ['tenantos.local', 'acme.tenantos.local', '127.0.0.1']) {
      const response = await request(port, '/api/v1/health', host);
      assert.equal(response.status, 200, `liveness must answer on host ${host}`);
      assert.equal(response.body.success, true);
    }
  } finally {
    await lifecycle.shutdown();
  }
});

test('readiness returns 503 before database initialization', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: () => Promise.reject(new Error('must not be called')),
    closeDatabase: async () => {},
    logger: silentLogger,
  });

  const server = await startListening(lifecycle, { initializeDb: false });

  try {
    const response = await request(server.address().port, '/api/v1/health/ready');

    assert.equal(response.status, 503);
    assert.deepEqual(response.body, {
      success: false,
      data: {
        ready: false,
        dependencies: {
          masterDatabase: 'disconnected',
          tenantContainer: 'uninitialized',
        },
      },
    });
  } finally {
    await lifecycle.shutdown();
  }
});

test('readiness returns 200 after a successful connection and container creation', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {},
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  const server = await startListening(lifecycle);

  try {
    const result = await lifecycle.getInitialization();
    assert.equal(result.ready, true);

    const response = await request(server.address().port, '/api/v1/health/ready');

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, {
      success: true,
      data: {
        ready: true,
        dependencies: {
          masterDatabase: 'connected',
          tenantContainer: 'initialized',
        },
      },
    });
  } finally {
    await lifecycle.shutdown();
  }
});

test('a failed connection does not create a tenant container', async () => {
  let containerCalls = 0;

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: () => Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:27017')),
    closeDatabase: async () => {},
    buildContainer: () => {
      containerCalls += 1;
      return { tenantService: {} };
    },
    logger: silentLogger,
  });

  lifecycle.start({ port: 0, initializeDb: false });
  const result = await lifecycle.initializeDatabase();

  try {
    assert.equal(result.ready, false);
    assert.equal(result.reason, 'connection-failed');
    assert.equal(containerCalls, 0);
    assert.equal(appRuntime.hasTenantContainer(), false);
    assert.equal(appRuntime.getReadiness().ready, false);
  } finally {
    await lifecycle.shutdown();
  }
});

test('a failed connection does not crash the HTTP server', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: () => Promise.reject(new Error('database down')),
    getDatabaseConnection: () => {
      throw new Error('not connected');
    },
    closeDatabase: async () => {},
    logger: silentLogger,
  });

  const server = await startListening(lifecycle);

  try {
    await lifecycle.getInitialization();

    const live = await request(server.address().port, '/api/v1/health');
    const ready = await request(server.address().port, '/api/v1/health/ready');

    assert.equal(live.status, 200);
    assert.equal(ready.status, 503);
  } finally {
    await lifecycle.shutdown();
  }
});

test('container initialization happens exactly once', async () => {
  let connectCalls = 0;
  let containerCalls = 0;

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => {
      connectCalls += 1;
      return createFakeConnection();
    },
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {},
    buildContainer: ({ masterConnection }) => {
      containerCalls += 1;
      assert.ok(masterConnection, 'the real connection is passed to the container');
      return { tenantService: { ready: true } };
    },
    logger: silentLogger,
  });

  lifecycle.start({ port: 0 });
  await lifecycle.getInitialization();
  await lifecycle.initializeDatabase();

  try {
    assert.equal(connectCalls, 1);
    assert.equal(containerCalls, 1);
    assert.equal(appRuntime.hasTenantContainer(), true);

    // The runtime refuses a second container.
    assert.throws(
      () => appRuntime.setTenantContainer({ tenantService: {} }),
      (error) => error.code === 'SERVICE_CONFIGURATION_ERROR' && error.statusCode === 500
    );
  } finally {
    await lifecycle.shutdown();
  }
});

test('importing the server module starts no listener, no handler and no connection', () => {
  const serverPath = require.resolve('../src/server');
  const sigintBefore = process.listenerCount('SIGINT');
  const sigtermBefore = process.listenerCount('SIGTERM');
  const connectionsBefore = mongoose.connections.length;

  delete require.cache[serverPath];
  const reloaded = require(serverPath);

  assert.equal(process.listenerCount('SIGINT'), sigintBefore);
  assert.equal(process.listenerCount('SIGTERM'), sigtermBefore);
  assert.equal(mongoose.connections.length, connectionsBefore);
  assert.equal(typeof reloaded.createServerLifecycle, 'function');
  assert.equal(appRuntime.getReadiness().ready, false);
});

test('shutdown marks readiness false', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {},
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  await startListening(lifecycle);
  await lifecycle.getInitialization();
  assert.equal(appRuntime.getReadiness().ready, true);

  await lifecycle.shutdown();

  assert.equal(appRuntime.getReadiness().ready, false);
  assert.equal(appRuntime.isShuttingDown(), true);
});

test('shutdown closes the HTTP listener', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {},
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  const server = await startListening(lifecycle);
  await lifecycle.getInitialization();
  const port = server.address().port;

  await lifecycle.shutdown();

  assert.equal(lifecycle.isStarted(), false);

  let refused = false;
  try {
    await request(port, '/api/v1/health');
  } catch {
    refused = true;
  }

  assert.equal(refused, true, 'the listener must not answer after shutdown');
});

test('shutdown closes the master database connection', async () => {
  let closeCalls = 0;

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {
      closeCalls += 1;
    },
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  await startListening(lifecycle);
  await lifecycle.getInitialization();

  await lifecycle.shutdown();

  assert.equal(closeCalls, 1);
});

test('repeated shutdown calls do not close resources twice', async () => {
  let closeCalls = 0;

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {
      closeCalls += 1;
    },
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  await startListening(lifecycle);
  await lifecycle.getInitialization();

  await Promise.all([lifecycle.shutdown(), lifecycle.shutdown()]);
  await lifecycle.shutdown({ signal: 'SIGTERM' });

  assert.equal(closeCalls, 1);
});

test('shutdown stops new tenant connections before HTTP drain and closes tenants after drain', async () => {
  const calls = [];
  let releaseDrain;
  const drainGate = new Promise((resolve) => {
    releaseDrain = resolve;
  });
  const fakeApp = {
    listen() {
      return {
        on() {},
        close(callback) {
          calls.push('http.close.requested');
          drainGate.then(() => {
            calls.push('http.drained');
            callback();
          });
        },
      };
    },
  };
  const lifecycle = createServerLifecycle({
    expressApp: fakeApp,
    appConfig: testConfig,
    runtime: appRuntime,
    stopAcceptingTenantConnections: () => {
      calls.push('stopNewTenants');
    },
    closeTenantConnections: async () => {
      calls.push('closeTenants');
    },
    closeDatabase: async () => {
      calls.push('closeMaster');
    },
    logger: silentLogger,
  });

  lifecycle.start({ port: 0, initializeDb: false });
  const shutdown = lifecycle.shutdown();
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(calls, ['stopNewTenants', 'http.close.requested']);

  releaseDrain();
  await shutdown;

  assert.deepEqual(calls, [
    'stopNewTenants',
    'http.close.requested',
    'http.drained',
    'closeTenants',
    'closeMaster',
  ]);
});

test('shutdown still closes the database when HTTP shutdown fails', async () => {
  let closeCalls = 0;

  const failingApp = {
    listen() {
      return {
        on() {},
        close() {
          throw new Error('HTTP close failed');
        },
      };
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: () => Promise.reject(new Error('not called')),
    closeDatabase: async () => {
      closeCalls += 1;
    },
    logger: silentLogger,
  });

  lifecycle.start({ port: 0, initializeDb: false });

  const result = await lifecycle.shutdown();

  assert.equal(result.ok, true);
  assert.equal(closeCalls, 1);
});

test('registry lookup returns 503 before initialization and 200 after it', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {},
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  const server = await startListening(lifecycle, { initializeDb: false });

  try {
    const port = server.address().port;

    const before = await request(port, '/api/v1/tenant', 'acme.tenantos.local');
    assert.equal(before.status, 503);
    assert.equal(before.body.error.code, 'TENANT_CONTAINER_UNAVAILABLE');

    const liveBefore = await request(port, '/api/v1/health', 'tenantos.local');
    assert.equal(liveBefore.status, 200);

    const init = await lifecycle.initializeDatabase();
    assert.equal(init.ready, true);

    const after = await request(port, '/api/v1/tenant', 'acme.tenantos.local');
    assert.equal(after.status, 200);
    assert.deepEqual(after.body.data, {
      slug: 'acme',
      name: 'Test Tenant',
      status: 'active',
    });

    const liveAfter = await request(port, '/api/v1/health', 'tenantos.local');
    assert.equal(liveAfter.status, 200);
  } finally {
    await lifecycle.shutdown();
  }
});

test('startup failure is logged safely without credentials or a full URI', async () => {
  const logged = [];
  const secret = 'startup-secret-password';
  const failingConnect = () =>
    Promise.reject(
      new Error(`connect ECONNREFUSED mongodb://admin:${secret}@127.0.0.1:27017/private_db`)
    );

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: failingConnect,
    getDatabaseConnection: () => {
      throw new Error('not connected');
    },
    closeDatabase: async () => {},
    logger: {
      log() {},
      warn() {},
      error(message) {
        logged.push(String(message));
      },
    },
  });

  lifecycle.start({ port: 0, initializeDb: false });

  try {
    const result = await lifecycle.initializeDatabase();

    assert.equal(result.ready, false);
    assert.equal(result.reason, 'connection-failed');
    assert.equal(appRuntime.getReadiness().ready, false);
    assert.equal(logged.length > 0, true);

    const output = logged.join('\n');
    assert.equal(output.includes(secret), false);
    assert.equal(output.includes('mongodb://admin'), false);
    assert.equal(output.includes('private_db'), false);
  } finally {
    await lifecycle.shutdown();
  }
});

test('a connection failure produces no unhandled promise rejection', async () => {
  const rejections = [];
  const onRejection = (reason) => rejections.push(reason);
  process.on('unhandledRejection', onRejection);

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: () => Promise.reject(new Error('connect ECONNREFUSED')),
    closeDatabase: async () => {},
    logger: silentLogger,
  });

  try {
    lifecycle.start({ port: 0, initializeDb: false });
    await lifecycle.initializeDatabase();
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(rejections, []);
    assert.equal(appRuntime.getReadiness().ready, false);
  } finally {
    process.off('unhandledRejection', onRejection);
    await lifecycle.shutdown();
  }
});

test('shutdown during connection prevents container installation and closes the late connection once', async () => {
  const rejections = [];
  const onRejection = (reason) => rejections.push(reason);
  process.on('unhandledRejection', onRejection);

  let resolveConnect;
  let markConnectStarted;
  const connectStarted = new Promise((resolve) => {
    markConnectStarted = resolve;
  });
  const pendingConnection = new Promise((resolve) => {
    resolveConnect = resolve;
  });
  let connectionEstablished = false;
  let connectionClosedCount = 0;
  let handleCalls = 0;
  let containerCalls = 0;
  let closeCalls = 0;

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: () => {
      markConnectStarted();
      return pendingConnection.then((connection) => {
        connectionEstablished = true;
        return connection;
      });
    },
    getDatabaseConnection: () => {
      handleCalls += 1;
      return createFakeConnection();
    },
    closeDatabase: async () => {
      closeCalls += 1;
      if (connectionEstablished) {
        connectionClosedCount += 1;
      }
    },
    buildContainer: () => {
      containerCalls += 1;
      return createFakeContainer();
    },
    logger: silentLogger,
  });

  try {
    const initialization = lifecycle.initializeDatabase();
    await connectStarted;

    assert.equal(connectionEstablished, false);
    assert.equal(appRuntime.getDatabaseState(), 'connecting');

    const shutdown = lifecycle.shutdown();
    await shutdown;

    // The first close finishes before the connection exists.
    assert.equal(closeCalls, 1);
    assert.equal(connectionEstablished, false);
    assert.equal(appRuntime.getReadiness().ready, false);

    resolveConnect(createFakeConnection());
    assert.equal(appRuntime.getReadiness().ready, false);

    const initResult = await initialization;
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(connectionEstablished, true);
    assert.equal(initResult.ready, false);
    assert.equal(initResult.reason, 'shutting-down');
    assert.equal(appRuntime.getReadiness().ready, false);
    assert.equal(appRuntime.isShuttingDown(), true);
    assert.equal(appRuntime.hasTenantContainer(), false);
    assert.equal(containerCalls, 0);
    assert.equal(handleCalls, 0);
    assert.equal(connectionClosedCount, 1);
    assert.equal(closeCalls, 2);
    assert.deepEqual(rejections, []);
  } finally {
    process.off('unhandledRejection', onRejection);
    await lifecycle.shutdown();
  }
});

test('shutdown while connection-handle retrieval is pending closes the connection once', async () => {
  let resolveHandle;
  let markHandleStarted;
  const handleStarted = new Promise((resolve) => {
    markHandleStarted = resolve;
  });
  const pendingHandle = new Promise((resolve) => {
    resolveHandle = resolve;
  });
  let connectionEstablished = false;
  let connectionClosedCount = 0;
  let closeCalls = 0;
  let containerCalls = 0;

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => {
      connectionEstablished = true;
      return createFakeConnection();
    },
    getDatabaseConnection: () => {
      markHandleStarted();
      return pendingHandle;
    },
    closeDatabase: async () => {
      closeCalls += 1;
      if (connectionEstablished) {
        connectionClosedCount += 1;
      }
    },
    buildContainer: () => {
      containerCalls += 1;
      return createFakeContainer();
    },
    logger: silentLogger,
  });

  const initialization = lifecycle.initializeDatabase();
  await handleStarted;

  assert.equal(connectionEstablished, true);
  assert.equal(appRuntime.getReadiness().ready, false);

  const shutdown = lifecycle.shutdown();
  await shutdown;

  assert.equal(closeCalls, 1);
  assert.equal(connectionClosedCount, 1);

  resolveHandle(createFakeConnection());
  const initResult = await initialization;

  assert.equal(initResult.ready, false);
  assert.equal(initResult.reason, 'shutting-down');
  assert.equal(closeCalls, 1);
  assert.equal(connectionClosedCount, 1);
  assert.equal(containerCalls, 0);
  assert.equal(appRuntime.hasTenantContainer(), false);
  assert.equal(appRuntime.getReadiness().ready, false);
});

test('shutdown while container construction is pending prevents container installation and closes once', async () => {
  let resolveContainer;
  let markContainerStarted;
  const containerStarted = new Promise((resolve) => {
    markContainerStarted = resolve;
  });
  const pendingContainer = new Promise((resolve) => {
    resolveContainer = resolve;
  });
  let connectionEstablished = false;
  let connectionClosedCount = 0;
  let closeCalls = 0;
  let containerCalls = 0;

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => {
      connectionEstablished = true;
      return createFakeConnection();
    },
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {
      closeCalls += 1;
      if (connectionEstablished) {
        connectionClosedCount += 1;
      }
    },
    buildContainer: () => {
      containerCalls += 1;
      markContainerStarted();
      return pendingContainer;
    },
    logger: silentLogger,
  });

  const initialization = lifecycle.initializeDatabase();
  await containerStarted;

  assert.equal(connectionEstablished, true);
  assert.equal(appRuntime.getReadiness().ready, false);

  const shutdown = lifecycle.shutdown();
  await shutdown;

  assert.equal(closeCalls, 1);
  assert.equal(connectionClosedCount, 1);

  resolveContainer(createFakeContainer());
  const initResult = await initialization;

  assert.equal(initResult.ready, false);
  assert.equal(initResult.reason, 'shutting-down');
  assert.equal(closeCalls, 1);
  assert.equal(connectionClosedCount, 1);
  assert.equal(containerCalls, 1);
  assert.equal(appRuntime.hasTenantContainer(), false);
  assert.equal(appRuntime.getReadiness().ready, false);
});

test('runtime refuses connected state and a tenant container after shutdown begins', () => {
  appRuntime.markShuttingDown();
  appRuntime.markDatabaseConnecting();
  appRuntime.markDatabaseConnected();

  assert.equal(appRuntime.getDatabaseState(), 'disconnected');
  assert.equal(appRuntime.isDatabaseConnected(), false);
  assert.throws(
    () => appRuntime.setTenantContainer(createFakeContainer()),
    (error) =>
      error.code === 'SERVICE_CONFIGURATION_ERROR' &&
      error.statusCode === 500 &&
      error.getPublicMessage() === 'Tenant service is not ready'
  );
  assert.equal(appRuntime.hasTenantContainer(), false);
  assert.equal(appRuntime.getReadiness().ready, false);
});

test('container construction failure after a successful connection closes it once', async () => {
  let closeCalls = 0;
  const logged = [];
  const secret = 'container-secret-password';

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {
      closeCalls += 1;
    },
    buildContainer: () => {
      throw new Error(`container build failed for mongodb://admin:${secret}@127.0.0.1/private_db`);
    },
    logger: {
      log() {},
      warn() {},
      error(message) {
        logged.push(String(message));
      },
    },
  });

  lifecycle.start({ port: 0, initializeDb: false });

  try {
    const result = await lifecycle.initializeDatabase();

    assert.equal(result.ready, false);
    assert.equal(result.reason, 'connection-failed');
    assert.equal(closeCalls, 1);
    assert.equal(appRuntime.hasTenantContainer(), false);
    assert.equal(appRuntime.getReadiness().ready, false);

    const output = logged.join('\n');
    assert.match(output, /container build failed/);
    assert.equal(output.includes(secret), false);
    assert.equal(output.includes('private_db'), false);
  } finally {
    await lifecycle.shutdown();
  }

  // Shutdown reuses the completed cleanup and does not close the connection again.
  assert.equal(closeCalls, 1);
});

test('connection-handle failure after a successful connection closes it once', async () => {
  let closeCalls = 0;

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => {
      throw new Error('connection handle unavailable');
    },
    closeDatabase: async () => {
      closeCalls += 1;
    },
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  const result = await lifecycle.initializeDatabase();

  assert.equal(result.ready, false);
  assert.equal(result.reason, 'connection-failed');
  assert.equal(closeCalls, 1);
  assert.equal(appRuntime.hasTenantContainer(), false);
  assert.equal(appRuntime.getReadiness().ready, false);
  await lifecycle.shutdown();
  assert.equal(closeCalls, 1);
});

test('cleanup failure does not mask the original failure or create an unhandled rejection', async () => {
  const rejections = [];
  const onRejection = (reason) => rejections.push(reason);
  process.on('unhandledRejection', onRejection);

  let closeCalls = 0;
  const logged = [];
  const originalSecret = 'original-failure-password';
  const cleanupSecret = 'cleanup-failure-password';

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {
      closeCalls += 1;
      throw new Error(`cleanup failed for mongodb://admin:${cleanupSecret}@127.0.0.1/private_db`);
    },
    buildContainer: () => {
      throw new Error(`container failed for mongodb://admin:${originalSecret}@127.0.0.1/private_db`);
    },
    logger: {
      log() {},
      warn() {},
      error(message) {
        logged.push(String(message));
      },
    },
  });

  lifecycle.start({ port: 0, initializeDb: false });

  try {
    const result = await lifecycle.initializeDatabase();
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(result.ready, false);
    assert.equal(result.reason, 'connection-failed');
    assert.equal(closeCalls, 1);
    assert.equal(appRuntime.hasTenantContainer(), false);
    assert.equal(appRuntime.getReadiness().ready, false);
    assert.deepEqual(rejections, []);

    const output = logged.join('\n');
    assert.match(output, /Master database initialization failed:.*container failed/);
    assert.match(output, /Master database cleanup failed:.*cleanup failed/);
    assert.equal(output.includes(originalSecret), false);
    assert.equal(output.includes(cleanupSecret), false);
  } finally {
    process.off('unhandledRejection', onRejection);
    await lifecycle.shutdown();
  }

  assert.equal(closeCalls, 1);
});

test('Rojin test double: close waits for pending connection and initialization does not close twice', async () => {
  const rejections = [];
  const onRejection = (reason) => rejections.push(reason);
  process.on('unhandledRejection', onRejection);

  let resolveRawConnection;
  let markConnectStarted;
  const connectStarted = new Promise((resolve) => {
    markConnectStarted = resolve;
  });
  const rawConnectionPromise = new Promise((resolve) => {
    resolveRawConnection = resolve;
  });

  const connection = createFakeConnection();
  connection.readyState = 1;
  let connectionCloseCalls = 0;
  connection.close = async () => {
    connectionCloseCalls += 1;
    assert.equal(appRuntime.getReadiness().ready, false);
  };

  let closeDatabaseCalls = 0;
  let handleCalls = 0;
  let containerCalls = 0;
  const rojinDouble = createRojinMasterConnectionTestDouble({
    openConnection: () => {
      markConnectStarted();
      return rawConnectionPromise;
    },
  });

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: (options) => rojinDouble.connectMasterDatabase(options),
    getDatabaseConnection: () => {
      handleCalls += 1;
      return rojinDouble.getMasterConnection();
    },
    closeDatabase: () => {
      closeDatabaseCalls += 1;
      return rojinDouble.closeMasterDatabase();
    },
    buildContainer: () => {
      containerCalls += 1;
      return createFakeContainer();
    },
    logger: silentLogger,
  });

  try {
    const initialization = lifecycle.initializeDatabase();
    await connectStarted;

    assert.equal(connectionCloseCalls, 0);
    assert.equal(appRuntime.getReadiness().ready, false);

    const shutdown = lifecycle.shutdown();

    // Rojin's closeMasterDatabase() is now waiting on connectionPromise.
    assert.equal(closeDatabaseCalls, 1);
    assert.equal(connectionCloseCalls, 0);

    resolveRawConnection(connection);
    const [initResult, shutdownResult] = await Promise.all([initialization, shutdown]);
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(initResult.ready, false);
    assert.equal(initResult.reason, 'shutting-down');
    assert.equal(shutdownResult.ok, true);
    assert.equal(closeDatabaseCalls, 1);
    assert.equal(connectionCloseCalls, 1);
    assert.equal(handleCalls, 0);
    assert.equal(containerCalls, 0);
    assert.equal(appRuntime.hasTenantContainer(), false);
    assert.equal(appRuntime.isDatabaseConnected(), false);
    assert.equal(appRuntime.getReadiness().ready, false);
    assert.deepEqual(rejections, []);
  } finally {
    process.off('unhandledRejection', onRejection);
    await lifecycle.shutdown();
  }
});
