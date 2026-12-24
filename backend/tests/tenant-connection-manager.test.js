'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantConnectionManager,
} = require('../../database/src/database/tenant-connection-manager');

const URI = 'mongodb://127.0.0.1:27017';

function makeTenant(id, database = `tenant_${id}`) {
  return Object.freeze({
    id,
    status: 'active',
    _internal: { database },
  });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeConnection({ onClose } = {}) {
  const connection = {
    readyState: 1,
    closeCalls: 0,
    async close() {
      connection.closeCalls += 1;
      if (onClose) {
        await onClose(connection);
      }
      connection.readyState = 0;
    },
  };
  return connection;
}

function createManager({ maxCachedConnections, createConnection } = {}) {
  return createTenantConnectionManager({
    uri: URI,
    ...(maxCachedConnections === undefined ? {} : { maxCachedConnections }),
    createConnection,
  });
}

test('stopAcceptingNewConnections blocks new tenant connections immediately and is idempotent', async () => {
  const created = [];
  const manager = createManager({
    createConnection(uri, options) {
      const connection = createFakeConnection();
      connection.dbName = options.dbName;
      created.push(connection);
      return { asPromise: async () => connection };
    },
  });

  const first = await manager.getTenantConnection(makeTenant('acme'));
  assert.equal(created.length, 1);
  assert.equal(created[0].dbName, 'tenant_acme');

  manager.stopAcceptingNewConnections();
  manager.stopAcceptingNewConnections();

  await assert.rejects(
    () => manager.getTenantConnection(makeTenant('globex')),
    /shutting down/
  );
  assert.equal(created.length, 1);
  assert.equal(first.closeCalls, 0);

  await manager.closeAllTenantConnections();
  assert.equal(first.closeCalls, 1);
});

test('established tenant connections stay usable during shutdown drain and close once', async () => {
  const created = [];
  const manager = createManager({
    createConnection() {
      const connection = createFakeConnection();
      created.push(connection);
      return { asPromise: async () => connection };
    },
  });

  const tenantA = makeTenant('acme');
  const tenantB = makeTenant('globex');
  const firstA = await manager.getTenantConnection(tenantA);
  const firstB = await manager.getTenantConnection(tenantB);
  assert.equal(created.length, 2);

  manager.stopAcceptingNewConnections();

  assert.equal(await manager.getTenantConnection(tenantA), firstA);
  assert.equal(await manager.getTenantConnection(tenantB), firstB);
  assert.equal(created.length, 2);
  assert.equal(firstA.closeCalls, 0);
  assert.equal(firstB.closeCalls, 0);

  const closePromise = manager.closeAllTenantConnections();
  const repeatedClose = manager.closeAllTenantConnections();
  assert.equal(closePromise, repeatedClose);

  await closePromise;
  assert.equal(firstA.closeCalls, 1);
  assert.equal(firstB.closeCalls, 1);
  await assert.rejects(
    () => manager.getTenantConnection(tenantA),
    /shutting down/
  );
});

test('a pending connection racing with stop closes its new connection while closeAll waits', async () => {
  let resolveRawConnection;
  let markCreateStarted;
  const createStarted = new Promise((resolve) => {
    markCreateStarted = resolve;
  });
  const rawConnectionPromise = new Promise((resolve) => {
    resolveRawConnection = resolve;
  });

  const manager = createManager({
    createConnection() {
      markCreateStarted();
      return { asPromise: () => rawConnectionPromise };
    },
  });

  const tenant = makeTenant('acme');
  const pending = manager.getTenantConnection(tenant);
  await createStarted;

  manager.stopAcceptingNewConnections();
  const closeAll = manager.closeAllTenantConnections();
  let closeAllSettled = false;
  closeAll.then(() => {
    closeAllSettled = true;
  });

  const closeStarted = deferred();
  const closeGate = deferred();
  const raw = createFakeConnection({
    onClose() {
      closeStarted.resolve();
      return closeGate.promise;
    },
  });
  resolveRawConnection(raw);
  await closeStarted.promise;

  assert.equal(raw.closeCalls, 1);
  await Promise.resolve();
  assert.equal(closeAllSettled, false);

  closeGate.resolve();
  await assert.rejects(() => pending, /shutting down/);
  await closeAll;

  assert.equal(closeAllSettled, true);
  assert.equal(raw.closeCalls, 1);
  assert.equal(raw.readyState, 0);
  await assert.rejects(
    () => manager.getTenantConnection(tenant),
    /shutting down/
  );
});

test('a queued connection attempt stopped before creation opens nothing', async () => {
  let created = 0;
  const manager = createManager({
    createConnection() {
      created += 1;
      return { asPromise: async () => createFakeConnection() };
    },
  });

  const pending = manager.getTenantConnection(makeTenant('acme'));
  manager.stopAcceptingNewConnections();

  await assert.rejects(() => pending, /shutting down/);
  assert.equal(created, 0);

  await manager.closeAllTenantConnections();
});

test('a rejected connection attempt removes its pending entry', async () => {
  let attempts = 0;
  const good = createFakeConnection();
  const manager = createManager({
    createConnection() {
      attempts += 1;
      if (attempts === 1) {
        return {
          asPromise: () => Promise.reject(new Error('create failed')),
        };
      }
      return { asPromise: async () => good };
    },
  });

  const tenant = makeTenant('acme');
  await assert.rejects(
    () => manager.getTenantConnection(tenant),
    /create failed/
  );

  const connection = await manager.getTenantConnection(tenant);
  assert.equal(connection, good);
  assert.equal(attempts, 2);

  await manager.closeAllTenantConnections();
  assert.equal(good.closeCalls, 1);
});

test('concurrent requests for the same tenant share one pending connection', async () => {
  const createStarted = deferred();
  const rawConnectionPromise = deferred();
  let starts = 0;
  const raw = createFakeConnection();

  const manager = createManager({
    createConnection() {
      starts += 1;
      createStarted.resolve();
      return { asPromise: () => rawConnectionPromise.promise };
    },
  });

  const tenant = makeTenant('acme');
  const first = manager.getTenantConnection(tenant);
  const second = manager.getTenantConnection(tenant);
  await createStarted.promise;

  assert.equal(starts, 1);
  rawConnectionPromise.resolve(raw);

  const [firstConnection, secondConnection] = await Promise.all([first, second]);
  assert.equal(firstConnection, raw);
  assert.equal(secondConnection, raw);
  assert.equal(starts, 1);

  await manager.closeAllTenantConnections();
  assert.equal(raw.closeCalls, 1);
});

test('capacity exhaustion rejects new tenants without closing an established connection', async () => {
  const created = [];
  const manager = createManager({
    maxCachedConnections: 1,
    createConnection() {
      const connection = createFakeConnection();
      created.push(connection);
      return { asPromise: async () => connection };
    },
  });

  const tenantA = makeTenant('acme');
  const first = await manager.getTenantConnection(tenantA);

  await assert.rejects(
    () => manager.getTenantConnection(makeTenant('globex')),
    /capacity reached/
  );

  assert.equal(created.length, 1);
  assert.equal(first.closeCalls, 0);
  assert.equal(await manager.getTenantConnection(tenantA), first);

  manager.stopAcceptingNewConnections();
  await manager.closeAllTenantConnections();
  assert.equal(first.closeCalls, 1);
});

test('an established connection stays tracked during close and frees capacity only after close', async () => {
  const closeStarted = deferred();
  const closeGate = deferred();
  const created = [];
  const first = createFakeConnection({
    onClose() {
      closeStarted.resolve();
      return closeGate.promise;
    },
  });
  const second = createFakeConnection();

  const manager = createManager({
    maxCachedConnections: 1,
    createConnection(uri, options) {
      const connection = options.dbName === 'tenant_acme' ? first : second;
      created.push(connection);
      return { asPromise: async () => connection };
    },
  });

  const tenantA = makeTenant('acme');
  const tenantB = makeTenant('globex');
  await manager.getTenantConnection(tenantA);

  const closing = manager.closeTenantConnection(tenantA.id);
  await closeStarted.promise;

  await assert.rejects(
    () => manager.getTenantConnection(tenantB),
    /capacity reached/
  );
  assert.equal(created.length, 1);

  closeGate.resolve();
  await closing;
  assert.equal(first.closeCalls, 1);

  const result = await manager.getTenantConnection(tenantB);
  assert.equal(result, second);
  assert.equal(created.length, 2);

  await manager.closeAllTenantConnections();
  assert.equal(second.closeCalls, 1);
});

test('closeAll waits for an in-progress connection close and closes it once', async () => {
  const closeStarted = deferred();
  const closeGate = deferred();
  const connection = createFakeConnection({
    onClose() {
      closeStarted.resolve();
      return closeGate.promise;
    },
  });
  const manager = createManager({
    createConnection: () => ({ asPromise: async () => connection }),
  });

  const tenant = makeTenant('acme');
  await manager.getTenantConnection(tenant);

  const closingTenant = manager.closeTenantConnection(tenant.id);
  await closeStarted.promise;

  const closeAll = manager.closeAllTenantConnections();
  let closeAllSettled = false;
  closeAll.then(() => {
    closeAllSettled = true;
  });

  await Promise.resolve();
  assert.equal(closeAllSettled, false);

  closeGate.resolve();
  await closingTenant;
  await closeAll;

  assert.equal(closeAllSettled, true);
  assert.equal(connection.closeCalls, 1);
  assert.equal(manager.closeAllTenantConnections(), closeAll);
});

test('closeAll reports connection close failures and does not close twice', async () => {
  const closeError = new Error('tenant close failed');
  const first = createFakeConnection({
    onClose() {
      throw closeError;
    },
  });
  const second = createFakeConnection();

  const manager = createManager({
    createConnection(uri, options) {
      return {
        asPromise: async () => (options.dbName === 'tenant_acme' ? first : second),
      };
    },
  });

  await manager.getTenantConnection(makeTenant('acme'));
  await manager.getTenantConnection(makeTenant('globex'));

  const closeAll = manager.closeAllTenantConnections();
  await assert.rejects(
    () => closeAll,
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.errors.length, 1);
      assert.equal(
        error.errors[0].message,
        'Tenant database connection cleanup failed'
      );
      assert.equal(
        error.errors[0].message.includes('tenant close failed'),
        false
      );
      return true;
    }
  );

  assert.equal(first.closeCalls, 1);
  assert.equal(second.closeCalls, 1);
  assert.equal(manager.closeAllTenantConnections(), closeAll);
});
