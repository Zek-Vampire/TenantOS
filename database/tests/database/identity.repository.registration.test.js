'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createIdentityRepository,
} = require('../../src/repositories/identity.repository');

function createIdentityModelMock() {
  const records = new Map();
  let nextId = 1;

  const Identity = {
    async create(data) {
      const duplicateEmail = [...records.values()].some(
        record => record.email === data.email
      );

      const duplicateOperationId =
        typeof data.registrationOperationId === 'string' &&
        [...records.values()].some(
          record =>
            record.registrationOperationId ===
            data.registrationOperationId
        );

      if (duplicateEmail || duplicateOperationId) {
        const error = new Error('Duplicate key');
        error.code = 11000;
        throw error;
      }

      const identity = {
        _id: String(nextId++),
        ...data,
      };

      records.set(identity._id, identity);

      return identity;
    },

    findOne(filter) {
      let includePasswordHash = false;

      const query = {
        select(value) {
          includePasswordHash = value === '+passwordHash';
          return query;
        },

        async lean() {
          const identity = [...records.values()].find(record =>
            Object.entries(filter).every(
              ([key, value]) => record[key] === value
            )
          );

          if (!identity) {
            return null;
          }

          const result = { ...identity };

          if (!includePasswordHash) {
            delete result.passwordHash;
          }

          return result;
        },
      };

      return query;
    },

    findById(id) {
      return {
        async lean() {
          const identity = records.get(String(id));

          if (!identity) {
            return null;
          }

          const result = { ...identity };
          delete result.passwordHash;

          return result;
        },
      };
    },
  };

  return Identity;
}

const validRegistration = {
  operationId: 'registration-operation-001',
  email: 'person@example.com',
  name: 'Alex',
  passwordHash: 'hashed-password',
};

test('creates an identity associated with a registration operation', async () => {
  const Identity = createIdentityModelMock();
  const repository = createIdentityRepository({ Identity });

  const result = await repository.createForRegistration(
    validRegistration
  );

  assert.deepEqual(result, {
    id: '1',
    email: 'person@example.com',
    name: 'Alex',
    status: 'active',
  });

  assert.equal(Object.hasOwn(result, 'passwordHash'), false);
});

test('finds an identity by registration operation ID', async () => {
  const Identity = createIdentityModelMock();
  const repository = createIdentityRepository({ Identity });

  await repository.createForRegistration(validRegistration);

  const result = await repository.findByRegistrationOperationId({
    operationId: validRegistration.operationId,
  });

  assert.deepEqual(result, {
    id: '1',
    email: 'person@example.com',
    name: 'Alex',
    status: 'active',
  });

  assert.equal(Object.hasOwn(result, 'passwordHash'), false);
});

test('returns null when registration operation ID does not exist', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  const result = await repository.findByRegistrationOperationId({
    operationId: 'missing-operation',
  });

  assert.equal(result, null);
});

test('reuses the identity when the same registration operation is retried', async () => {
  const Identity = createIdentityModelMock();
  const repository = createIdentityRepository({ Identity });

  const first = await repository.createForRegistration(
    validRegistration
  );

  const retry = await repository.createForRegistration(
    validRegistration
  );

  assert.deepEqual(retry, first);
  assert.equal(retry.id, '1');
});

test('rejects an operation ID associated with different identity details', async () => {
  const Identity = createIdentityModelMock();
  const repository = createIdentityRepository({ Identity });

  await repository.createForRegistration(validRegistration);

  await assert.rejects(
    repository.createForRegistration({
      ...validRegistration,
      email: 'different@example.com',
      name: 'Different Person',
    }),
    error => error.code === 'REGISTRATION_OPERATION_CONFLICT'
  );
});

test('does not reuse an identity created by another registration operation', async () => {
  const Identity = createIdentityModelMock();
  const repository = createIdentityRepository({ Identity });

  await repository.createForRegistration(validRegistration);

  await assert.rejects(
    repository.createForRegistration({
      ...validRegistration,
      operationId: 'registration-operation-002',
    }),
    error => error.code === 'DUPLICATE'
  );
});

test('normalizes email when creating an identity for registration', async () => {
  const Identity = createIdentityModelMock();
  const repository = createIdentityRepository({ Identity });

  const result = await repository.createForRegistration({
    ...validRegistration,
    email: '  PERSON@EXAMPLE.COM  ',
    name: '  Alex  ',
  });

  assert.equal(result.email, 'person@example.com');
  assert.equal(result.name, 'Alex');
});

test('rejects a missing registration operation ID', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  await assert.rejects(
    repository.createForRegistration({
      email: 'person@example.com',
      name: 'Alex',
      passwordHash: 'hashed-password',
    }),
    /registration operation ID/i
  );
});

test('rejects an invalid registration operation ID', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  await assert.rejects(
    repository.findByRegistrationOperationId({
      operationId: '   ',
    }),
    /registration operation ID/i
  );
});

test('rejects invalid identity data for registration', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  await assert.rejects(
    repository.createForRegistration({
      ...validRegistration,
      passwordHash: '',
    }),
    /password hash/i
  );
});