
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createMembershipRepository,
} = require('../../src/repositories/membership.repository');

function createFakeMembershipModel() {
  const calls = {
    findOne: [],
    create: [],
  };

  const membership = {
    userId: 'identity-123',
    role: 'member',
    status: 'active',
  };

  const Membership = {
    findOne(filter) {
      calls.findOne.push(filter);

      return {
        lean: async () => membership,
      };
    },

    async create(data) {
      calls.create.push(data);

      return {
        ...data,
      };
    },
  };

  return { Membership, calls, membership };
}

test('findByUserId returns a tenant-scoped membership', async () => {
  const { Membership, calls } = createFakeMembershipModel();

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  const result = await repository.findByUserId({
    tenantId: 'tenant-a',
    userId: 'identity-123',
  });

  assert.deepEqual(result, {
    tenantId: 'tenant-a',
    userId: 'identity-123',
    role: 'member',
    status: 'active',
  });

  assert.deepEqual(calls.findOne, [
    { userId: 'identity-123' },
  ]);
});

test('findByUserId returns null when membership does not exist', async () => {
  const { Membership } = createFakeMembershipModel();

  Membership.findOne = () => ({
    lean: async () => null,
  });

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  const result = await repository.findByUserId({
    tenantId: 'tenant-a',
    userId: 'identity-123',
  });

  assert.equal(result, null);
});

test('findByUserId rejects a malformed stored user ID', async () => {
  const { Membership, membership } = createFakeMembershipModel();
  membership.userId = '';

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findByUserId({
      tenantId: 'tenant-a',
      userId: 'identity-123',
    }),
    (error) =>
      error.code === 'INVALID_MEMBERSHIP_RECORD' &&
      error.cause instanceof TypeError
  );
});

test('findByUserId rejects a malformed stored role', async () => {
  const { Membership, membership } = createFakeMembershipModel();
  membership.role = '   ';

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findByUserId({
      tenantId: 'tenant-a',
      userId: 'identity-123',
    }),
    (error) =>
      error.code === 'INVALID_MEMBERSHIP_RECORD' &&
      error.cause instanceof TypeError
  );
});

test('findByUserId rejects an unsupported stored status', async () => {
  const { Membership, membership } = createFakeMembershipModel();
  membership.status = 'pending';

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findByUserId({
      tenantId: 'tenant-a',
      userId: 'identity-123',
    }),
    (error) =>
      error.code === 'INVALID_MEMBERSHIP_RECORD' &&
      error.cause instanceof TypeError
  );
});

test('create stores an active membership', async () => {
  const { Membership, calls } = createFakeMembershipModel();

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  const result = await repository.create({
    tenantId: 'tenant-a',
    userId: 'identity-123',
    role: 'member',
  });

  assert.deepEqual(calls.create, [
    {
      userId: 'identity-123',
      role: 'member',
      status: 'active',
    },
  ]);

  assert.deepEqual(result, {
    tenantId: 'tenant-a',
    userId: 'identity-123',
    role: 'member',
    status: 'active',
  });
});

test('create trims the membership role', async () => {
  const { Membership, calls } = createFakeMembershipModel();

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await repository.create({
    tenantId: 'tenant-a',
    userId: 'identity-123',
    role: ' member ',
  });

  assert.equal(calls.create[0].role, 'member');
});

test('create rejects a malformed returned membership record', async () => {
  const { Membership } = createFakeMembershipModel();

  Membership.create = async (data) => ({
    ...data,
    status: 'pending',
  });

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.create({
      tenantId: 'tenant-a',
      userId: 'identity-123',
      role: 'member',
    }),
    (error) =>
      error.code === 'INVALID_MEMBERSHIP_RECORD' &&
      error.cause instanceof TypeError
  );
});

test('maps duplicate membership errors to DUPLICATE', async () => {
  const { Membership } = createFakeMembershipModel();

  Membership.create = async () => {
    const error = new Error('Duplicate key');
    error.code = 11000;
    throw error;
  };

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.create({
      tenantId: 'tenant-a',
      userId: 'identity-123',
      role: 'member',
    }),
    (error) => error.code === 'DUPLICATE'
  );
});

test('rejects a mismatched tenant ID', async () => {
  const { Membership, calls } = createFakeMembershipModel();

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findByUserId({
      tenantId: 'tenant-b',
      userId: 'identity-123',
    }),
    /Tenant scope mismatch/
  );

  await assert.rejects(
    repository.create({
      tenantId: 'tenant-b',
      userId: 'identity-123',
      role: 'member',
    }),
    /Tenant scope mismatch/
  );

  assert.equal(calls.findOne.length, 0);
  assert.equal(calls.create.length, 0);
});

test('rejects missing tenant ID', async () => {
  const { Membership } = createFakeMembershipModel();

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findByUserId({
      userId: 'identity-123',
    }),
    /Tenant scope mismatch/
  );
});

test('rejects invalid user IDs', async () => {
  const { Membership } = createFakeMembershipModel();

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findByUserId({
      tenantId: 'tenant-a',
      userId: '',
    }),
    /valid user ID/
  );
});

test('rejects invalid roles', async () => {
  const { Membership, calls } = createFakeMembershipModel();

  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.create({
      tenantId: 'tenant-a',
      userId: 'identity-123',
      role: '   ',
    }),
    /valid membership role/
  );

  assert.equal(calls.create.length, 0);
});

test('requires a valid Membership model', () => {
  assert.throws(
    () => createMembershipRepository({
      tenantId: 'tenant-a',
    }),
    /valid Membership model/
  );
});

test('requires a trusted tenant ID', () => {
  const { Membership } = createFakeMembershipModel();

  assert.throws(
    () => createMembershipRepository({ Membership }),
    /trusted tenant ID/
  );
});
