
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  createTenantDatabaseProvider,
} = require('../../src/database/tenant-database-provider');

const {
  SESSION_RETENTION_MS,
  SESSION_REVOKED_RETENTION_MS,
} = require('../../src/models/session.model');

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
    getProvisioningConnection: [],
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

    async getTenantConnectionForProvisioning(tenant) {
      calls.getProvisioningConnection.push(tenant);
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

  assert.equal(
    dependencies.calls.getProvisioningConnection.length,
    0
  );
});

test('gets provisioning tenant models using the dedicated provisioning connection', async () => {
  const dependencies = createDependencies();

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  const tenant = {
    id: 'tenant-provisioning',
    slug: 'tenant-provisioning',
    status: 'provisioning',
    _internal: {
      database: 'tenant_provisioning',
    },
  };

  const result = await provider.getProvisioningTenantModels(tenant);

  assert.strictEqual(result, dependencies.models);

  assert.strictEqual(
    dependencies.calls.getProvisioningConnection[0],
    tenant
  );

  assert.equal(dependencies.calls.getConnection.length, 0);

  assert.strictEqual(
    dependencies.calls.getModels[0],
    dependencies.connection
  );
});

test('rejects provisioning model access when the connection manager does not support it', async () => {
  const dependencies = createDependencies();

  delete dependencies.connectionManager.getTenantConnectionForProvisioning;

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  await assert.rejects(
    provider.getProvisioningTenantModels({
      id: 'tenant-provisioning',
      status: 'provisioning',
    }),
    /does not support provisioning connections/i
  );

  assert.equal(dependencies.calls.getConnection.length, 0);
  assert.equal(dependencies.calls.getModels.length, 0);
});

test('migrates session retention before creating indexes', async () => {
  const dependencies = createDependencies();
  const events = [];

  let receivedFilter;
  let receivedPipeline;

  const models = {
    Session: {
      async updateMany(filter, pipeline) {
        events.push('migration');
        receivedFilter = filter;
        receivedPipeline = pipeline;
      },

      async createIndexes() {
        events.push('indexes');
      },
    },
  };

  dependencies.modelRegistry.getModels = () => models;

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  const result = await provider.getTenantModels({
    id: 'tenant-1',
    status: 'active',
  });

  assert.strictEqual(result, models);
  assert.deepEqual(events, ['migration', 'indexes']);

  assert.deepEqual(receivedFilter, {
    $expr: {
      $and: [
        {
          $eq: [{ $type: '$expiresAt' }, 'date'],
        },
        {
          $in: [
            { $type: '$revokedAt' },
            ['date', 'null', 'missing'],
          ],
        },
      ],
    },
  });

  const deadlines =
    receivedPipeline[0].$set.retentionUntil.$max;

  assert.deepEqual(deadlines[0].$dateAdd, {
    startDate: '$expiresAt',
    unit: 'millisecond',
    amount: SESSION_RETENTION_MS,
  });

  assert.deepEqual(deadlines[1].$cond[1].$dateAdd, {
    startDate: '$revokedAt',
    unit: 'millisecond',
    amount: SESSION_REVOKED_RETENTION_MS,
  });

  assert.equal(deadlines[2].$cond[1], '$retentionUntil');
});

test('does not run migration when the Session model has no updateMany method', async () => {
  const dependencies = createDependencies();

  let indexCalls = 0;

  dependencies.modelRegistry.getModels = () => ({
    Session: {
      async createIndexes() {
        indexCalls += 1;
      },
    },
  });

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  await provider.getTenantModels({
    id: 'tenant-1',
    status: 'active',
  });

  assert.equal(indexCalls, 1);
});

