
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

function createMockConnectionFactory() {
  const calls = [];
  let shouldFail = false;

  function createConnection(uri, options) {
    calls.push({ uri, options });

    return {
      asPromise() {
        if (shouldFail) {
          return Promise.reject(
            new Error('Simulated connection failure')
          );
        }

        return Promise.resolve(createMockConnection());
      },
    };
  }

  return {
    createConnection,
    calls,
    failNext() {
      shouldFail = true;
    },
    recover() {
      shouldFail = false;
    },
  };
}

function createTenant(id, database, status = 'active') {
  return {
    id,
    slug: id,
    name: id,
    status,
    _internal: { database },
  };
}

test('reuses an existing connection for the same tenant', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const tenant = createTenant('tenant-a', 'db_a');

  const first = await manager.getTenantConnection(tenant);
  const second = await manager.getTenantConnection(tenant);

  assert.equal(first, second);
  assert.equal(factory.calls.length, 1);

  await manager.closeAllTenantConnections();
});

test('disables automatic index creation for tenant connections', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  assert.equal(factory.calls[0].options.autoIndex, false);

  await manager.closeAllTenantConnections();
});

test('does not allow connection options to enable automatic index creation', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    connectionOptions: {
      autoIndex: true,
    },
    createConnection: factory.createConnection,
  });

  await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  assert.equal(factory.calls[0].options.autoIndex, false);

  await manager.closeAllTenantConnections();
});

test('rejects a database-name change for a cached tenant connection', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const connection = await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  await assert.rejects(
    manager.getTenantConnection(
      createTenant('tenant-a', 'db_b')
    ),
    /Tenant database configuration mismatch/
  );

  assert.equal(factory.calls.length, 1);
  assert.equal(connection.readyState, 1);

  await manager.closeAllTenantConnections();
});

test('creates isolated connections for different tenants', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const connectionA = await manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  const connectionB = await manager.getTenantConnection(
    createTenant('tenant-b', 'db_b')
  );

  assert.notEqual(connectionA, connectionB);
  assert.equal(factory.calls.length, 2);
  assert.equal(factory.calls[0].options.dbName, 'db_a');
  assert.equal(factory.calls[1].options.dbName, 'db_b');

  await manager.closeAllTenantConnections();
});

test('prevents duplicate connections during concurrent requests', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const tenant = createTenant('tenant-a', 'db_a');

  const [first, second, third] = await Promise.all([
    manager.getTenantConnection(tenant),
    manager.getTenantConnection(tenant),
    manager.getTenantConnection(tenant),
  ]);

  assert.equal(first, second);
  assert.equal(second, third);
  assert.equal(factory.calls.length, 1);

  await manager.closeAllTenantConnections();
});

test('rejects inactive tenants', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  await assert.rejects(
    manager.getTenantConnection(
      createTenant('tenant-a', 'db_a', 'suspended')
    ),
    /Only active tenants/
  );

  assert.equal(factory.calls.length, 0);
});

test('allows provisioning connections only for provisioning tenants', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const tenant = createTenant(
    'tenant-provisioning',
    'db_provisioning',
    'provisioning'
  );

  const connection =
    await manager.getTenantConnectionForProvisioning(tenant);

  assert.equal(connection.readyState, 1);
  assert.equal(factory.calls.length, 1);
  assert.equal(factory.calls[0].options.dbName, 'db_provisioning');

  await manager.closeAllTenantConnections();
});

test('does not allow normal application connections for provisioning tenants', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const tenant = createTenant(
    'tenant-provisioning',
    'db_provisioning',
    'provisioning'
  );

  await assert.rejects(
    manager.getTenantConnection(tenant),
    /Only active tenants/
  );

  assert.equal(factory.calls.length, 0);
});

test('rejects tenants without a database name', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  await assert.rejects(
    manager.getTenantConnection(createTenant('tenant-a', '')),
    /Tenant database name is missing/
  );

  assert.equal(factory.calls.length, 0);
});

test('allows retry after a connection failure', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const tenant = createTenant('tenant-a', 'db_a');

  factory.failNext();

  await assert.rejects(
    manager.getTenantConnection(tenant),
    /Simulated connection failure/
  );

  factory.recover();

  const connection = await manager.getTenantConnection(tenant);

  assert.equal(connection.readyState, 1);
  assert.equal(factory.calls.length, 2);

  await manager.closeAllTenantConnections();
});

test('closes a tenant connection and allows it to reconnect', async () => {
  const factory = createMockConnectionFactory();

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const tenant = createTenant('tenant-a', 'db_a');

  const first = await manager.getTenantConnection(tenant);

  await manager.closeTenantConnection('tenant-a');

  assert.equal(first.readyState, 0);
  assert.equal(first.closeCalls, 1);

  const second = await manager.getTenantConnection(tenant);

  assert.notEqual(first, second);
  assert.equal(factory.calls.length, 2);

  await manager.closeAllTenantConnections();
});

test('rejects a database-name change while a connection is pending', async () => {
  let resolveConnection;

  const factory = {
    createConnection() {
      return {
        asPromise() {
          return new Promise((resolve) => {
            resolveConnection = resolve;
          });
        },
      };
    },
  };

  const manager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017',
    createConnection: factory.createConnection,
  });

  const firstRequest = manager.getTenantConnection(
    createTenant('tenant-a', 'db_a')
  );

  await assert.rejects(
    manager.getTenantConnection(
      createTenant('tenant-a', 'db_different')
    ),
    /Tenant database configuration mismatch/
  );

  resolveConnection(createMockConnection());

  await firstRequest;
  await manager.closeAllTenantConnections();
});
