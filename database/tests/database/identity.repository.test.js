'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createIdentityRepository,
} = require('../../src/repositories/identity.repository');

function createIdentityModelMock() {
  const records = new Map();

  const Identity = {
    async create(data) {
      if (records.has(data.email)) {
        const error = new Error('Duplicate key');
        error.code = 11000;
        throw error;
      }

      const identity = {
        _id: String(records.size + 1),
        ...data,
      };

      records.set(data.email, identity);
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
          const identity = records.get(filter.email);

          if (!identity) return null;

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
          const identity = [...records.values()].find(
            record => record._id === id
          );

          if (!identity) return null;

          const result = { ...identity };
          delete result.passwordHash;
          return result;
        },
      };
    },
  };

  return Identity;
}

test('creates an identity with a normalized email', async () => {
  const Identity = createIdentityModelMock();
  const repository = createIdentityRepository({ Identity });

  const result = await repository.create({
    email: '  PERSON@Example.COM ',
    name: '  Alex ',
    passwordHash: 'hashed-password',
  });

  assert.deepEqual(result, {
    id: '1',
    email: 'person@example.com',
    name: 'Alex',
    status: 'active',
  });

  assert.equal(Object.hasOwn(result, 'passwordHash'), false);
});

test('finds an identity by normalized email and includes password hash', async () => {
  const Identity = createIdentityModelMock();
  const repository = createIdentityRepository({ Identity });

  await repository.create({
    email: 'person@example.com',
    name: 'Alex',
    passwordHash: 'hashed-password',
  });

  const result = await repository.findByEmail({
    email: ' PERSON@EXAMPLE.COM ',
  });

  assert.equal(result.id, '1');
  assert.equal(result.email, 'person@example.com');
  assert.equal(result.passwordHash, 'hashed-password');
});

test('returns null when email does not exist', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  const result = await repository.findByEmail({
    email: 'missing@example.com',
  });

  assert.equal(result, null);
});

test('finds an identity by ID without exposing password hash', async () => {
  const Identity = createIdentityModelMock();
  const repository = createIdentityRepository({ Identity });

  await repository.create({
    email: 'person@example.com',
    name: 'Alex',
    passwordHash: 'hashed-password',
  });

  const result = await repository.findById({
    userId: '1',
  });

  assert.equal(result.id, '1');
  assert.equal(result.email, 'person@example.com');
  assert.equal(Object.hasOwn(result, 'passwordHash'), false);
});

test('returns null when ID does not exist', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  const result = await repository.findById({
    userId: 'missing',
  });

  assert.equal(result, null);
});

test('maps duplicate email errors to DUPLICATE', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  const input = {
    email: 'person@example.com',
    name: 'Alex',
    passwordHash: 'hashed-password',
  };

  await repository.create(input);

  await assert.rejects(
    repository.create(input),
    error => error.code === 'DUPLICATE'
  );
});

test('rejects invalid email addresses', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  await assert.rejects(
    repository.findByEmail({ email: 'invalid-email' }),
    { name: 'TypeError' }
  );
});

test('rejects invalid identity IDs', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  await assert.rejects(
    repository.findById({ userId: 'invalid id' }),
    { name: 'TypeError' }
  );
});

test('rejects invalid identity creation data', async () => {
  const repository = createIdentityRepository({
    Identity: createIdentityModelMock(),
  });

  await assert.rejects(
    repository.create({
      email: 'person@example.com',
      name: '   ',
      passwordHash: 'hashed-password',
    }),
    { name: 'TypeError' }
  );

  await assert.rejects(
    repository.create({
      email: 'person@example.com',
      name: 'Alex',
      passwordHash: '',
    }),
    { name: 'TypeError' }
  );
});

test('rejects a missing Identity model', () => {
  assert.throws(
    () => createIdentityRepository(),
    {
      name: 'TypeError',
      message: 'A valid Identity model is required',
    }
  );
});
