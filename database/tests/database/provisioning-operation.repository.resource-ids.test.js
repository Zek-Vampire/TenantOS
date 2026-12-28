
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createProvisioningOperationRepository,
} = require('../../src/repositories/provisioning-operation.repository');

const NOW = new Date('2026-12-22T10:00:00.000Z');
const OPERATION_ID = 'operation-resource-test';
const LEASE_OWNER = 'worker-1';
const LEASE_TOKEN = 'lease-token-1';
const FINGERPRINT = 'a'.repeat(64);

function createOperation(overrides = {}) {
  return {
    operationId: OPERATION_ID,
    idempotencyKey: 'registration-key',
    requestFingerprint: FINGERPRINT,
    type: 'new_tenant',
    status: 'in_progress',
    steps: [
      {
        name: 'create_identity',
        status: 'pending',
        attempts: 0,
      },
      {
        name: 'create_tenant',
        status: 'pending',
        attempts: 0,
      },
    ],
    leaseOwner: LEASE_OWNER,
    leaseToken: LEASE_TOKEN,
    leaseExpiresAt: new Date(NOW.getTime() + 30000),
    ...overrides,
  };
}

function matchesCondition(value, condition) {
  if (
    condition &&
    typeof condition === 'object' &&
    !Array.isArray(condition) &&
    !(condition instanceof Date)
  ) {
    return Object.entries(condition).every(([operator, expected]) => {
      if (operator === '$exists') {
        return expected ? value !== undefined : value === undefined;
      }

      if (operator === '$gt') {
        return value > expected;
      }

      if (operator === '$in') {
        return expected.includes(value);
      }

      if (operator === '$ne') {
        return value !== expected;
      }

      return false;
    });
  }

  return value === condition;
}

function matchesFilter(operation, filter) {
  return Object.entries(filter).every(([field, condition]) => {
    if (field === '$and') {
      return condition.every((item) =>
        matchesFilter(operation, item)
      );
    }

    if (field === '$or') {
      return condition.some((item) =>
        matchesFilter(operation, item)
      );
    }

    return matchesCondition(operation[field], condition);
  });
}

function applyUpdate(operation, update) {
  for (const [field, value] of Object.entries(update.$set || {})) {
    operation[field] = value;
  }

  for (const field of Object.keys(update.$unset || {})) {
    delete operation[field];
  }
}

function createRepository(initialOperation = createOperation()) {
  let storedOperation = structuredClone(initialOperation);

  const ProvisioningOperation = {
    findOne() {
      return {
        lean: async () => structuredClone(storedOperation),
      };
    },

    findOneAndUpdate(filter, update) {
      return {
        lean: async () => {
          if (!matchesFilter(storedOperation, filter)) {
            return null;
          }

          applyUpdate(storedOperation, update);

          return structuredClone(storedOperation);
        },
      };
    },

    create: async () => {
      throw new Error('Unexpected create call');
    },

    find() {
      return {
        sort() {
          return this;
        },
        limit() {
          return this;
        },
        lean: async () => [],
      };
    },
  };

  const repository = createProvisioningOperationRepository({
    ProvisioningOperation,
    generateLeaseToken: () => 'generated-token',
  });

  return {
    repository,
    getStoredOperation: () => structuredClone(storedOperation),
  };
}

function validArguments(overrides = {}) {
  return {
    operationId: OPERATION_ID,
    leaseOwner: LEASE_OWNER,
    leaseToken: LEASE_TOKEN,
    now: NOW,
    ...overrides,
  };
}

test('saves an identity ID using the active lease', async () => {
  const { repository, getStoredOperation } = createRepository();

  const result = await repository.saveResourceIds(
    validArguments({ identityId: 'identity-123' })
  );

  assert.equal(result.identityId, 'identity-123');
  assert.equal(result.leaseToken, LEASE_TOKEN);
  assert.equal(
    getStoredOperation().identityId,
    'identity-123'
  );
});

test('saves a tenant ID using the active lease', async () => {
  const { repository, getStoredOperation } = createRepository();

  const result = await repository.saveResourceIds(
    validArguments({ tenantId: 'tenant-123' })
  );

  assert.equal(result.tenantId, 'tenant-123');
  assert.equal(
    getStoredOperation().tenantId,
    'tenant-123'
  );
});

