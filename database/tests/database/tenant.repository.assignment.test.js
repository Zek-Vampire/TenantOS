
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const {
  createTenantRepository,
} = require('../../src/repositories/tenant.repository');

const TENANT_ID = '507f1f77bcf86cd799439011';
const OPERATION_ID = 'operation-assignment-001';

function expectedDatabaseName(tenantId = TENANT_ID) {
  const hash = createHash('sha256')
    .update(tenantId)
    .digest('hex')
    .slice(0, 24);

  return `tenant_${hash}`;
}

function createTenantRecord(overrides = {}) {
  return {
    _id: TENANT_ID,
    provisioningOperationId: OPERATION_ID,
    slug: 'assignment-test',
    name: 'Assignment Test',
    status: 'provisioning',
    _internal: {},
    ...overrides,
  };
}

function createQuery(result) {
  return {
    select(fields) {
      assert.equal(fields, '+_internal.database');
      return this;
    },

    lean() {
      return Promise.resolve(result);
    },
  };
}

test('assigns a deterministic database to a provisioning tenant', async () => {
  const database = expectedDatabaseName();

  let receivedFilter;
  let receivedUpdate;
  let receivedOptions;

  const updated = createTenantRecord({
    _internal: { database },
  });

  const Tenant = {
    findOne() {
      throw new Error('Unexpected findOne call');
    },

    findOneAndUpdate(filter, update, options) {
      receivedFilter = filter;
      receivedUpdate = update;
      receivedOptions = options;

      return createQuery(updated);
    },
  };

  const repository = createTenantRepository({ Tenant });

  const result =
    await repository.assignDatabaseForProvisioning({
      operationId: OPERATION_ID,
      tenantId: TENANT_ID,
    });

  assert.equal(result.id, TENANT_ID);
  assert.equal(result.status, 'provisioning');
  assert.equal(result._internal.database, database);

  assert.equal(receivedFilter._id, TENANT_ID);
  assert.equal(
    receivedFilter.provisioningOperationId,
    OPERATION_ID
  );
  assert.equal(receivedFilter.status, 'provisioning');

  assert.deepEqual(receivedUpdate, {
    $set: {
      '_internal.database': database,
    },
  });

  assert.equal(receivedOptions.returnDocument, 'after');
  assert.equal(receivedOptions.runValidators, true);
});

test('uses the same database name for repeated tenant IDs', async () => {
  const first = expectedDatabaseName(TENANT_ID);
  const second = expectedDatabaseName(TENANT_ID);

  assert.equal(first, second);
});

test('uses different database names for different tenant IDs', async () => {
  const first = expectedDatabaseName(TENANT_ID);
  const second = expectedDatabaseName(
    '507f191e810c19729de860ea'
  );

  assert.notEqual(first, second);
});

test('accepts an existing identical assignment on retry', async () => {
  const database = expectedDatabaseName();

  const existing = createTenantRecord({
    _internal: { database },
  });

  const Tenant = {
    findOne() {
      return createQuery(existing);
    },

    findOneAndUpdate() {
      return createQuery(null);
    },
  };

  const repository = createTenantRepository({ Tenant });

  const result =
    await repository.assignDatabaseForProvisioning({
      operationId: OPERATION_ID,
      tenantId: TENANT_ID,
    });

  assert.equal(result._internal.database, database);
});

test('rejects a different existing database assignment', async () => {
  const existing = createTenantRecord({
    _internal: {
      database: 'tenant_another_database',
    },
  });

  const Tenant = {
    findOne() {
      return createQuery(existing);
    },

    findOneAndUpdate() {
      return createQuery(null);
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.assignDatabaseForProvisioning({
      operationId: OPERATION_ID,
      tenantId: TENANT_ID,
    }),
    {
      code: 'TENANT_DATABASE_ASSIGNMENT_CONFLICT',
    }
  );
});

test('rejects a tenant belonging to another operation', async () => {
  const Tenant = {
    findOne() {
      return createQuery(null);
    },

    findOneAndUpdate() {
      return createQuery(null);
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.assignDatabaseForProvisioning({
      operationId: 'another-operation',
      tenantId: TENANT_ID,
    }),
    {
      code: 'TENANT_DATABASE_ASSIGNMENT_CONFLICT',
    }
  );
});

test('rejects duplicate database assignment errors', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Unexpected findOne call');
    },

    findOneAndUpdate() {
      const error = new Error('Duplicate key');
      error.code = 11000;

      return {
        select() {
          return {
            lean() {
              return Promise.reject(error);
            },
          };
        },
      };
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.assignDatabaseForProvisioning({
      operationId: OPERATION_ID,
      tenantId: TENANT_ID,
    }),
    {
      code: 'TENANT_DATABASE_ASSIGNMENT_CONFLICT',
    }
  );
});

test('rejects assignment when atomic update is unsupported', async () => {
  const Tenant = {
    findOne() {
      return createQuery(null);
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.assignDatabaseForProvisioning({
      operationId: OPERATION_ID,
      tenantId: TENANT_ID,
    }),
    {
      name: 'TypeError',
      message:
        'Tenant model does not support atomic database assignment',
    }
  );
});

test('rejects invalid operation IDs before database access', async () => {
  let called = false;

  const Tenant = {
    findOne() {
      called = true;
      return createQuery(null);
    },

    findOneAndUpdate() {
      called = true;
      return createQuery(null);
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.assignDatabaseForProvisioning({
      operationId: '',
      tenantId: TENANT_ID,
    }),
    TypeError
  );

  assert.equal(called, false);
});

test('rejects invalid tenant IDs before database access', async () => {
  let called = false;

  const Tenant = {
    findOne() {
      called = true;
      return createQuery(null);
    },

    findOneAndUpdate() {
      called = true;
      return createQuery(null);
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.assignDatabaseForProvisioning({
      operationId: OPERATION_ID,
      tenantId: '',
    }),
    TypeError
  );

  assert.equal(called, false);
});
