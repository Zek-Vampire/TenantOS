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

function createTenantIdModelMock(result) {
  return {
    findOne(query) {
      assert.deepEqual(query, { _id: 'tenant-acme-001' });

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

test('findBySlug rejects an invalid tenant slug', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findBySlug('Invalid_Slug'),
    {
      name: 'TypeError',
      message: 'A valid tenant slug is required',
    }
  );
});

test('findBySlug rejects an empty tenant slug', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findBySlug(''),
    {
      name: 'TypeError',
      message: 'A valid tenant slug is required',
    }
  );
});

test('findBySlug returns null when tenant does not exist', async () => {
  const Tenant = createTenantModelMock(null);
  const repository = createTenantRepository({ Tenant });

  const result = await repository.findBySlug('acme-corp');

  assert.equal(result, null);
});

test('findBySlug propagates database query errors unchanged', async () => {
  const databaseError = new Error('MongoDB connection lost');

  const Tenant = {
    findOne(query) {
      assert.deepEqual(query, { slug: 'acme-corp' });

      return {
        select(fields) {
          assert.equal(fields, '+_internal.database');
          return this;
        },
        lean() {
          return Promise.reject(databaseError);
        },
      };
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findBySlug('acme-corp'),
    (error) => error === databaseError
  );
});

test('findById returns the trusted tenant assignment', async () => {
  const Tenant = createTenantIdModelMock({
    _id: 'tenant-acme-001',
    status: 'active',
    _internal: {
      database: 'db_acme',
    },
  });

  const repository = createTenantRepository({ Tenant });
  const result = await repository.findById({
    tenantId: 'tenant-acme-001',
  });

  assert.deepEqual(result, {
    id: 'tenant-acme-001',
    status: 'active',
    _internal: {
      database: 'db_acme',
    },
  });
});

test('findById returns null when tenant does not exist', async () => {
  const Tenant = createTenantIdModelMock(null);
  const repository = createTenantRepository({ Tenant });

  const result = await repository.findById({
    tenantId: 'tenant-acme-001',
  });

  assert.equal(result, null);
});

test('findById rejects an invalid tenant ID', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findById({ tenantId: 'invalid tenant ID' }),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});

test('findById propagates database query errors unchanged', async () => {
  const databaseError = new Error('MongoDB connection lost');

  const Tenant = {
    findOne(query) {
      assert.deepEqual(query, { _id: 'tenant-acme-001' });

      return {
        select(fields) {
          assert.equal(fields, '+_internal.database');
          return this;
        },
        lean() {
          return Promise.reject(databaseError);
        },
      };
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findById({ tenantId: 'tenant-acme-001' }),
    (error) => error === databaseError
  );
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
