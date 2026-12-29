'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createMembershipRepository,
} = require('../../src/repositories/membership.repository');

function createFakeMembershipModel({
  members = [{ userId: 'identity-123', role: 'member', status: 'active' }],
} = {}) {
  const calls = {
    findOne: [],
    create: [],
    findOneAndUpdate: [],
    deleteOne: [],
    find: [],
    sort: [],
    countDocuments: [],
  };
  const rows = members.map((member) => ({ ...member }));
  const matches = (row, filter) =>
    Object.entries(filter).every(([key, value]) => row[key] === value);

  const Membership = {
    findOne(filter) {
      calls.findOne.push(filter);
      const row = rows.find((item) => matches(item, filter)) ?? null;

      return {
        lean: async () => (row ? { ...row } : null),
      };
    },

    find(filter = {}) {
      calls.find.push(filter);
      const selected = rows.filter((row) => matches(row, filter));

      // Real Mongoose Query objects are thenable and have no toArray().
      return {
        sortSpec: null,
        sort(spec) {
          calls.sort.push(spec);
          this.sortSpec = spec;
          return this;
        },
        then(resolve, reject) {
          const copy = selected.map((row) => ({ ...row }));
          if (this.sortSpec) {
            const [[key, direction]] = Object.entries(this.sortSpec);
            copy.sort((left, right) =>
              String(left[key]).localeCompare(String(right[key])) * direction);
          }
          return Promise.resolve(copy).then(resolve, reject);
        },
      };
    },

    async countDocuments(filter) {
      calls.countDocuments.push(filter);
      return rows.filter((row) => matches(row, filter)).length;
    },

    async create(data) {
      calls.create.push(data);
      const row = { ...data };
      rows.push(row);
      return { ...row };
    },

    async findOneAndUpdate(filter, update, options) {
      calls.findOneAndUpdate.push({ filter, update, options });
      const row = rows.find((item) => matches(item, filter));
      if (!row) return null;

      Object.assign(row, update.$set);
      return { ...row };
    },

    async deleteOne(filter) {
      calls.deleteOne.push(filter);
      const index = rows.findIndex((item) => matches(item, filter));
      if (index < 0) return { deletedCount: 0 };
      rows.splice(index, 1);
      return { deletedCount: 1 };
    },
  };

  return { Membership, calls, rows, membership: rows[0] };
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
  Membership.findOne = () => ({ lean: async () => ({ ...membership }) });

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
  Membership.findOne = () => ({ lean: async () => ({ ...membership }) });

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
  Membership.findOne = () => ({ lean: async () => ({ ...membership }) });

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

test('direct repository does not expose supported lifecycle mutation methods', () => {
  const { Membership } = createFakeMembershipModel();
  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  for (const method of ['updateRole', 'updateStatus', 'remove']) {
    assert.equal(Object.hasOwn(repository, method), false);
  }
});

test('findMembersByTenant returns ALL memberships (active and suspended) sorted by userId', async () => {
  const { Membership, calls } = createFakeMembershipModel({
    members: [
      { userId: 'suspended-user', role: 'member', status: 'suspended' },
      { userId: 'active-user', role: 'member', status: 'active' },
    ],
  });
  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  const result = await repository.findMembersByTenant({
    tenantId: 'tenant-a',
  });

  assert.deepEqual(calls.find, [{}]);
  assert.deepEqual(calls.sort, [{ userId: 1 }]);
  assert.deepEqual(result, [
    {
      tenantId: 'tenant-a',
      userId: 'active-user',
      role: 'member',
      status: 'active',
    },
    {
      tenantId: 'tenant-a',
      userId: 'suspended-user',
      role: 'member',
      status: 'suspended',
    },
  ]);
});

test('findActiveMembersByTenant excludes suspended memberships and sorts by userId', async () => {
  const { Membership, calls } = createFakeMembershipModel({
    members: [
      { userId: 'suspended-user', role: 'member', status: 'suspended' },
      { userId: 'active-user', role: 'member', status: 'active' },
    ],
  });
  const repository = createMembershipRepository({
    Membership,
    tenantId: 'tenant-a',
  });

  const result = await repository.findActiveMembersByTenant({
    tenantId: 'tenant-a',
  });

  assert.deepEqual(calls.find, [{ status: 'active' }]);
  assert.deepEqual(calls.sort, [{ userId: 1 }]);
  assert.equal(result.length, 1);
  assert.equal(result[0].userId, 'active-user');
  assert.equal(result[0].status, 'active');
});
