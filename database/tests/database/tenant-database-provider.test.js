'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  createTenantDatabaseProvider,
} = require('../../src/database/tenant-database-provider');

const {
  createTenantConnectionManager,
} = require('../../src/database/tenant-connection-manager');

const {
  createTenantModelRegistry,
} = require('../../src/models/tenant-model-registry');

const {
  createTenantAuthModelRegistry,
} = require('../../src/models/tenant-auth-model-registry');

function createDependencies() {
  const connection = { name: 'tenant-connection' };
  const models = { User: { modelName: 'User' } };

  const calls = {
    getConnection: [],
    getModels: [],
    closeTenant: [],
    closeAll: 0,
    stopAcceptingNewConnections: 0,
  };

  const connectionManager = {
    async getTenantConnection(tenant) {
      calls.getConnection.push(tenant);
      return connection;
    },

    async closeTenantConnection(tenantId) {
      calls.closeTenant.push(tenantId);
    },

    async closeAllTenantConnections() {
      calls.closeAll += 1;
    },

    stopAcceptingNewConnections() {
      calls.stopAcceptingNewConnections += 1;
    },
  };

  const modelRegistry = {
    getModels(receivedConnection) {
      calls.getModels.push(receivedConnection);
      return models;
    },
  };

  return {
    connection,
    models,
    calls,
    connectionManager,
    modelRegistry,
  };
}

test('gets tenant models using the tenant connection manager', async () => {
  const dependencies = createDependencies();

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  const tenant = {
    id: 'tenant-1',
    slug: 'tenant-one',
    status: 'active',
    _internal: {
      database: 'tenant_one',
    },
  };

  const result = await provider.getTenantModels(tenant);

  assert.strictEqual(result, dependencies.models);
  assert.strictEqual(dependencies.calls.getConnection[0], tenant);
  assert.strictEqual(
    dependencies.calls.getModels[0],
    dependencies.connection
  );
});

test('closes an individual tenant connection', async () => {
  const dependencies = createDependencies();

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  await provider.closeTenant('tenant-1');

  assert.deepEqual(dependencies.calls.closeTenant, ['tenant-1']);
});

test('stops accepting new tenant connections', () => {
  const dependencies = createDependencies();

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  provider.stopAcceptingNewConnections();

  assert.equal(
    dependencies.calls.stopAcceptingNewConnections,
    1
  );
});

test('closes all tenant connections', async () => {
  const dependencies = createDependencies();

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  await provider.closeAll();

  assert.equal(dependencies.calls.closeAll, 1);
});

test('rejects a missing connection manager', () => {
  assert.throws(
    () => createTenantDatabaseProvider({
      modelRegistry: {
        getModels() {},
      },
    }),
    /valid tenant connection manager/
  );
});

test('rejects a missing model registry', () => {
  assert.throws(
    () => createTenantDatabaseProvider({
      connectionManager: {
        getTenantConnection() {},
        closeTenantConnection() {},
        closeAllTenantConnections() {},
        stopAcceptingNewConnections() {},
      },
    }),
    /valid tenant model registry/
  );
});

test('propagates connection manager errors', async () => {
  const provider = createTenantDatabaseProvider({
    connectionManager: {
      async getTenantConnection() {
        throw new Error('Database connection failed');
      },
      closeTenantConnection() {},
      closeAllTenantConnections() {},
      stopAcceptingNewConnections() {},
    },
    modelRegistry: {
      getModels() {
        throw new Error('Should not be called');
      },
    },
  });

  await assert.rejects(
    provider.getTenantModels({
      id: 'tenant-1',
      status: 'active',
    }),
    /Database connection failed/
  );
});