test('does not create indexes after migration failure and retries migration', async () => {
  const dependencies = createDependencies();

  let migrationCalls = 0;
  let indexCalls = 0;

  dependencies.modelRegistry.getModels = () => ({
    Session: {
      async updateMany() {
        migrationCalls += 1;

        if (migrationCalls === 1) {
          throw new Error('Session retention migration failed');
        }
      },

      async createIndexes() {
        indexCalls += 1;
      },
    },
  });

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  const tenant = {
    id: 'tenant-1',
    status: 'active',
  };

  await assert.rejects(
    provider.getTenantModels(tenant),
    /Session retention migration failed/
  );

  assert.equal(migrationCalls, 1);
  assert.equal(indexCalls, 0);

  await provider.getTenantModels(tenant);

  assert.equal(migrationCalls, 2);
  assert.equal(indexCalls, 1);
});

test('creates indexes for models that support createIndexes', async () => {
  const dependencies = createDependencies();

  const indexCalls = {
    User: 0,
    Membership: 0,
    Session: 0,
  };

  dependencies.modelRegistry.getModels = () => ({
    User: {
      async createIndexes() {
        indexCalls.User += 1;
      },
    },

    Membership: {
      async createIndexes() {
        indexCalls.Membership += 1;
      },
    },

    Session: {
      async createIndexes() {
        indexCalls.Session += 1;
      },
    },
  });

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  const result = await provider.getTenantModels({
    id: 'tenant-1',
    status: 'active',
  });

  assert.deepEqual(indexCalls, {
    User: 1,
    Membership: 1,
    Session: 1,
  });

  assert.ok(result.User);
  assert.ok(result.Membership);
  assert.ok(result.Session);
});

test('skips models without createIndexes', async () => {
  const dependencies = createDependencies();

  let indexCalls = 0;

  dependencies.modelRegistry.getModels = () => ({
    User: {
      modelName: 'User',
    },

    Session: {
      async createIndexes() {
        indexCalls += 1;
      },
    },
  });

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  await provider.getTenantModels({
    id: 'tenant-1',
    status: 'active',
  });

  assert.equal(indexCalls, 1);
});

test('initializes indexes only once for the same tenant connection', async () => {
  const dependencies = createDependencies();

  let indexCalls = 0;

  dependencies.modelRegistry.getModels = () => ({
    Session: {
      async createIndexes() {
        indexCalls += 1;
      },
    },
  });

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  const tenant = {
    id: 'tenant-1',
    status: 'active',
  };

  await provider.getTenantModels(tenant);
  await provider.getTenantModels(tenant);

  assert.equal(indexCalls, 1);
  assert.equal(dependencies.calls.getConnection.length, 2);
});

test('shares concurrent index initialization for the same connection', async () => {
  const dependencies = createDependencies();

  let indexCalls = 0;
  let resolveIndexes;

  const indexInitialization = new Promise((resolve) => {
    resolveIndexes = resolve;
  });

  const models = {
    Session: {
      async createIndexes() {
        indexCalls += 1;
        await indexInitialization;
      },
    },
  };

  dependencies.modelRegistry.getModels = () => models;

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  const tenant = {
    id: 'tenant-1',
    status: 'active',
  };

  const firstRequest = provider.getTenantModels(tenant);
  const secondRequest = provider.getTenantModels(tenant);

  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(indexCalls, 1);

  resolveIndexes();

  const [firstResult, secondResult] = await Promise.all([
    firstRequest,
    secondRequest,
  ]);

  assert.strictEqual(firstResult, models);
  assert.strictEqual(secondResult, models);
  assert.equal(indexCalls, 1);
});

test('retries index initialization after a failure', async () => {
  const dependencies = createDependencies();

  let indexCalls = 0;

  dependencies.modelRegistry.getModels = () => ({
    Session: {
      async createIndexes() {
        indexCalls += 1;

        if (indexCalls === 1) {
          throw new Error('Index creation failed');
        }
      },
    },
  });

  const provider = createTenantDatabaseProvider({
    connectionManager: dependencies.connectionManager,
    modelRegistry: dependencies.modelRegistry,
  });

  const tenant = {
    id: 'tenant-1',
    status: 'active',
  };

  await assert.rejects(
    provider.getTenantModels(tenant),
    /Index creation failed/
  );

  const models = await provider.getTenantModels(tenant);

  assert.ok(models.Session);
  assert.equal(indexCalls, 2);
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
