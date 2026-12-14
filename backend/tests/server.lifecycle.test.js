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
    logger: silentLogger,
  });

  await startListening(lifecycle);
  await lifecycle.getInitialization();

  await Promise.all([lifecycle.shutdown(), lifecycle.shutdown()]);
  await lifecycle.shutdown({ signal: 'SIGTERM' });

  assert.equal(closeCalls, 1);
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