test('saves identity and tenant IDs together', async () => {
  const { repository, getStoredOperation } = createRepository();

  const result = await repository.saveResourceIds(
    validArguments({
      identityId: 'identity-123',
      tenantId: 'tenant-123',
    })
  );

  assert.equal(result.identityId, 'identity-123');
  assert.equal(result.tenantId, 'tenant-123');

  const stored = getStoredOperation();

  assert.equal(stored.identityId, 'identity-123');
  assert.equal(stored.tenantId, 'tenant-123');
});

test('allows retrying with the same identity ID', async () => {
  const { repository } = createRepository(
    createOperation({ identityId: 'identity-123' })
  );

  const result = await repository.saveResourceIds(
    validArguments({ identityId: 'identity-123' })
  );

  assert.equal(result.identityId, 'identity-123');
});

test('allows retrying with the same tenant ID', async () => {
  const { repository } = createRepository(
    createOperation({ tenantId: 'tenant-123' })
  );

  const result = await repository.saveResourceIds(
    validArguments({ tenantId: 'tenant-123' })
  );

  assert.equal(result.tenantId, 'tenant-123');
});

test('rejects replacing an existing identity ID', async () => {
  const { repository, getStoredOperation } = createRepository(
    createOperation({ identityId: 'identity-original' })
  );

  const result = await repository.saveResourceIds(
    validArguments({ identityId: 'identity-different' })
  );

  assert.equal(result, null);
  assert.equal(
    getStoredOperation().identityId,
    'identity-original'
  );
});

test('rejects replacing an existing tenant ID', async () => {
  const { repository, getStoredOperation } = createRepository(
    createOperation({ tenantId: 'tenant-original' })
  );

  const result = await repository.saveResourceIds(
    validArguments({ tenantId: 'tenant-different' })
  );

  assert.equal(result, null);
  assert.equal(
    getStoredOperation().tenantId,
    'tenant-original'
  );
});

test('rejects saving IDs with an expired lease', async () => {
  const { repository, getStoredOperation } = createRepository(
    createOperation({
      leaseExpiresAt: new Date(NOW.getTime()),
    })
  );

  const result = await repository.saveResourceIds(
    validArguments({ identityId: 'identity-123' })
  );

  assert.equal(result, null);
  assert.equal(getStoredOperation().identityId, undefined);
});

test('rejects saving IDs with the wrong lease owner', async () => {
  const { repository } = createRepository();

  const result = await repository.saveResourceIds(
    validArguments({
      identityId: 'identity-123',
      leaseOwner: 'another-worker',
    })
  );

  assert.equal(result, null);
});

test('rejects saving IDs with the wrong lease token', async () => {
  const { repository } = createRepository();

  const result = await repository.saveResourceIds(
    validArguments({
      identityId: 'identity-123',
      leaseToken: 'stale-token',
    })
  );

  assert.equal(result, null);
});

test('rejects saving IDs after operation completion', async () => {
  const { repository, getStoredOperation } = createRepository(
    createOperation({ status: 'completed' })
  );

  const result = await repository.saveResourceIds(
    validArguments({ identityId: 'identity-123' })
  );

  assert.equal(result, null);
  assert.equal(getStoredOperation().identityId, undefined);
});

test('rejects calls without any resource ID', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.saveResourceIds(validArguments()),
    {
      name: 'TypeError',
      message: 'At least one resource ID must be provided',
    }
  );
});

test('rejects an invalid identity ID', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.saveResourceIds(
      validArguments({ identityId: 'invalid identity id' })
    ),
    {
      name: 'TypeError',
      message: 'A valid identity ID is required',
    }
  );
});

test('rejects an invalid tenant ID', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.saveResourceIds(
      validArguments({ tenantId: 'invalid tenant id' })
    ),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});

test('does not expose lease tokens through generic lookups', async () => {
  const { repository } = createRepository();

  const result = await repository.saveResourceIds(
    validArguments({ identityId: 'identity-123' })
  );

  assert.equal(result.leaseToken, LEASE_TOKEN);

  const lookup = await repository.findByOperationId({
    operationId: OPERATION_ID,
  });

  assert.equal(lookup.leaseToken, undefined);
});
