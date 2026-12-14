'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantRepository,
} = require('../../src/repositories/tenant.repository');

function createTenantModelMock(result) {
  return {
    findOne(query) {
      assert.deepEqual(query, { slug: 'acme-corp' });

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

// Counts queries so a test can prove that invalid input never reaches MongoDB.
function createCountingTenantModelMock() {
  const calls = { findOne: 0 };

  return {
    calls,
    model: {
      findOne() {
        calls.findOne += 1;
        throw new Error('Tenant.findOne must not be called for invalid input');
      },
    },
  };
}

test('repository creation with a valid Tenant model', () => {
  const repository = createTenantRepository({ Tenant: createTenantModelMock(null) });

  assert.equal(typeof repository.findBySlug, 'function');
});

test('findBySlug returns a tenant with normalized id and private database', async () => {
  const Tenant = createTenantModelMock({
    _id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
    _internal: {
      database: 'db_acme',
    },
  });

  const repository = createTenantRepository({ Tenant });
  const result = await repository.findBySlug('acme-corp');

  assert.deepEqual(result, {
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
    _internal: {
      database: 'db_acme',
    },
  });
});

test('findBySlug returns null when tenant does not exist', async () => {
  const Tenant = createTenantModelMock(null);
  const repository = createTenantRepository({ Tenant });

  const result = await repository.findBySlug('acme-corp');

  assert.equal(result, null);
});

test('findBySlug returns the four public tenant fields only when no internal database exists', async () => {
  const Tenant = createTenantModelMock({
    _id: 'tenant-ghouls-002',
    slug: 'acme-corp',
    name: 'Ghouls',
    status: 'suspended',
  });

  const repository = createTenantRepository({ Tenant });
  const result = await repository.findBySlug('acme-corp');

  assert.deepEqual(Object.keys(result).sort(), ['id', 'name', 'slug', 'status']);
  assert.equal(result.id, 'tenant-ghouls-002');
  assert.equal(result.status, 'suspended');
  assert.equal(Object.prototype.hasOwnProperty.call(result, '_internal'), false);
});

test('findBySlug propagates a database query failure', async () => {
  const Tenant = {
    findOne() {
      return {
        select() {
          return this;
        },
        lean() {
          return Promise.reject(new Error('connection lost'));
        },
      };
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(() => repository.findBySlug('acme-corp'), {
    name: 'Error',
    message: 'connection lost',
  });
});

test('findBySlug rejects a non-string slug without querying the database', async () => {
  const { model, calls } = createCountingTenantModelMock();
  const repository = createTenantRepository({ Tenant: model });

  for (const input of [null, undefined, 42, { $ne: null }, ['acme-corp'], true]) {
    const result = await repository.findBySlug(input);
    assert.equal(result, null);
  }

  assert.equal(calls.findOne, 0);
});

test('findBySlug rejects an invalid slug string without querying the database', async () => {
  const { model, calls } = createCountingTenantModelMock();
  const repository = createTenantRepository({ Tenant: model });

  const invalid = ['', 'ACME', ' acme', 'acme ', '-acme', 'acme-', 'acme.corp', 'acme_corp', 'a'.repeat(64)];

  for (const input of invalid) {
    const result = await repository.findBySlug(input);
    assert.equal(result, null);
  }

  assert.equal(calls.findOne, 0);
});

test('repository rejects an invalid model dependency', () => {
  assert.throws(
    () => createTenantRepository({ Tenant: null }),
    {
      name: 'TypeError',
      message: 'A valid Tenant model is required',
    }
  );
});
