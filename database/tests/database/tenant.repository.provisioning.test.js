
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantRepository,
} = require('../../src/repositories/tenant.repository');

function createTenantRecord(overrides = {}) {
  return {
    _id: 'tenant-acme-001',
    provisioningOperationId: 'operation-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'provisioning',
    ...overrides,
  };
}

function createQueryMock(result, expectedQuery) {
  return {
    findOne(query) {
      assert.deepEqual(query, expectedQuery);

      return {
        select(fields) {
          assert.equal(fields, '+_internal.database');
          return this;
        },
        lean() {
          return Promise.resolve(result);
        },
      };
    },
  };
}

test('creates a provisioning tenant associated with its operation', async () => {
  let receivedData;

  const Tenant = {
    findOne() {
      throw new Error('Unexpected lookup');
    },

    async create(data) {
      receivedData = data;

      return createTenantRecord(data);
    },
  };

  const repository = createTenantRepository({ Tenant });

  const result = await repository.createForProvisioning({
    operationId: 'operation-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
  });

  assert.deepEqual(receivedData, {
    provisioningOperationId: 'operation-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'provisioning',
  });

  assert.deepEqual(result, {
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'provisioning',
  });
});

test('creates a provisioning tenant with a normalized frontend origin', async () => {
  let receivedData;

  const Tenant = {
    findOne() {
      throw new Error('Unexpected lookup');
    },

    async create(data) {
      receivedData = data;

      return createTenantRecord({
        ...data,
        frontendOrigin: data.frontendOrigin,
      });
    },
  };

  const repository = createTenantRepository({ Tenant });

  const result = await repository.createForProvisioning({
    operationId: 'operation-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    frontendOrigin: ' HTTPS://PORTAL.ACME.EXAMPLE/ ',
  });

  assert.deepEqual(receivedData, {
    provisioningOperationId: 'operation-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'provisioning',
    frontendOrigin: 'https://portal.acme.example',
  });

  assert.equal(
    result.frontendOrigin,
    'https://portal.acme.example'
  );
});

test('findByProvisioningOperationId returns the matching provisioning tenant', async () => {
  const Tenant = createQueryMock(
    createTenantRecord({
      _internal: {
        database: 'db_acme',
      },
    }),
    {
      provisioningOperationId: 'operation-001',
    }
  );

  const repository = createTenantRepository({ Tenant });

  const result = await repository.findByProvisioningOperationId({
    operationId: 'operation-001',
  });

  assert.deepEqual(result, {
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'provisioning',
    _internal: {
      database: 'db_acme',
    },
  });
});

test('findByProvisioningOperationId returns the frontend origin', async () => {
  const Tenant = createQueryMock(
    createTenantRecord({
      frontendOrigin: 'https://portal.acme.example',
    }),
    {
      provisioningOperationId: 'operation-001',
    }
  );

  const repository = createTenantRepository({ Tenant });

  const result = await repository.findByProvisioningOperationId({
    operationId: 'operation-001',
  });

  assert.equal(
    result.frontendOrigin,
    'https://portal.acme.example'
  );
});

test('findByProvisioningOperationId returns null when no tenant exists', async () => {
  const Tenant = createQueryMock(
    null,
    {
      provisioningOperationId: 'operation-001',
    }
  );

  const repository = createTenantRepository({ Tenant });

  const result = await repository.findByProvisioningOperationId({
    operationId: 'operation-001',
  });

  assert.equal(result, null);
});

test('createForProvisioning reuses a tenant created by the same operation', async () => {
  const existingTenant = createTenantRecord();

  const Tenant = {
    async create() {
      const error = new Error('Duplicate key');
      error.code = 11000;
      throw error;
    },

    ...createQueryMock(
      existingTenant,
      {
        provisioningOperationId: 'operation-001',
      }
    ),
  };

  const repository = createTenantRepository({ Tenant });

  const result = await repository.createForProvisioning({
    operationId: 'operation-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
  });

  assert.deepEqual(result, {
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'provisioning',
  });
});

