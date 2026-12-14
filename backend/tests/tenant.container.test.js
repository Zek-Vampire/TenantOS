'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const { createTenantContainer } = require('../src/modules/tenant/tenant.container');
const { ServiceError } = require('../src/utils/service-error');

// Minimal stand-in for a Mongoose model. It answers the exact query chain that
// the repository uses: findOne(query).select(fields).lean().
function createFakeTenantModel(records = {}) {
  const calls = [];

  return {
    calls,
    findOne(query) {
      calls.push(query);

      return {
        select() {
          return this;
        },
        lean() {
          return Promise.resolve(records[query.slug] ?? null);
        },
      };
    },
  };
}

// Connection-like object. It opens nothing and needs no MongoDB server.
function createFakeConnection(model) {
  return {
    readyState: 0,
    models: {},
    model() {
      return model;
    },
  };
}

const activeTenant = {
  _id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
  _internal: { database: 'db_acme' },
};

test('container creation with a valid connection', async () => {
  const connection = mongoose.createConnection();

  try {
    const container = createTenantContainer({ masterConnection: connection });

    assert.equal(typeof container.tenantService.getTenantBySlug, 'function');
    assert.equal(typeof container.tenantService.getActiveTenant, 'function');
    assert.equal(typeof container.tenantService.getPublicTenantContext, 'function');
    assert.equal(typeof container.tenantRepository.findBySlug, 'function');
    assert.equal(Object.isFrozen(container), true);
  } finally {
    await connection.close();
  }
});

test('container rejects a missing connection', () => {
  for (const input of [undefined, null, {}]) {
    assert.throws(
      () => createTenantContainer(input),
      (error) => {
        assert.ok(error instanceof ServiceError);
        assert.equal(error.code, 'SERVICE_CONFIGURATION_ERROR');
        assert.equal(error.statusCode, 500);
        return true;
      }
    );
  }

  assert.throws(() => createTenantContainer({ masterConnection: null }), {
    name: 'ServiceError',
    code: 'SERVICE_CONFIGURATION_ERROR',
    statusCode: 500,
  });
});

test('container rejects an invalid connection', () => {
  const invalid = [
    { masterConnection: {} },
    { masterConnection: { model: 'not-a-function', models: {} } },
    { masterConnection: { model() {}, models: null } },
    { masterConnection: [] },
    { masterConnection: 'mongodb://127.0.0.1:27017' },
  ];

  for (const input of invalid) {
    assert.throws(
      () => createTenantContainer(input),
      (error) => {
        assert.ok(error instanceof ServiceError);
        assert.equal(error.code, 'SERVICE_CONFIGURATION_ERROR');
        assert.equal(error.statusCode, 500);
        return true;
      }
    );
  }
});

test('container creates and reuses the Tenant model', async () => {
  const connection = mongoose.createConnection();

  try {
    createTenantContainer({ masterConnection: connection });
    const firstModel = connection.models.Tenant;

    assert.ok(firstModel, 'the Tenant model is registered on the connection');
    assert.equal(firstModel.modelName, 'Tenant');

    const second = createTenantContainer({ masterConnection: connection });

    assert.equal(connection.models.Tenant, firstModel, 'the same model instance is reused');
    assert.equal(typeof second.tenantService.getTenantBySlug, 'function');
  } finally {
    await connection.close();
  }
});

test('container builds the repository and injects it into the service', async () => {
  const model = createFakeTenantModel({ acme: activeTenant });
  const container = createTenantContainer({ masterConnection: createFakeConnection(model) });

  const fromRepository = await container.tenantRepository.findBySlug('acme');

  assert.equal(fromRepository.id, 'tenant-acme-001');
  assert.equal(model.calls.length, 1);
  assert.deepEqual(model.calls[0], { slug: 'acme' });
});

test('service lookup through the container returns the tenant record', async () => {
  const model = createFakeTenantModel({ acme: activeTenant });
  const container = createTenantContainer({ masterConnection: createFakeConnection(model) });

  const record = await container.tenantService.getTenantBySlug('acme');

  assert.equal(record.id, 'tenant-acme-001');
  assert.equal(record.slug, 'acme');
  assert.equal(record.name, 'Acme Technologies');
  assert.equal(record.status, 'active');
});

test('unknown tenant is reported as TENANT_NOT_FOUND', async () => {
  const container = createTenantContainer({
    masterConnection: createFakeConnection(createFakeTenantModel({})),
  });

  await assert.rejects(() => container.tenantService.getActiveTenant('ghost'), {
    name: 'ServiceError',
    code: 'TENANT_NOT_FOUND',
    statusCode: 404,
  });
});

test('active tenant is accepted', async () => {
  const container = createTenantContainer({
    masterConnection: createFakeConnection(createFakeTenantModel({ acme: activeTenant })),
  });

  const record = await container.tenantService.getActiveTenant('acme');

  assert.equal(record.status, 'active');
});

test('suspended tenant is rejected with TENANT_INACTIVE', async () => {
  const container = createTenantContainer({
    masterConnection: createFakeConnection(
      createFakeTenantModel({
        ghouls: { _id: 'tenant-ghouls-002', slug: 'ghouls', name: 'Ghouls', status: 'suspended' },
      })
    ),
  });

  await assert.rejects(() => container.tenantService.getActiveTenant('ghouls'), {
    name: 'ServiceError',
    code: 'TENANT_INACTIVE',
    statusCode: 403,
  });
});

test('container creation opens no database connection', async () => {
  const connection = mongoose.createConnection();

  try {
    assert.equal(connection.readyState, 0);

    createTenantContainer({ masterConnection: connection });

    assert.equal(connection.readyState, 0, 'the connection must stay closed');
  } finally {
    await connection.close();
  }
});

test('importing the container module opens no database connection', () => {
  const modulePath = require.resolve('../src/modules/tenant/tenant.container');
  const before = mongoose.connections.length;

  delete require.cache[modulePath];
  require(modulePath);

  assert.equal(mongoose.connections.length, before);
});

test('internal database configuration is not exposed through the public context', async () => {
  const container = createTenantContainer({
    masterConnection: createFakeConnection(createFakeTenantModel({ acme: activeTenant })),
  });

  const context = await container.tenantService.getPublicTenantContext('acme');

  assert.deepEqual(context, { slug: 'acme', name: 'Acme Technologies' });
  assert.equal(JSON.stringify(context).includes('_internal'), false);
  assert.equal(JSON.stringify(context).includes('db_acme'), false);
});

test('repository query failure is reported as TENANT_REPOSITORY_FAILURE', async () => {
  const failingModel = {
    findOne() {
      return {
        select() {
          return this;
        },
        lean() {
          return Promise.reject(new Error('connection lost'));
        },
      };
    },
  };

  const container = createTenantContainer({ masterConnection: createFakeConnection(failingModel) });

  await assert.rejects(() => container.tenantService.getTenantBySlug('acme'), {
    name: 'ServiceError',
    code: 'TENANT_REPOSITORY_FAILURE',
    statusCode: 503,
    // The diagnostic message stays internal; only the public message is exposed.
    message: 'Tenant repository lookup failed',
    publicMessage: 'Unable to look up tenant',
  });
});
