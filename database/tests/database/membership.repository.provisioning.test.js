
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createMembershipRepository,
} = require('../../src/repositories/membership.repository');

const TENANT_ID = 'tenant-123';
const USER_ID = 'user-456';

function createMembershipRecord(data) {
  return {
    userId: data.userId,
    role: data.role,
    status: data.status,
  };
}

function createRepositoryMock(existingMembership = null) {
  let storedMembership = existingMembership
    ? { ...existingMembership }
    : null;

  const Membership = {
    async create(data) {
      if (storedMembership) {
        const error = new Error('Duplicate membership');
        error.code = 11000;
        throw error;
      }

      storedMembership = createMembershipRecord(data);
      return storedMembership;
    },

    findOne(query) {
      assert.deepEqual(query, { userId: USER_ID });

      return {
        async lean() {
          return storedMembership
            ? { ...storedMembership }
            : null;
        },
      };
    },
  };

  return {
    repository: createMembershipRepository({
      Membership,
      tenantId: TENANT_ID,
    }),
    getStoredMembership: () => storedMembership,
  };
}

test('createForProvisioning creates a new active membership', async () => {
  const { repository, getStoredMembership } =
    createRepositoryMock();

  const result = await repository.createForProvisioning({
    tenantId: TENANT_ID,
    userId: USER_ID,
    role: 'member',
  });

  assert.deepEqual(result, {
    tenantId: TENANT_ID,
    userId: USER_ID,
    role: 'member',
    status: 'active',
  });

  assert.deepEqual(getStoredMembership(), {
    userId: USER_ID,
    role: 'member',
    status: 'active',
  });
});

test('createForProvisioning reuses an identical membership on retry', async () => {
  const existingMembership = {
    userId: USER_ID,
    role: 'member',
    status: 'active',
  };

  const { repository } = createRepositoryMock(existingMembership);

  const result = await repository.createForProvisioning({
    tenantId: TENANT_ID,
    userId: USER_ID,
    role: 'member',
  });

  assert.deepEqual(result, {
    tenantId: TENANT_ID,
    userId: USER_ID,
    role: 'member',
    status: 'active',
  });
});

test('createForProvisioning rejects an existing membership with a different role', async () => {
  const { repository } = createRepositoryMock({
    userId: USER_ID,
    role: 'admin',
    status: 'active',
  });

  await assert.rejects(
    repository.createForProvisioning({
      tenantId: TENANT_ID,
      userId: USER_ID,
      role: 'member',
    }),
    (error) => {
      assert.equal(
        error.code,
        'MEMBERSHIP_PROVISIONING_CONFLICT'
      );

      return true;
    }
  );
});

test('createForProvisioning rejects an existing suspended membership', async () => {
  const { repository } = createRepositoryMock({
    userId: USER_ID,
    role: 'member',
    status: 'suspended',
  });

  await assert.rejects(
    repository.createForProvisioning({
      tenantId: TENANT_ID,
      userId: USER_ID,
      role: 'member',
    }),
    (error) => {
      assert.equal(
        error.code,
        'MEMBERSHIP_PROVISIONING_CONFLICT'
      );

      return true;
    }
  );
});

test('createForProvisioning rejects a mismatched tenant scope', async () => {
  const { repository } = createRepositoryMock();

  await assert.rejects(
    repository.createForProvisioning({
      tenantId: 'another-tenant',
      userId: USER_ID,
      role: 'member',
    }),
    /Tenant scope mismatch/
  );
});

test('createForProvisioning rejects invalid user IDs', async () => {
  const { repository } = createRepositoryMock();

  await assert.rejects(
    repository.createForProvisioning({
      tenantId: TENANT_ID,
      userId: '',
      role: 'member',
    }),
    /valid user ID/
  );
});

test('createForProvisioning rejects invalid roles', async () => {
  const { repository } = createRepositoryMock();

  await assert.rejects(
    repository.createForProvisioning({
      tenantId: TENANT_ID,
      userId: USER_ID,
      role: ' ',
    }),
    /valid membership role/
  );
});

test('createForProvisioning propagates non-duplicate database errors', async () => {
  const databaseError = new Error('Database unavailable');

  const Membership = {
    async create() {
      throw databaseError;
    },

    findOne() {
      throw new Error('Should not query after a non-duplicate error');
    },
  };

  const repository = createMembershipRepository({
    Membership,
    tenantId: TENANT_ID,
  });

  await assert.rejects(
    repository.createForProvisioning({
      tenantId: TENANT_ID,
      userId: USER_ID,
      role: 'member',
    }),
    (error) => error === databaseError
  );
});
