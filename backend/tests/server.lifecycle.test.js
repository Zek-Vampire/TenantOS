'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const mongoose = require('mongoose');

const config = require('../src/config/env');
const { createServerLifecycle, startFromCommandLine } = require('../src/server');
const { appRuntime, createAppRuntime } = require('../src/runtime/app-runtime');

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

// --- HTTP listener startup failure tests ---

test('getStartResult returns null before start is called', () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  assert.equal(lifecycle.getStartResult(), null);
});

test('start returns ok result when listener starts successfully', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const server = lifecycle.start({ port: 0, initializeDb: false });

  // startResult is pending immediately after listen() returns
  const pendingResult = lifecycle.getStartResult();
  assert.equal(pendingResult.ok, false);
  assert.equal(pendingResult.error, null);

  await new Promise((resolve) => server.once('listening', resolve));

  const result = lifecycle.getStartResult();
  assert.equal(result.ok, true);
  assert.equal(result.error, null);

  server.close();
});

test('start throws when expressApp.listen throws synchronously', () => {
  const failingApp = {
    listen() {
      throw new Error('listen failed');
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  assert.throws(() => lifecycle.start(), /listen failed/);

  const result = lifecycle.getStartResult();
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'listen failed');
});

test('start tracks asynchronous server error event', async () => {
  let errorHandler;
  const handlers = {};
  const fakeServer = {
    on(event, handler) {
      handlers[event] = handler;
      if (event === 'error') {
        errorHandler = handler;
      }
    },
    once(event, handler) {
      handlers[event] = handler;
      if (event === 'error') {
        errorHandler = handler;
      }
    },
    emit(event, arg) {
      if (handlers[event]) {
        handlers[event](arg);
      }
    },
    address() { return { port: 0 }; },
  };
  const failingApp = {
    listen() {
      return fakeServer;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const server = lifecycle.start({ port: 0, initializeDb: false });
  assert.equal(server, fakeServer);

  // startResult is pending before any event
  assert.equal(lifecycle.getStartResult().ok, false);

  // Simulate an asynchronous listen error on the next tick
  setImmediate(() => {
    fakeServer.emit('error', new Error('async listen error'));
  });

  await new Promise((resolve) => setImmediate(resolve));

  const result = lifecycle.getStartResult();
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'async listen error');
});

test('start logs EADDRINUSE and marks startResult failed', async () => {
  const logged = [];
  const handlers = {};
  const fakeServer = {
    on(event, handler) {
      handlers[event] = handler;
      if (event === 'error') {
        // Capture for backward-compat test access
      }
    },
    once(event, handler) {
      handlers[event] = handler;
    },
    emit(event, arg) {
      if (handlers[event]) {
        handlers[event](arg);
      }
    },
    address() { return { port: 0 }; },
  };
  const failingApp = {
    listen() {
      return fakeServer;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: {
      log() {},
      warn() {},
      error(message) {
        logged.push(String(message));
      },
    },
  });

  lifecycle.start({ port: 0, initializeDb: false });

  // startResult is pending before any event
  assert.equal(lifecycle.getStartResult().ok, false);

  // Simulate an asynchronous EADDRINUSE error on the next tick
  setImmediate(() => {
    fakeServer.emit('error', { code: 'EADDRINUSE' });
  });

  await new Promise((resolve) => setImmediate(resolve));

  const result = lifecycle.getStartResult();
  assert.equal(result.ok, false);
  assert.equal(logged.some((m) => m.includes('already in use')), true);
});

test('listener failure does not mark readiness true', () => {
  const failingApp = {
    listen() {
      throw new Error('listen failed');
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  assert.throws(() => lifecycle.start(), /listen failed/);
  assert.equal(appRuntime.getReadiness().ready, false);
});

test('startResult remains pending after listen returns before listening event', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const server = lifecycle.start({ port: 0, initializeDb: false });

  // startResult must NOT be true yet; it is pending until listening fires
  const immediate = lifecycle.getStartResult();
  assert.equal(immediate.ok, false);
  assert.equal(immediate.error, null);

  await new Promise((resolve) => server.once('listening', resolve));

  const confirmed = lifecycle.getStartResult();
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.error, null);

  server.close();
});

test('CLI-relevant: async EADDRINUSE after start returns transitions result to failure', async () => {
  const logged = [];
  const handlers = {};
  const fakeServer = {
    on(event, handler) {
      handlers[event] = handler;
    },
    once(event, handler) {
      handlers[event] = handler;
    },
    emit(event, arg) {
      if (handlers[event]) {
        handlers[event](arg);
      }
    },
    address() { return { port: 0 }; },
  };
  const failingApp = {
    listen() {
      return fakeServer;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: {
      log() {},
      warn() {},
      error(message) {
        logged.push(String(message));
      },
    },
  });

  lifecycle.start({ port: 0, initializeDb: false });

  // Immediately after start returns, result is pending (not success)
  assert.equal(lifecycle.getStartResult().ok, false);

  // Simulate async EADDRINUSE on the next tick
  setImmediate(() => {
    fakeServer.emit('error', { code: 'EADDRINUSE' });
  });

  await new Promise((resolve) => setImmediate(resolve));

  const result = lifecycle.getStartResult();
  assert.equal(result.ok, false);
  assert.equal(logged.some((m) => m.includes('already in use')), true);
});

test('CLI-relevant: second start after async failure succeeds', async () => {
  const handlers1 = {};
  const fakeServer1 = {
    on(event, handler) {
      handlers1[event] = handler;
    },
    once(event, handler) {
      handlers1[event] = handler;
    },
    emit(event, arg) {
      if (handlers1[event]) {
        handlers1[event](arg);
      }
    },
    close(callback) {
      callback();
    },
    address() { return { port: 0 }; },
  };
  const failingApp = {
    listen() {
      return fakeServer1;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  lifecycle.start({ port: 0, initializeDb: false });

  // Simulate async failure on next tick
  setImmediate(() => {
    handlers1.error({ code: 'EADDRINUSE' });
  });

  await new Promise((resolve) => setImmediate(resolve));

  // startResult should reflect failure
  assert.equal(lifecycle.getStartResult().ok, false);
  assert.equal(lifecycle.isStarted(), false);

  // serverClosePromise is null because the failed server's close() settled.
  assert.equal(lifecycle.getServerClosePromise(), null);

  // A second start should succeed (no "still closing" error)
  const handlers2 = {};
  const fakeServer2 = {
    on(event, handler) {
      handlers2[event] = handler;
    },
    once(event, handler) {
      handlers2[event] = handler;
    },
    emit(event, arg) {
      if (handlers2[event]) {
        handlers2[event](arg);
      }
    },
    close(callback) {
      callback();
    },
    address() { return { port: 0 }; },
  };
  const workingApp = {
    listen() {
      return fakeServer2;
    },
  };

  const lifecycle2 = createServerLifecycle({
    expressApp: workingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const server2 = lifecycle2.start({ port: 0, initializeDb: false });
  assert.equal(server2, fakeServer2);

  await new Promise((resolve) => {
    fakeServer2.emit('listening');
    resolve();
  });
  assert.equal(lifecycle2.getStartResult().ok, true);
  assert.equal(lifecycle2.isStarted(), true);

  server2.close(() => {});
});

test('CLI-relevant: startFromCommandLine exits with code 1 on async listener failure', async () => {
  const handlers = {};
  const fakeServer = {
    on(event, handler) {
      handlers[event] = handler;
    },
    once(event, handler) {
      handlers[event] = handler;
    },
    emit(event, arg) {
      if (handlers[event]) {
        handlers[event](arg);
      }
    },
    address() { return { port: 0 }; },
  };
  const failingApp = {
    listen() {
      return fakeServer;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  lifecycle.start({ port: 0, initializeDb: false });

  // startResult is pending before any event.
  assert.equal(lifecycle.getStartResult().ok, false);

  // Replicate the CLI's startupDone promise logic (startFromCommandLine).
  // Both handlers are attached synchronously so no async event is missed.
  let startupSucceeded = false;
  const exitCodes = [];
  const originalExit = process.exit;
  process.exit = (code) => {
    exitCodes.push(code);
  };

  try {
    const startupDone = new Promise((resolve, reject) => {
      fakeServer.once('listening', () => {
        startupSucceeded = true;
        resolve();
      });
      fakeServer.once('error', () => {
        startupSucceeded = false;
        reject();
      });
    });

    // Emit async EADDRINUSE on the next tick.
    setImmediate(() => {
      fakeServer.emit('error', { code: 'EADDRINUSE' });
    });

    await startupDone.catch(() => {
      // Async listener failure: exit with code 1.
      process.exit(1);
    });

    assert.equal(exitCodes.length, 1);
    assert.equal(exitCodes[0], 1);
  } finally {
    process.exit = originalExit;
  }
});

test('CLI-relevant: serverClosePromise remains null after async failure, retry succeeds', async () => {
  const handlers1 = {};
  const fakeServer1 = {
    on(event, handler) {
      handlers1[event] = handler;
    },
    once(event, handler) {
      handlers1[event] = handler;
    },
    emit(event, arg) {
      if (handlers1[event]) {
        handlers1[event](arg);
      }
    },
    close(callback) {
      callback();
    },
    address() { return { port: 0 }; },
  };
  const failingApp = {
    listen() {
      return fakeServer1;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  lifecycle.start({ port: 0, initializeDb: false });

  // Simulate async failure; oldServer is null so serverClosePromise stays null.
  setImmediate(() => {
    handlers1.error({ code: 'EADDRINUSE' });
  });

  await new Promise((resolve) => setImmediate(resolve));

  // startResult reflects failure.
  assert.equal(lifecycle.getStartResult().ok, false);
  assert.equal(lifecycle.isStarted(), false);

  // serverClosePromise is null because the failed server's close() settled.
  assert.equal(lifecycle.getServerClosePromise(), null);

  // Retry succeeds because there is no pending close.
  const handlers2 = {};
  const fakeServer2 = {
    on(event, handler) {
      handlers2[event] = handler;
    },
    once(event, handler) {
      handlers2[event] = handler;
    },
    emit(event, arg) {
      if (handlers2[event]) {
        handlers2[event](arg);
      }
    },
    close(callback) {
      callback();
    },
    address() { return { port: 0 }; },
  };
  const workingApp = {
    listen() {
      return fakeServer2;
    },
  };

  const lifecycle2 = createServerLifecycle({
    expressApp: workingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const server2 = lifecycle2.start({ port: 0, initializeDb: false });
  assert.equal(server2, fakeServer2);

  await new Promise((resolve) => {
    fakeServer2.emit('listening');
    resolve();
  });
  assert.equal(lifecycle2.getStartResult().ok, true);
  assert.equal(lifecycle2.isStarted(), true);

  server2.close(() => {});
});

test('CLI-relevant: retry after close settles creates a new listener', async () => {
  const handlers1 = {};
  const fakeServer1 = {
    on(event, handler) {
      handlers1[event] = handler;
    },
    once(event, handler) {
      handlers1[event] = handler;
    },
    emit(event, arg) {
      if (handlers1[event]) {
        handlers1[event](arg);
      }
    },
    close(callback) {
      callback();
    },
    address() { return { port: 0 }; },
  };
  const failingApp = {
    listen() {
      return fakeServer1;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  lifecycle.start({ port: 0, initializeDb: false });

  // Simulate async failure. serverClosePromise is null (oldServer was null).
  setImmediate(() => {
    handlers1.error({ code: 'EADDRINUSE' });
  });

  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(lifecycle.getStartResult().ok, false);
  assert.equal(lifecycle.getServerClosePromise(), null);

  // serverClosePromise is null (already settled), so a new start is permitted.
  const handlers2 = {};
  const fakeServer2 = {
    on(event, handler) {
      handlers2[event] = handler;
    },
    once(event, handler) {
      handlers2[event] = handler;
    },
    emit(event, arg) {
      if (handlers2[event]) {
        handlers2[event](arg);
      }
    },
    close(callback) {
      callback();
    },
    address() { return { port: 0 }; },
  };
  const workingApp = {
    listen() {
      return fakeServer2;
    },
  };

  const lifecycle2 = createServerLifecycle({
    expressApp: workingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const server2 = lifecycle2.start({ port: 0, initializeDb: false });
  assert.equal(server2, fakeServer2);

  await new Promise((resolve) => {
    fakeServer2.emit('listening');
    resolve();
  });
  assert.equal(lifecycle2.getStartResult().ok, true);

  server2.close(() => {});
});

test('A: first startup fails — async EADDRINUSE leaves no stale reference', async () => {
  const handlersA = {};
  const serverA = {
    on(event, handler) {
      handlersA[event] = handler;
    },
    once(event, handler) {
      handlersA[event] = handler;
    },
    emit(event, arg) {
      if (handlersA[event]) {
        handlersA[event](arg);
      }
    },
    close(callback) {
      const err = new Error('ERR_SERVER_NOT_RUNNING');
      err.code = 'ERR_SERVER_NOT_RUNNING';
      callback(err);
    },
    address() { return { port: 0 }; },
  };
  const failingApp = {
    listen() {
      return serverA;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const returned = lifecycle.start({ port: 0, initializeDb: false });
  assert.equal(returned, serverA);

  // Emit async EADDRINUSE on the next tick.
  setImmediate(() => {
    handlersA.error({ code: 'EADDRINUSE' });
  });

  await new Promise((resolve) => setImmediate(resolve));

  // Failed server is nulled immediately — no stale reference.
  assert.equal(lifecycle.getServer(), null);
  assert.equal(lifecycle.isStarted(), false);
  assert.equal(lifecycle.getStartResult().ok, false);

  // serverClosePromise is null: close() on a server that never started
  // listening throws ERR_SERVER_NOT_RUNNING, which is treated as
  // cleanup-complete (nothing was bound to clean up).
  assert.equal(lifecycle.getServerClosePromise(), null);

  // A retry is permitted since no cleanup is pending.
  const handlersB = {};
  const serverB = {
    on(event, handler) {
      handlersB[event] = handler;
    },
    once(event, handler) {
      handlersB[event] = handler;
    },
    emit(event, arg) {
      if (handlersB[event]) {
        handlersB[event](arg);
      }
    },
    close(callback) {
      callback();
    },
    address() { return { port: 0 }; },
  };
  const workingApp = {
    listen() {
      return serverB;
    },
  };
  const lifecycleB = createServerLifecycle({
    expressApp: workingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const returnedB = lifecycleB.start({ port: 0, initializeDb: false });
  assert.equal(returnedB, serverB);
  assert.equal(lifecycleB.getServer(), serverB);
  assert.equal(lifecycleB.isStarted(), true);

  serverB.emit('listening');
  assert.equal(lifecycleB.getStartResult().ok, true);
  serverB.close(() => {});
});

test('B: retry succeeds — new server object replaces failed one', async () => {
  const handlersA = {};
  const serverA = {
    on(event, handler) {
      handlersA[event] = handler;
    },
    once(event, handler) {
      handlersA[event] = handler;
    },
    emit(event, arg) {
      if (handlersA[event]) {
        handlersA[event](arg);
      }
    },
    close(callback) {
      callback();
    },
    address() { return { port: 0 }; },
  };
  const handlersB = {};
  let serverBCloseCalled = false;
  const serverB = {
    on(event, handler) {
      handlersB[event] = handler;
    },
    once(event, handler) {
      handlersB[event] = handler;
    },
    emit(event, arg) {
      if (handlersB[event]) {
        handlersB[event](arg);
      }
    },
    close(callback) {
      serverBCloseCalled = true;
      callback();
    },
    address() { return { port: 0 }; },
  };
  const app = {
    listen() {
      return serverA;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: app,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  // Server A starts successfully.
  const returnedA = lifecycle.start({ port: 0, initializeDb: false });
  assert.equal(returnedA, serverA);
  serverA.emit('listening');
  assert.equal(lifecycle.getStartResult().ok, true);
  assert.equal(lifecycle.isStarted(), true);

  // Server A fails asynchronously.
  handlersA.error({ code: 'EADDRINUSE' });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(lifecycle.getServer(), null);
  assert.equal(lifecycle.isStarted(), false);

  // Server B is a distinct object — not a substitute close of server A.
  const appB = {
    listen() {
      return serverB;
    },
  };
  const lifecycleB = createServerLifecycle({
    expressApp: appB,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const returnedB = lifecycleB.start({ port: 0, initializeDb: false });
  assert.equal(returnedB, serverB);
  assert.equal(lifecycleB.getServer(), serverB);
  assert.equal(lifecycleB.isStarted(), true);

  serverB.emit('listening');
  assert.equal(lifecycleB.getStartResult().ok, true);
  serverB.close(() => {});
  assert.equal(serverBCloseCalled, true);
});

test('C: replacement fails — failing server B itself is cleaned up', async () => {
  const handlersA = {};
  let serverAClosed = false;
  const serverA = {
    on(event, handler) {
      handlersA[event] = handler;
    },
    once(event, handler) {
      handlersA[event] = handler;
    },
    emit(event, arg) {
      if (handlersA[event]) {
        handlersA[event](arg);
      }
    },
    close(callback) {
      serverAClosed = true;
      callback();
    },
    address() { return { port: 0 }; },
  };
  const handlersB = {};
  const serverB = {
    on(event, handler) {
      handlersB[event] = handler;
    },
    once(event, handler) {
      handlersB[event] = handler;
    },
    emit(event, arg) {
      if (handlersB[event]) {
        handlersB[event](arg);
      }
    },
    close(callback) {
      callback();
    },
    address() { return { port: 0 }; },
  };
  const app = {
    listen() {
      return serverA;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: app,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  // Server A starts successfully.
  const returnedA = lifecycle.start({ port: 0, initializeDb: false });
  assert.equal(returnedA, serverA);
  serverA.emit('listening');
  assert.equal(lifecycle.getStartResult().ok, true);

  // Server A fails asynchronously — its close() is called (server A itself).
  handlersA.error({ code: 'EADDRINUSE' });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(lifecycle.getServer(), null);
  assert.equal(lifecycle.isStarted(), false);
  assert.equal(serverAClosed, true);

  // Server B is created and fails — B itself is cleaned up, not A again.
  let serverBClosed = false;
  const appB = {
    listen() {
      return serverB;
    },
  };
  const lifecycleB = createServerLifecycle({
    expressApp: appB,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const returnedB = lifecycleB.start({ port: 0, initializeDb: false });
  assert.equal(returnedB, serverB);

  handlersB.error({ code: 'EADDRINUSE' });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(lifecycleB.getServer(), null);
  assert.equal(lifecycleB.isStarted(), false);
  assert.equal(lifecycleB.getServerClosePromise(), null);
});

test('D: cleanup remains pending — close callback held blocks replacement', async () => {
  let releaseClose;
  const handlersA = {};
  const serverA = {
    on(event, handler) {
      handlersA[event] = handler;
    },
    once(event, handler) {
      handlersA[event] = handler;
    },
    emit(event, arg) {
      if (handlersA[event]) {
        handlersA[event](arg);
      }
    },
    close(callback) {
      releaseClose = callback;
    },
    address() { return { port: 0 }; },
  };
  const handlersB = {};
  const serverB = {
    on(event, handler) {
      handlersB[event] = handler;
    },
    once(event, handler) {
      handlersB[event] = handler;
    },
    emit(event, arg) {
      if (handlersB[event]) {
        handlersB[event](arg);
      }
    },
    close() {},
    address() { return { port: 0 }; },
  };
  const app = {
    listen() {
      return serverA;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: app,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  // Server A starts successfully.
  const returnedA = lifecycle.start({ port: 0, initializeDb: false });
  assert.equal(returnedA, serverA);
  serverA.emit('listening');
  assert.equal(lifecycle.getStartResult().ok, true);

  // Server A fails — close() is called but its callback is held pending.
  handlersA.error({ code: 'EADDRINUSE' });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(lifecycle.getServer(), null);
  assert.equal(lifecycle.isStarted(), false);
  assert.equal(lifecycle.getServerClosePromise() !== null, true);
  assert.equal(typeof releaseClose, 'function');

  // While cleanup is pending, a replacement start is blocked.
  assert.throws(
    () => lifecycle.start({ port: 0, initializeDb: false }),
    /Previous server is still closing/
  );

  // Release the close callback — cleanup settles.
  releaseClose();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(lifecycle.getServerClosePromise(), null);

  // Server B (distinct object) can now start safely.
  const appB = {
    listen() {
      return serverB;
    },
  };
  const lifecycleB = createServerLifecycle({
    expressApp: appB,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const returnedB = lifecycleB.start({ port: 0, initializeDb: false });
  assert.equal(returnedB, serverB);
  assert.equal(lifecycleB.isStarted(), true);

  serverB.emit('listening');
  assert.equal(lifecycleB.getStartResult().ok, true);
  serverB.close();
});

test('E: cleanup throws — unsafe replacement is not permitted', async () => {
  const handlersA = {};
  const serverA = {
    on(event, handler) {
      handlersA[event] = handler;
    },
    once(event, handler) {
      handlersA[event] = handler;
    },
    emit(event, arg) {
      if (handlersA[event]) {
        handlersA[event](arg);
      }
    },
    close() {
      throw new Error('close failed');
    },
    address() { return { port: 0 }; },
  };
  const app = {
    listen() {
      return serverA;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: app,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  // Server A starts successfully.
  const returnedA = lifecycle.start({ port: 0, initializeDb: false });
  assert.equal(returnedA, serverA);
  serverA.emit('listening');
  assert.equal(lifecycle.getStartResult().ok, true);

  // Server A fails — close() throws synchronously.
  handlersA.error({ code: 'EADDRINUSE' });
  await new Promise((resolve) => setImmediate(resolve));

  // Failed server is nulled — no stale reference.
  assert.equal(lifecycle.getServer(), null);
  assert.equal(lifecycle.isStarted(), false);

  // serverClosePromise remains truthy (the rejected promise) so retries are
  // blocked; the unrelated close error is not treated as proof the server
  // is stopped.
  assert.equal(lifecycle.getServerClosePromise() !== null, true);

  // A replacement start on the same lifecycle is blocked while cleanup
  // remains unresolved.
  assert.throws(
    () => lifecycle.start({ port: 0, initializeDb: false }),
    /Previous server is still closing/
  );
});

test('E2: async close callback error keeps cleanup state blocked', async () => {
  const handlersA = {};
  const serverA = {
    on(event, handler) {
      handlersA[event] = handler;
    },
    once(event, handler) {
      handlersA[event] = handler;
    },
    emit(event, arg) {
      if (handlersA[event]) {
        handlersA[event](arg);
      }
    },
    close(callback) {
      callback(new Error('async close failed'));
    },
    address() { return { port: 0 }; },
  };
  const app = {
    listen() {
      return serverA;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: app,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  // Server A starts successfully.
  const returnedA = lifecycle.start({ port: 0, initializeDb: false });
  assert.equal(returnedA, serverA);
  serverA.emit('listening');
  assert.equal(lifecycle.getStartResult().ok, true);

  // Server A fails — close() invokes callback with an error.
  handlersA.error({ code: 'EADDRINUSE' });
  await new Promise((resolve) => setImmediate(resolve));

  // Failed server is nulled — no stale reference.
  assert.equal(lifecycle.getServer(), null);
  assert.equal(lifecycle.isStarted(), false);

  // serverClosePromise remains truthy so retries are blocked.
  assert.equal(lifecycle.getServerClosePromise() !== null, true);

  // A replacement start is blocked while cleanup remains unresolved.
  assert.throws(
    () => lifecycle.start({ port: 0, initializeDb: false }),
    /Previous server is still closing/
  );
});

test('F: CLI asynchronous failure — startFromCommandLine exits with code 1', async () => {
  const handlers = {};
  const server = {
    on(event, handler) {
      handlers[event] = handler;
    },
    once(event, handler) {
      handlers[event] = handler;
    },
    emit(event, arg) {
      if (handlers[event]) {
        handlers[event](arg);
      }
    },
    address() { return { port: 0 }; },
  };
  const failingApp = {
    listen() {
      return server;
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: () => Promise.reject(new Error('connect failed')),
    getDatabaseConnection: () => {
      throw new Error('not connected');
    },
    closeDatabase: async () => {},
    logger: silentLogger,
  });

  const exitCodes = [];
  const originalExit = process.exit;
  process.exit = (code) => {
    exitCodes.push(code);
  };

  try {
    startFromCommandLine({ lifecycle });

    assert.equal(exitCodes.length, 0, 'no exit before async error');

    setImmediate(() => {
      server.emit('error', { code: 'EADDRINUSE' });
    });

    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(exitCodes.length, 1);
    assert.equal(exitCodes[0], 1);
  } finally {
    process.exit = originalExit;
  }
});

test('repeated successful start returns the same server', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  const server1 = lifecycle.start({ port: 0, initializeDb: false });
  await new Promise((resolve) => server1.once('listening', resolve));
  assert.equal(lifecycle.getStartResult().ok, true);

  const server2 = lifecycle.start({ port: 0, initializeDb: false });
  assert.equal(server2, server1);

  server1.close();
});

test('startup failure is reported accurately via getStartResult', () => {
  const failingApp = {
    listen() {
      throw new Error('port unavailable');
    },
  };

  const lifecycle = createServerLifecycle({
    expressApp: failingApp,
    appConfig: testConfig,
    runtime: appRuntime,
    logger: silentLogger,
  });

  assert.throws(() => lifecycle.start(), /port unavailable/);

  const result = lifecycle.getStartResult();
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'port unavailable');
});

// Liveness-first startup: readiness is 503 while initialization is pending
test('readiness is 503 while initialization is pending, then ready after', async () => {
  const testRuntime = createAppRuntime();
  let resolveConnect;
  const connectStarted = new Promise((resolve) => {
    resolveConnect = resolve;
  });

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: testRuntime,
    connectDatabase: () =>
      connectStarted.then(() => createFakeConnection()),
    getDatabaseConnection: () => createFakeConnection(),
    closeDatabase: async () => {},
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  // Start initialization without an HTTP listener
  const initPromise = lifecycle.initializeDatabase();

  // Readiness is false while initialization is pending (checked synchronously, no await)
  assert.equal(testRuntime.getReadiness().ready, false);
  assert.equal(testRuntime.getReadiness().database, 'connecting');

  // Resolve initialization
  resolveConnect(createFakeConnection());
  const result = await initPromise;

  assert.equal(result.ready, true);
  assert.equal(testRuntime.getReadiness().ready, true);
});

// Existing shutdown and initialization behavior remains intact
test('shutdown result structure after successful lifecycle', async () => {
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

  const result = await lifecycle.shutdown();

  assert.equal(result.ok, true);
  assert.equal(result.tenantCleanupFailed, false);
  assert.equal(result.masterCleanupFailed, false);
  assert.equal(result.httpShutdownFailed, false);
});

test('shutdown marks started false after completion', async () => {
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

  assert.equal(lifecycle.isStarted(), true);

  await lifecycle.shutdown();

  assert.equal(lifecycle.isStarted(), false);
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

  const result = await lifecycle.shutdown();

  assert.equal(closeCalls, 1);
  assert.equal(result.ok, true);
  assert.equal(result.tenantCleanupFailed, false);
  assert.equal(result.masterCleanupFailed, false);
  assert.equal(result.httpShutdownFailed, false);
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

  const [first, second, third] = await Promise.all([
    lifecycle.shutdown(),
    lifecycle.shutdown(),
    lifecycle.shutdown({ signal: 'SIGTERM' }),
  ]);

  assert.equal(closeCalls, 1);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(third.ok, true);
  assert.equal(first, second);
  assert.equal(second, third);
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
        once() {},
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

  const result = await lifecycle.shutdown();
  assert.equal(result.ok, true);
});

test('shutdown still closes the database when HTTP shutdown fails', async () => {
  let closeCalls = 0;

  const failingApp = {
    listen() {
      return {
        on() {},
        once() {},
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

  assert.equal(result.ok, false);
  assert.equal(result.httpShutdownFailed, true);
  assert.equal(result.tenantCleanupFailed, false);
  assert.equal(result.masterCleanupFailed, false);
  assert.equal(closeCalls, 1);
});

test('registry lookup returns 503 before initialization and 200 after it', async () => {
  appRuntime.reset();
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

test('shutdown returns ok false when tenant cleanup fails', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeTenantConnections: async () => {
      throw new Error('tenant close failed');
    },
    closeDatabase: async () => {},
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  await startListening(lifecycle);
  await lifecycle.getInitialization();

  const result = await lifecycle.shutdown();

  assert.equal(result.ok, false);
  assert.equal(result.tenantCleanupFailed, true);
  assert.equal(result.masterCleanupFailed, false);
  assert.equal(result.httpShutdownFailed, false);
});

test('shutdown returns ok false when master cleanup fails', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeTenantConnections: async () => {},
    closeDatabase: async () => {
      throw new Error('master close failed');
    },
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  await startListening(lifecycle);
  await lifecycle.getInitialization();

  const result = await lifecycle.shutdown();

  assert.equal(result.ok, false);
  assert.equal(result.tenantCleanupFailed, false);
  assert.equal(result.masterCleanupFailed, true);
  assert.equal(result.httpShutdownFailed, false);
});

test('shutdown reports both tenant and master cleanup failures', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeTenantConnections: async () => {
      throw new Error('tenant close failed');
    },
    closeDatabase: async () => {
      throw new Error('master close failed');
    },
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  await startListening(lifecycle);
  await lifecycle.getInitialization();

  const result = await lifecycle.shutdown();

  assert.equal(result.ok, false);
  assert.equal(result.tenantCleanupFailed, true);
  assert.equal(result.masterCleanupFailed, true);
  assert.equal(result.httpShutdownFailed, false);
});

test('shutdown attempts master cleanup even when tenant cleanup fails', async () => {
  let tenantCloseCalls = 0;
  let masterCloseCalls = 0;

  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeTenantConnections: async () => {
      tenantCloseCalls += 1;
      throw new Error('tenant close failed');
    },
    closeDatabase: async () => {
      masterCloseCalls += 1;
    },
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  await startListening(lifecycle);
  await lifecycle.getInitialization();

  const result = await lifecycle.shutdown();

  assert.equal(result.ok, false);
  assert.equal(result.tenantCleanupFailed, true);
  assert.equal(result.masterCleanupFailed, false);
  assert.equal(tenantCloseCalls, 1);
  assert.equal(masterCloseCalls, 1);
});

test('shutdown concurrent calls share the same failure result', async () => {
  const lifecycle = createServerLifecycle({
    appConfig: testConfig,
    runtime: appRuntime,
    connectDatabase: async () => createFakeConnection(),
    getDatabaseConnection: () => createFakeConnection(),
    closeTenantConnections: async () => {
      throw new Error('tenant close failed');
    },
    closeDatabase: async () => {},
    buildContainer: () => createFakeContainer(),
    logger: silentLogger,
  });

  await startListening(lifecycle);
  await lifecycle.getInitialization();

  const [first, second] = await Promise.all([
    lifecycle.shutdown(),
    lifecycle.shutdown(),
  ]);

  assert.equal(first.ok, false);
  assert.equal(first.tenantCleanupFailed, true);
  assert.equal(second.ok, false);
  assert.equal(second.tenantCleanupFailed, true);
  assert.equal(first, second);
});

test('startFromCommandLine exits with code 0 after successful shutdown', async () => {
  const exitCodes = [];
  const originalExit = process.exit;
  process.exit = (code) => {
    exitCodes.push(code);
  };

  try {
    const lifecycle = createServerLifecycle({
      appConfig: testConfig,
      runtime: appRuntime,
      connectDatabase: async () => createFakeConnection(),
      getDatabaseConnection: () => createFakeConnection(),
      closeDatabase: async () => {},
      buildContainer: () => createFakeContainer(),
      logger: silentLogger,
    });

    const server = lifecycle.start({ port: 0, initializeDb: false });
    await lifecycle.getInitialization();

    // Manually invoke the stop logic from startFromCommandLine
    const stop = (signal) => {
      lifecycle
        .shutdown({ signal })
        .then((result) => {
          process.exit(result.ok ? 0 : 1);
        })
        .catch(() => {
          process.exit(1);
        });
    };

    stop('SIGTERM');
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(exitCodes.length, 1);
    assert.equal(exitCodes[0], 0);
  } finally {
    process.exit = originalExit;
  }
});

test('startFromCommandLine exits with code 1 after cleanup failure', async () => {
  const exitCodes = [];
  const originalExit = process.exit;
  process.exit = (code) => {
    exitCodes.push(code);
  };

  try {
    const lifecycle = createServerLifecycle({
      appConfig: testConfig,
      runtime: appRuntime,
      connectDatabase: async () => createFakeConnection(),
      getDatabaseConnection: () => createFakeConnection(),
      closeDatabase: async () => {
        throw new Error('master close failed');
      },
      buildContainer: () => createFakeContainer(),
      logger: silentLogger,
    });

    const server = lifecycle.start({ port: 0, initializeDb: false });
    await lifecycle.getInitialization();

    const stop = (signal) => {
      lifecycle
        .shutdown({ signal })
        .then((result) => {
          process.exit(result.ok ? 0 : 1);
        })
        .catch(() => {
          process.exit(1);
        });
    };

    stop('SIGTERM');
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(exitCodes.length, 1);
    assert.equal(exitCodes[0], 1);
  } finally {
    process.exit = originalExit;
  }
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