test('isolates models across tenants through the complete database architecture', async () => {
  const createdConnections = [];

  function createFakeMongooseConnection(dbName) {
    const connection = {
      dbName,
      readyState: 1,
      models: {},

      model(name, schema, collection) {
        const model = {
          modelName: name,
          schema,
          collection,
          db: this,
        };

        this.models[name] = model;
        return model;
      },

      async close() {
        this.readyState = 0;
      },
    };

    createdConnections.push(connection);

    return connection;
  }

  const connectionManager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017/tenantos',

    createConnection(uri, options) {
      return {
        asPromise: async () =>
          createFakeMongooseConnection(options.dbName),
      };
    },
  });

  const modelRegistry = createTenantModelRegistry({
    modelDefinitions: [
      {
        name: 'User',
        schema: new mongoose.Schema({
          email: String,
        }),
      },
    ],
  });

  const provider = createTenantDatabaseProvider({
    connectionManager,
    modelRegistry,
  });

  const tenantA = {
    id: 'tenant-a',
    status: 'active',
    _internal: {
      database: 'tenant_a',
    },
  };

  const tenantB = {
    id: 'tenant-b',
    status: 'active',
    _internal: {
      database: 'tenant_b',
    },
  };

  try {
    const tenantAModels = await provider.getTenantModels(tenantA);
    const tenantBModels = await provider.getTenantModels(tenantB);

    assert.equal(createdConnections.length, 2);

    assert.equal(createdConnections[0].dbName, 'tenant_a');
    assert.equal(createdConnections[1].dbName, 'tenant_b');

    assert.notStrictEqual(
      tenantAModels.User,
      tenantBModels.User
    );

    assert.strictEqual(
      tenantAModels.User.db,
      createdConnections[0]
    );

    assert.strictEqual(
      tenantBModels.User.db,
      createdConnections[1]
    );
  } finally {
    await provider.closeAll();
  }
});

test('provides isolated Membership and Session models for each tenant', async () => {
  const createdConnections = [];

  function createFakeMongooseConnection(dbName) {
    const connection = {
      dbName,
      readyState: 1,
      models: {},

      model(name, schema, collection) {
        const model = {
          modelName: name,
          schema,
          collection,
          db: this,
        };

        this.models[name] = model;
        return model;
      },

      async close() {
        this.readyState = 0;
      },
    };

    createdConnections.push(connection);

    return connection;
  }

  const connectionManager = createTenantConnectionManager({
    uri: 'mongodb://localhost:27017/tenantos',

    createConnection(uri, options) {
      return {
        asPromise: async () =>
          createFakeMongooseConnection(options.dbName),
      };
    },
  });

  const modelRegistry = createTenantAuthModelRegistry();

  const provider = createTenantDatabaseProvider({
    connectionManager,
    modelRegistry,
  });

  const tenantA = {
    id: 'tenant-a',
    status: 'active',
    _internal: {
      database: 'tenant_a',
    },
  };

  const tenantB = {
    id: 'tenant-b',
    status: 'active',
    _internal: {
      database: 'tenant_b',
    },
  };

  try {
    const tenantAModels = await provider.getTenantModels(tenantA);
    const tenantBModels = await provider.getTenantModels(tenantB);

    assert.equal(createdConnections.length, 2);

    assert.equal(createdConnections[0].dbName, 'tenant_a');
    assert.equal(createdConnections[1].dbName, 'tenant_b');

    assert.ok(tenantAModels.Membership);
    assert.ok(tenantAModels.Session);
    assert.ok(tenantBModels.Membership);
    assert.ok(tenantBModels.Session);

    assert.notStrictEqual(
      tenantAModels.Membership,
      tenantBModels.Membership
    );

    assert.notStrictEqual(
      tenantAModels.Session,
      tenantBModels.Session
    );

    assert.strictEqual(
      tenantAModels.Membership.db,
      createdConnections[0]
    );

    assert.strictEqual(
      tenantAModels.Session.db,
      createdConnections[0]
    );

    assert.strictEqual(
      tenantBModels.Membership.db,
      createdConnections[1]
    );

    assert.strictEqual(
      tenantBModels.Session.db,
      createdConnections[1]
    );
  } finally {
    await provider.closeAll();
  }
});
