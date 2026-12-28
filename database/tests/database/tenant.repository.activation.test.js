
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantRepository,
} = require('../../src/repositories/tenant.repository');

function createQuery(value) {
  return {
    select() {
      return this;
    },
    lean() {
      return Promise.resolve(value);
    },
  };
}

function createFixture(initialTenant) {
  const tenant = initialTenant
    ? structuredClone(initialTenant)
    : null;

  let updateCalls = 0;
  let findCalls = 0;

  const Tenant = {
    findOne(filter) {
      findCalls++;

      if (
        tenant &&
        String(tenant._id) === String(filter._id) &&
        tenant.provisioningOperationId ===
          filter.provisioningOperationId
      ) {
        return createQuery(tenant);
      }

      return createQuery(null);
    },

    findOneAndUpdate(filter, update) {
      updateCalls++;

      const matches =
        tenant &&
        String(tenant._id) === String(filter._id) &&
        tenant.provisioningOperationId ===
          filter.provisioningOperationId &&
        filter.status.$in.includes(tenant.status) &&
        typeof tenant._internal?.database === 'string' &&
        tenant._internal.database !== '';

      if (!matches) {
        return createQuery(null);
      }

      tenant.status = update.$set.status;

      return createQuery(tenant);
    },
  };

  return {
    repository: createTenantRepository({ Tenant }),
    tenant,
    getUpdateCalls: () => updateCalls,
    getFindCalls: () => findCalls,
  };
}

function createProvisioningTenant(overrides = {}) {
  return {
    _id: 'tenant-123',
    provisioningOperationId: 'operation-123',
    slug: 'example-tenant',
    name: 'Example Tenant',
    status: 'provisioning',
    _internal: {
      database: 'tenant_1234567890abcdef12345678',
    },
    ...overrides,
  };
}

test('activates a provisioning tenant with an assigned database', async () => {
  const fixture = createFixture(createProvisioningTenant());

  const result =
    await fixture.repository.activateForProvisioning({
      operationId: 'operation-123',
      tenantId: 'tenant-123',
    });

  assert.equal(result.id, 'tenant-123');
  assert.equal(result.status, 'active');
  assert.equal(
    result._internal.database,
    'tenant_1234567890abcdef12345678'
  );
  assert.equal(fixture.tenant.status, 'active');
  assert.equal(fixture.getUpdateCalls(), 1);
});

test('returns the already active tenant on retry', async () => {
  const fixture = createFixture(
    createProvisioningTenant({
      status: 'active',
    })
  );

  const result =
    await fixture.repository.activateForProvisioning({
      operationId: 'operation-123',
      tenantId: 'tenant-123',
    });

  assert.equal(result.status, 'active');
  assert.equal(result.id, 'tenant-123');
  assert.equal(fixture.getUpdateCalls(), 1);
  assert.equal(fixture.getFindCalls(), 0);
});

test('rejects activation when the tenant has no database assignment', async () => {
  const fixture = createFixture(
    createProvisioningTenant({
      _internal: {},
    })
  );

  await assert.rejects(
    fixture.repository.activateForProvisioning({
      operationId: 'operation-123',
      tenantId: 'tenant-123',
    }),
    {
      code: 'TENANT_ACTIVATION_CONFLICT',
    }
  );
});

test('rejects activation when the operation ID does not match', async () => {
  const fixture = createFixture(createProvisioningTenant());

  await assert.rejects(
    fixture.repository.activateForProvisioning({
      operationId: 'another-operation',
      tenantId: 'tenant-123',
    }),
    {
      code: 'TENANT_ACTIVATION_CONFLICT',
    }
  );
});

test('rejects activation when the tenant ID does not match', async () => {
  const fixture = createFixture(createProvisioningTenant());

  await assert.rejects(
    fixture.repository.activateForProvisioning({
      operationId: 'operation-123',
      tenantId: 'another-tenant',
    }),
    {
      code: 'TENANT_ACTIVATION_CONFLICT',
    }
  );
});

test('rejects activation of a suspended tenant', async () => {
  const fixture = createFixture(
    createProvisioningTenant({
      status: 'suspended',
    })
  );

  await assert.rejects(
    fixture.repository.activateForProvisioning({
      operationId: 'operation-123',
      tenantId: 'tenant-123',
    }),
    {
      code: 'TENANT_ACTIVATION_CONFLICT',
    }
  );
});

test('rejects an invalid operation ID before database access', async () => {
  const fixture = createFixture(createProvisioningTenant());

  await assert.rejects(
    fixture.repository.activateForProvisioning({
      operationId: ' ',
      tenantId: 'tenant-123',
    }),
    TypeError
  );

  assert.equal(fixture.getUpdateCalls(), 0);
  assert.equal(fixture.getFindCalls(), 0);
});

test('rejects an invalid tenant ID before database access', async () => {
  const fixture = createFixture(createProvisioningTenant());

  await assert.rejects(
    fixture.repository.activateForProvisioning({
      operationId: 'operation-123',
      tenantId: ' ',
    }),
    TypeError
  );

  assert.equal(fixture.getUpdateCalls(), 0);
  assert.equal(fixture.getFindCalls(), 0);
});

test('rejects activation when atomic update is unsupported', async () => {
  const Tenant = {
    findOne() {
      return createQuery(null);
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.activateForProvisioning({
      operationId: 'operation-123',
      tenantId: 'tenant-123',
    }),
    TypeError
  );
});
