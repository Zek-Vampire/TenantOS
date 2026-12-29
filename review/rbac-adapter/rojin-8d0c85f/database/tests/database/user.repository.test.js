
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createUserRepository,
} = require('../../src/repositories/user.repository');

function createFakeUserModel() {
  const calls = {
    findOne: [],
    findById: [],
    select: [],
  };

  const user = {
    _id: 'user-123',
    email: 'alice@example.com',
    name: 'Alice',
    status: 'active',
    passwordHash: 'secure-hash',
  };

  const User = {
    findOne(filter) {
      calls.findOne.push(filter);

      return {
        select(selection) {
          calls.select.push(selection);

          return {
            lean: async () => user,
          };
        },
      };
    },

    findById(id) {
      calls.findById.push(id);

      return {
        lean: async () => user,
      };
    },
  };

  return { User, calls, user };
}

test('findByEmail returns the private authentication record', async () => {
  const { User, calls } = createFakeUserModel();

  const repository = createUserRepository({
    User,
    tenantId: 'tenant-a',
  });

  const result = await repository.findByEmail({
    tenantId: 'tenant-a',
    email: ' ALICE@EXAMPLE.COM ',
  });

  assert.equal(result.id, 'user-123');
  assert.equal(result.tenantId, 'tenant-a');
  assert.equal(result.email, 'alice@example.com');
  assert.equal(result.name, 'Alice');
  assert.equal(result.status, 'active');
  assert.equal(result.passwordHash, 'secure-hash');

  assert.deepEqual(calls.findOne, [
    { email: 'alice@example.com' },
  ]);

  assert.deepEqual(calls.select, ['+passwordHash']);
});

test('findById returns identity without passwordHash', async () => {
  const { User, calls } = createFakeUserModel();

  const repository = createUserRepository({
    User,
    tenantId: 'tenant-a',
  });

  const result = await repository.findById({
    tenantId: 'tenant-a',
    userId: 'user-123',
  });

  assert.equal(result.id, 'user-123');
  assert.equal(result.tenantId, 'tenant-a');
  assert.equal(result.email, 'alice@example.com');
  assert.equal(result.name, 'Alice');

  assert.equal(
    Object.hasOwn(result, 'passwordHash'),
    false
  );

  assert.deepEqual(calls.findById, ['user-123']);
});

test('findByEmail returns null when user does not exist', async () => {
  const { User } = createFakeUserModel();

  User.findOne = () => ({
    select: () => ({
      lean: async () => null,
    }),
  });

  const repository = createUserRepository({
    User,
    tenantId: 'tenant-a',
  });

  const result = await repository.findByEmail({
    tenantId: 'tenant-a',
    email: 'missing@example.com',
  });

  assert.equal(result, null);
});

test('rejects a mismatched tenant ID', async () => {
  const { User } = createFakeUserModel();

  const repository = createUserRepository({
    User,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findByEmail({
      tenantId: 'tenant-b',
      email: 'alice@example.com',
    }),
    /Tenant scope mismatch/
  );
});

test('rejects missing tenant ID', async () => {
  const { User } = createFakeUserModel();

  const repository = createUserRepository({
    User,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findById({
      userId: 'user-123',
    }),
    /Tenant scope mismatch/
  );
});

test('rejects invalid email', async () => {
  const { User } = createFakeUserModel();

  const repository = createUserRepository({
    User,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findByEmail({
      tenantId: 'tenant-a',
      email: '   ',
    }),
    /valid email/
  );
});

test('rejects invalid user ID', async () => {
  const { User } = createFakeUserModel();

  const repository = createUserRepository({
    User,
    tenantId: 'tenant-a',
  });

  await assert.rejects(
    repository.findById({
      tenantId: 'tenant-a',
      userId: '',
    }),
    /valid user ID/
  );
});

test('requires a valid User model', () => {
  assert.throws(
    () => createUserRepository({
      tenantId: 'tenant-a',
    }),
    /valid User model/
  );
});

test('requires a trusted tenant ID', () => {
  const { User } = createFakeUserModel();

  assert.throws(
    () => createUserRepository({ User }),
    /trusted tenant ID/
  );
});
