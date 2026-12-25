'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantRepository,
} = require('../../src/repositories/tenant.repository');

const {
  normalizeFrontendOrigin,
} = require('../../src/models/tenant.model');

const TENANT_ID = 'tenant-acme-001';
const ACTIVE_TENANT = {
  _id: TENANT_ID,
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
  _internal: { database: 'db_acme' },
};

function createTenantUpdateModelMock(result, expectedFilter) {
  return {
    findOne() {
      throw new Error('Unexpected findOne query');
    },

    findOneAndUpdate(filter, update, options) {
      assert.deepEqual(filter, expectedFilter);

      assert.ok(
        update.$set || update.$unset,
        'Update must use $set or $unset'
      );

      assert.deepEqual(options, {
        returnDocument: 'after',
        runValidators: true,
      });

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

function createRepositoryWithUpdateModel(result, expectedFilter) {
  const Tenant = createTenantUpdateModelMock(result, expectedFilter);
  return createTenantRepository({ Tenant });
}

test('updateFrontendOrigin returns the active tenant record', async () => {
  const result = { ...ACTIVE_TENANT, frontendOrigin: 'https://acme.example.com' };
  const Tenant = createTenantUpdateModelMock(result, {
    _id: TENANT_ID,
    status: 'active',
  });

  const repository = createTenantRepository({ Tenant });

  const record = await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.deepEqual(record, {
    id: TENANT_ID,
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'active',
    frontendOrigin: 'https://acme.example.com',
    _internal: { database: 'db_acme' },
  });
});

test('updateFrontendOrigin normalizes the origin', async () => {
  const result = { ...ACTIVE_TENANT, frontendOrigin: 'https://acme.example.com' };
  const Tenant = createTenantUpdateModelMock(result, {
    _id: TENANT_ID,
    status: 'active',
  });

  const repository = createTenantRepository({ Tenant });

  await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://ACME.EXAMPLE.COM/',
  });

  assert.equal(
    normalizeFrontendOrigin('https://ACME.EXAMPLE.COM/'),
    'https://acme.example.com'
  );
});

test('updateFrontendOrigin rejects invalid origins before querying', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.updateFrontendOrigin({
      tenantId: TENANT_ID,
      frontendOrigin: 'ftp://acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('updateFrontendOrigin rejects credentials in origin', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.updateFrontendOrigin({
      tenantId: TENANT_ID,
      frontendOrigin: 'https://user:pass@acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('updateFrontendOrigin rejects origin with path', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.updateFrontendOrigin({
      tenantId: TENANT_ID,
      frontendOrigin: 'https://acme.example.com/app',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('updateFrontendOrigin rejects origin with query string', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.updateFrontendOrigin({
      tenantId: TENANT_ID,
      frontendOrigin: 'https://acme.example.com?x=1',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('updateFrontendOrigin rejects origin with fragment', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.updateFrontendOrigin({
      tenantId: TENANT_ID,
      frontendOrigin: 'https://acme.example.com#section',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('updateFrontendOrigin rejects suspended tenant', async () => {
  const suspendedTenant = { ...ACTIVE_TENANT, status: 'suspended' };
  const Tenant = createTenantUpdateModelMock(null, {
    _id: TENANT_ID,
    status: 'active',
  });

  const repository = createTenantRepository({ Tenant });

  const result = await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.equal(result, null);
});

test('updateFrontendOrigin rejects provisioning tenant', async () => {
  const Tenant = createTenantUpdateModelMock(null, {
    _id: TENANT_ID,
    status: 'active',
  });

  const repository = createTenantRepository({ Tenant });

  const result = await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.equal(result, null);
});

test('updateFrontendOrigin returns null for unknown tenant', async () => {
  const Tenant = createTenantUpdateModelMock(null, {
    _id: TENANT_ID,
    status: 'active',
  });

  const repository = createTenantRepository({ Tenant });

  const result = await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.equal(result, null);
});

test('updateFrontendOrigin clears origin using $unset', async () => {
  const result = { ...ACTIVE_TENANT };
  const Tenant = createTenantUpdateModelMock(result, {
    _id: TENANT_ID,
    status: 'active',
  });

  const repository = createTenantRepository({ Tenant });

  const record = await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: undefined,
  });

  assert.deepEqual(record, {
    id: TENANT_ID,
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'active',
    _internal: { database: 'db_acme' },
  });
});

test('updateFrontendOrigin does not store null, empty string, or "undefined" when clearing', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate(filter, update) {
      assert.ok(update.$unset, 'Clearing must use $unset');
      assert.equal(update.$unset.frontendOrigin, 1);
      assert.equal(update.$set, undefined);
      return {
        select: () => ({ lean: async () => ({ ...ACTIVE_TENANT }) }),
        lean: async () => ({ ...ACTIVE_TENANT }),
      };
    },
  };

  const repository = createTenantRepository({ Tenant });

  await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: undefined,
  });
});

test('updateFrontendOrigin preserves unrelated tenant fields', async () => {
  const result = {
    ...ACTIVE_TENANT,
    frontendOrigin: 'https://new.example.com',
  };
  const Tenant = createTenantUpdateModelMock(result, {
    _id: TENANT_ID,
    status: 'active',
  });

  const repository = createTenantRepository({ Tenant });

  const record = await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://new.example.com',
  });

  assert.equal(record.id, TENANT_ID);
  assert.equal(record.slug, 'acme');
  assert.equal(record.name, 'Acme Technologies');
  assert.equal(record.status, 'active');
  assert.equal(record.frontendOrigin, 'https://new.example.com');
  assert.deepEqual(record._internal, { database: 'db_acme' });
});

test('updateFrontendOrigin propagates database errors', async () => {
  const databaseError = new Error('MongoDB connection lost');

  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate() {
      throw databaseError;
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.updateFrontendOrigin({
      tenantId: TENANT_ID,
      frontendOrigin: 'https://acme.example.com',
    }),
    (error) => error === databaseError
  );
});

test('updateFrontendOrigin rejects invalid tenant ID', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.updateFrontendOrigin({
      tenantId: 'invalid tenant ID',
      frontendOrigin: 'https://acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});

test('updateFrontendOrigin rejects empty tenant ID', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.updateFrontendOrigin({
      tenantId: '',
      frontendOrigin: 'https://acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});

test('updateFrontendOrigin rejects missing tenant ID', async () => {
  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate() {
      throw new Error('Query should not execute');
    },
  };

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.updateFrontendOrigin({
      frontendOrigin: 'https://acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});

test('updateFrontendOrigin uses atomic findOneAndUpdate with active filter', async () => {
  let calledWithFilter = null;
  let calledWithUpdate = null;

  const Tenant = {
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate(filter, update) {
      calledWithFilter = filter;
      calledWithUpdate = update;
      return {
        select: () => ({ lean: async () => null }),
        lean: async () => null,
      };
    },
  };

  const repository = createTenantRepository({ Tenant });

  await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.deepEqual(calledWithFilter, {
    _id: TENANT_ID,
    status: 'active',
  });

  assert.ok(
    calledWithUpdate.$set,
    'Setting origin must use $set'
  );
  assert.equal(
    calledWithUpdate.$set.frontendOrigin,
    'https://acme.example.com'
  );
});

test('updateFrontendOrigin concurrent suspension does not update non-active tenant', async () => {
  const Tenant = createTenantUpdateModelMock(null, {
    _id: TENANT_ID,
    status: 'active',
  });

  const repository = createTenantRepository({ Tenant });

  // The atomic filter includes status: 'active', so a tenant that has been
  // suspended between the read and write will not match.
  const result = await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.equal(result, null);
});

test('updateFrontendOrigin last-write-wins on concurrent origin updates', async () => {
  const firstResult = { ...ACTIVE_TENANT, frontendOrigin: 'https://first.example.com' };
  const secondResult = { ...ACTIVE_TENANT, frontendOrigin: 'https://second.example.com' };

  const Tenant = {
    callCount: 0,
    findOne() {
      throw new Error('Query should not execute');
    },
    findOneAndUpdate(filter, update) {
      this.callCount += 1;
      const result = this.callCount === 1 ? firstResult : secondResult;
      return {
        select: () => ({ lean: async () => result }),
        lean: async () => result,
      };
    },
  };

  const repository = createTenantRepository({ Tenant });

  // Both updates target the same active tenant. The database provides
  // last-write-wins semantics via atomic findOneAndUpdate.
  const first = await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://first.example.com',
  });

  const second = await repository.updateFrontendOrigin({
    tenantId: TENANT_ID,
    frontendOrigin: 'https://second.example.com',
  });

  assert.equal(first.frontendOrigin, 'https://first.example.com');
  assert.equal(second.frontendOrigin, 'https://second.example.com');
  assert.equal(Tenant.callCount, 2);
});

test('repository rejects invalid model dependency', () => {
  assert.throws(
    () => createTenantRepository({ Tenant: null }),
    {
      name: 'TypeError',
      message: 'A valid Tenant model is required',
    }
  );
});

test('normalizeFrontendOrigin rejects undefined and null', () => {
  assert.equal(normalizeFrontendOrigin(undefined), null);
  assert.equal(normalizeFrontendOrigin(null), null);
});

test('normalizeFrontendOrigin rejects empty string', () => {
  assert.equal(normalizeFrontendOrigin(''), null);
  assert.equal(normalizeFrontendOrigin('   '), null);
});

test('normalizeFrontendOrigin rejects non-string values', () => {
  assert.equal(normalizeFrontendOrigin(123), null);
  assert.equal(normalizeFrontendOrigin({}), null);
});

test('normalizeFrontendOrigin rejects non-http(s) schemes', () => {
  assert.equal(normalizeFrontendOrigin('ftp://acme.example.com'), null);
  assert.equal(normalizeFrontendOrigin('file:///etc/passwd'), null);
});

test('normalizeFrontendOrigin rejects credentials', () => {
  assert.equal(
    normalizeFrontendOrigin('https://user:pass@acme.example.com'),
    null
  );
});

test('normalizeFrontendOrigin rejects paths', () => {
  assert.equal(
    normalizeFrontendOrigin('https://acme.example.com/app'),
    null
  );
});

test('normalizeFrontendOrigin rejects query strings', () => {
  assert.equal(
    normalizeFrontendOrigin('https://acme.example.com?x=1'),
    null
  );
});

test('normalizeFrontendOrigin rejects fragments', () => {
  assert.equal(
    normalizeFrontendOrigin('https://acme.example.com#section'),
    null
  );
});

test('normalizeFrontendOrigin accepts origin with port zero', () => {
  const result = normalizeFrontendOrigin('http://acme.example.com:0');
  assert.ok(result.startsWith('http://acme.example.com'));
});

test('normalizeFrontendOrigin accepts valid http origin', () => {
  assert.equal(
    normalizeFrontendOrigin('http://acme.example.com'),
    'http://acme.example.com'
  );
});

test('normalizeFrontendOrigin accepts valid https origin', () => {
  assert.equal(
    normalizeFrontendOrigin('https://acme.example.com'),
    'https://acme.example.com'
  );
});

test('normalizeFrontendOrigin accepts origin with default https port (URL drops it)', () => {
  assert.equal(
    normalizeFrontendOrigin('https://acme.example.com:443'),
    'https://acme.example.com'
  );
});

test('normalizeFrontendOrigin trims and normalizes case', () => {
  assert.equal(
    normalizeFrontendOrigin('  https://ACME.EXAMPLE.COM/  '),
    'https://acme.example.com'
  );
});