test('createForProvisioning reuses a tenant with the same normalized frontend origin', async () => {
  const existingTenant = createTenantRecord({
    frontendOrigin: 'https://portal.acme.example',
  });

  const Tenant = {
    async create() {
      const error = new Error('Duplicate key');
      error.code = 11000;
      throw error;
    },

    ...createQueryMock(
      existingTenant,
      {
        provisioningOperationId: 'operation-001',
      }
    ),
  };

  const repository = createTenantRepository({ Tenant });

  const result = await repository.createForProvisioning({
    operationId: 'operation-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    frontendOrigin: 'HTTPS://PORTAL.ACME.EXAMPLE/',
  });

  assert.equal(
    result.frontendOrigin,
    'https://portal.acme.example'
  );
});

test('createForProvisioning rejects conflicting details for the same operation', async () => {
  const Tenant = {
    async create() {
      const error = new Error('Duplicate key');
      error.code = 11000;
      throw error;
    },

    ...createQueryMock(
      createTenantRecord({
        name: 'Different Corporation',
      }),
      {
        provisioningOperationId: 'operation-001',
      }
    ),
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.createForProvisioning({
      operationId: 'operation-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
    }),
    error => error.code === 'TENANT_PROVISIONING_CONFLICT'
  );
});

test('createForProvisioning rejects a conflicting frontend origin for the same operation', async () => {
  const Tenant = {
    async create() {
      const error = new Error('Duplicate key');
      error.code = 11000;
      throw error;
    },

    ...createQueryMock(
      createTenantRecord({
        frontendOrigin: 'https://old.acme.example',
      }),
      {
        provisioningOperationId: 'operation-001',
      }
    ),
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.createForProvisioning({
      operationId: 'operation-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      frontendOrigin: 'https://portal.acme.example',
    }),
    error => error.code === 'TENANT_PROVISIONING_CONFLICT'
  );
});

test('createForProvisioning does not adopt a tenant created by another operation', async () => {
  const duplicateError = new Error('Duplicate key');
  duplicateError.code = 11000;

  const Tenant = {
    async create() {
      throw duplicateError;
    },

    ...createQueryMock(
      null,
      {
        provisioningOperationId: 'operation-001',
      }
    ),
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.createForProvisioning({
      operationId: 'operation-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
    }),
    error => (
      error.code === 'DUPLICATE' &&
      error.cause === duplicateError
    )
  );
});

test('findByProvisioningOperationId rejects a tenant that is no longer provisioning', async () => {
  const Tenant = createQueryMock(
    createTenantRecord({
      status: 'active',
    }),
    {
      provisioningOperationId: 'operation-001',
    }
  );

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findByProvisioningOperationId({
      operationId: 'operation-001',
    }),
    error => error.code === 'TENANT_PROVISIONING_CONFLICT'
  );
});

test('findByProvisioningOperationId rejects an invalid operation ID', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findByProvisioningOperationId({
      operationId: 'invalid operation ID',
    }),
    {
      name: 'TypeError',
      message: 'A valid provisioning operation ID is required',
    }
  );
});

test('createForProvisioning rejects invalid tenant details before writing', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },

    create() {
      throw new Error('Create should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.createForProvisioning({
      operationId: 'operation-001',
      slug: 'Invalid_Slug',
      name: 'Acme Corporation',
    }),
    {
      name: 'TypeError',
      message: 'A valid tenant slug is required',
    }
  );
});

test('createForProvisioning rejects an invalid frontend origin before writing', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },

    create() {
      throw new Error('Create should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.createForProvisioning({
      operationId: 'operation-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      frontendOrigin: 'ftp://portal.acme.example',
    }),
    {
      name: 'TypeError',
      message: 'A valid HTTP(S) frontend origin is required',
    }
  );
});

test('createForProvisioning rejects a model without create support', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Unexpected lookup');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.createForProvisioning({
      operationId: 'operation-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
    }),
    {
      name: 'TypeError',
      message: 'Tenant model does not support tenant creation',
    }
  );
});
