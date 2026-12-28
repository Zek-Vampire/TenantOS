
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantRepository,
} = require('../../src/repositories/tenant.repository');

function createTenantModelMock(
  result,
  expectedQuery = { slug: 'acme-corp' }
) {
  return {
    findOne(query) {
      assert.deepEqual(query, expectedQuery);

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

function createTenantRecord(overrides = {}) {
  return {
    _id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
    _internal: {
      database: 'db_acme',
    },
    ...overrides,
  };
}

function createTenantUpdateModelMock(
  result,
  expectedTenantId = 'tenant-acme-001'
) {
  return {
    findOne() {
      throw new Error('Unexpected findOne query');
    },

    findOneAndUpdate(filter, update, options) {
      assert.deepEqual(filter, {
        _id: expectedTenantId,
      });

      assert.deepEqual(update, {
        $set: {
          frontendOrigin: 'https://portal.acme.example',
        },
      });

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

test('findBySlug returns a tenant with normalized id and private database', async () => {
  const Tenant = createTenantModelMock(createTenantRecord());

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

test('findBySlug returns the frontend origin', async () => {
  const Tenant = createTenantModelMock(
    createTenantRecord({
      frontendOrigin: 'https://portal.acme.example',
    })
  );

  const repository = createTenantRepository({ Tenant });
  const result = await repository.findBySlug('acme-corp');

  assert.equal(
    result.frontendOrigin,
    'https://portal.acme.example'
  );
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
    error => error === databaseError
  );
});

test('findById returns the trusted tenant assignment', async () => {
  const Tenant = createTenantModelMock(
    {
      _id: 'tenant-acme-001',
      status: 'active',
      _internal: {
        database: 'db_acme',
      },
    },
    { _id: 'tenant-acme-001' }
  );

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

test('findById returns the frontend origin', async () => {
  const Tenant = createTenantModelMock(
    {
      _id: 'tenant-acme-001',
      status: 'active',
      frontendOrigin: 'https://portal.acme.example',
    },
    { _id: 'tenant-acme-001' }
  );

  const repository = createTenantRepository({ Tenant });
  const result = await repository.findById({
    tenantId: 'tenant-acme-001',
  });

  assert.equal(
    result.frontendOrigin,
    'https://portal.acme.example'
  );
});

test('findById returns null when tenant does not exist', async () => {
  const Tenant = createTenantModelMock(
    null,
    { _id: 'tenant-acme-001' }
  );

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
    repository.findById({
      tenantId: 'tenant-acme-001',
    }),
    error => error === databaseError
  );
});

test('updateFrontendOrigin atomically updates and returns the tenant', async () => {
  const Tenant = createActiveTenantOriginMock(
    createTenantRecord({
      frontendOrigin: 'https://portal.acme.example',
    })
  );

  const repository = createTenantRepository({ Tenant });

  const result = await repository.updateFrontendOrigin({
    tenantId: 'tenant-acme-001',
    frontendOrigin: 'https://PORTAL.ACME.EXAMPLE/',
  });

  assert.deepEqual(result, {
    id: 'tenant-acme-001',
    slug: createTenantRecord().slug,
    name: createTenantRecord().name,
    status: 'active',
    frontendOrigin: 'https://portal.acme.example',
    _internal: {
      database: 'db_acme',
    },
  });
});

test('updateFrontendOrigin returns null when tenant does not exist', async () => {
  const Tenant = createActiveTenantOriginMock(null);

  const repository = createTenantRepository({ Tenant });

  const result = await repository.updateFrontendOrigin({
    tenantId: 'tenant-acme-001',
    frontendOrigin: 'https://PORTAL.ACME.EXAMPLE/',
  });

  assert.equal(result, null);
});

test('updateFrontendOrigin rejects an invalid origin before querying', async () => {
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
      tenantId: 'tenant-acme-001',
      frontendOrigin: 'ftp://portal.acme.example',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('updateFrontendOrigin rejects a missing origin', async () => {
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
      tenantId: 'tenant-acme-001',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('updateFrontendOrigin rejects an invalid tenant ID', async () => {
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
      frontendOrigin: 'https://portal.acme.example',
    }),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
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

test('findBySlug allows a provisioning tenant without a database assignment', async () => {
  const Tenant = createTenantModelMock({
    _id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'provisioning',
  });

  const repository = createTenantRepository({ Tenant });

  const result = await repository.findBySlug('acme-corp');

  assert.deepEqual(result, {
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'provisioning',
  });
});

test('findBySlug rejects a stored tenant with a mismatched slug', async () => {
  const Tenant = createTenantModelMock(
    createTenantRecord({
      slug: 'another-tenant',
    })
  );

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findBySlug('acme-corp'),
    error => error.code === 'INVALID_TENANT_RECORD'
  );
});

const malformedTenantRecords = [
  [
    'missing tenant ID',
    { _id: undefined },
  ],
  [
    'empty tenant ID',
    { _id: '' },
  ],
  [
    'invalid tenant slug',
    { slug: 'Invalid_Slug' },
  ],
  [
    'empty tenant name',
    { name: '   ' },
  ],
  [
    'invalid tenant status',
    { status: 'deleted' },
  ],
  [
    'empty database assignment',
    {
      _internal: {
        database: '',
      },
    },
  ],
  [
    'whitespace-padded database assignment',
    {
      _internal: {
        database: ' db_acme ',
      },
    },
  ],
  [
    'non-string database assignment',
    {
      _internal: {
        database: 123,
      },
    },
  ],
  [
    'invalid frontend origin',
    {
      frontendOrigin: 'ftp://portal.acme.example',
    },
  ],
];

for (const [description, overrides] of malformedTenantRecords) {
  test(`findBySlug rejects a malformed stored tenant: ${description}`, async () => {
    const Tenant = createTenantModelMock(
      createTenantRecord(overrides)
    );

    const repository = createTenantRepository({ Tenant });

    await assert.rejects(
      repository.findBySlug('acme-corp'),
      error => (
        error.code === 'INVALID_TENANT_RECORD' &&
        error.cause instanceof Error
      )
    );
  });
}

test('findById rejects a stored tenant with a mismatched ID', async () => {
  const Tenant = createTenantModelMock(
    createTenantRecord({
      _id: 'tenant-other-001',
    }),
    { _id: 'tenant-acme-001' }
  );

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findById({
      tenantId: 'tenant-acme-001',
    }),
    error => error.code === 'INVALID_TENANT_RECORD'
  );
});

test('findById rejects malformed stored tenant records', async () => {
  const Tenant = createTenantModelMock(
    createTenantRecord({
      status: 'unknown',
    }),
    { _id: 'tenant-acme-001' }
  );

  const repository = createTenantRepository({ Tenant });

  await assert.rejects(
    repository.findById({
      tenantId: 'tenant-acme-001',
    }),
    error => (
      error.code === 'INVALID_TENANT_RECORD' &&
      error.cause instanceof Error
    )
  );
});


function createActiveTenantOriginMock(initial, beforeWrite) {
  let stored = structuredClone(initial);

  const model = {
    writeCalls: 0,

    read() {
      return structuredClone(stored);
    },

    findOne(filter) {
      assert.deepEqual(filter, {
        _id: 'tenant-acme-001',
      });

      const snapshot = structuredClone(stored);

      return {
        select() {
          return this;
        },

        async lean() {
          return snapshot;
        },
      };
    },

    findOneAndUpdate(filter, update, options) {
      model.writeCalls++;

      assert.deepEqual(filter, {
        _id: 'tenant-acme-001',
        status: 'active',
        '_internal.database': 'db_acme',
      });

      assert.equal(options.returnDocument, 'after');
      assert.equal(options.runValidators, true);

      if (beforeWrite) {
        beforeWrite(stored);
      }

      if (
        stored &&
        stored._id === filter._id &&
        stored.status === filter.status &&
        stored._internal?.database ===
          filter['_internal.database']
      ) {
        Object.assign(stored, update.$set);

        const result = structuredClone(stored);

        return {
          select() {
            return this;
          },

          async lean() {
            return result;
          },
        };
      }

      return {
        select() {
          return this;
        },

        async lean() {
          return null;
        },
      };
    },
  };

  return model;
}

for (const status of ['suspended', 'provisioning']) {
  test(
    `origin update rejects a ${status} tenant`,
    async () => {
      const Tenant = createActiveTenantOriginMock(
        createTenantRecord({ status })
      );

      const repository = createTenantRepository({ Tenant });

      assert.equal(
        await repository.updateFrontendOrigin({
          tenantId: 'tenant-acme-001',
          frontendOrigin: 'https://new.example',
        }),
        null
      );

      assert.equal(Tenant.writeCalls, 0);
    }
  );
}

test('origin update rejects a missing database binding', async () => {
  const record = createTenantRecord();

  delete record._internal;

  const Tenant = createActiveTenantOriginMock(record);
  const repository = createTenantRepository({ Tenant });

  assert.equal(
    await repository.updateFrontendOrigin({
      tenantId: 'tenant-acme-001',
      frontendOrigin: 'https://new.example',
    }),
    null
  );

  assert.equal(Tenant.writeCalls, 0);
});

test('origin update rejects suspension between read and write', async () => {
  const Tenant = createActiveTenantOriginMock(
    createTenantRecord(),
    (record) => {
      record.status = 'suspended';
    }
  );

  const before = Tenant.read().frontendOrigin;
  const repository = createTenantRepository({ Tenant });

  assert.equal(
    await repository.updateFrontendOrigin({
      tenantId: 'tenant-acme-001',
      frontendOrigin: 'https://new.example',
    }),
    null
  );

  assert.equal(Tenant.writeCalls, 1);
  assert.equal(Tenant.read().status, 'suspended');
  assert.equal(Tenant.read().frontendOrigin, before);
});

test('origin update rejects a database reassignment race', async () => {
  const Tenant = createActiveTenantOriginMock(
    createTenantRecord(),
    (record) => {
      record._internal.database = 'db_other';
    }
  );

  const before = Tenant.read().frontendOrigin;
  const repository = createTenantRepository({ Tenant });

  assert.equal(
    await repository.updateFrontendOrigin({
      tenantId: 'tenant-acme-001',
      frontendOrigin: 'https://new.example',
    }),
    null
  );

  assert.equal(Tenant.writeCalls, 1);

  assert.equal(
    Tenant.read()._internal.database,
    'db_other'
  );

  assert.equal(Tenant.read().frontendOrigin, before);
});

test('explicit frontend origin removal uses a protected atomic unset', async () => {
  const stored = createTenantRecord({
    frontendOrigin: 'https://portal.acme.example',
  });

  const updated = { ...stored };
  delete updated.frontendOrigin;

  function query(record) {
    return {
      select() {
        return this;
      },
      async lean() {
        return record;
      },
    };
  }

  let writes = 0;

  const Tenant = {
    findOne() {
      return query(stored);
    },
    findOneAndUpdate(filter, update, options) {
      writes += 1;

      assert.deepEqual(filter, {
        _id: 'tenant-acme-001',
        status: 'active',
        '_internal.database': 'db_acme',
      });

      assert.deepEqual(update, {
        $unset: { frontendOrigin: 1 },
      });

      assert.equal(options.runValidators, true);
      assert.equal(options.returnDocument, 'after');

      return query(updated);
    },
  };

  const repository = createTenantRepository({ Tenant });

  const result = await repository.updateFrontendOrigin({
    tenantId: 'tenant-acme-001',
    frontendOrigin: undefined,
  });

  assert.equal(writes, 1);
  assert.equal(result.id, 'tenant-acme-001');
  assert.equal(result.slug, stored.slug);
  assert.equal(result.name, stored.name);
  assert.equal(result.status, 'active');
  assert.equal(Object.hasOwn(result, 'frontendOrigin'), false);
});

test('explicit frontend origin removal rejects a lifecycle race', async () => {
  const stored = createTenantRecord({
    frontendOrigin: 'https://portal.acme.example',
  });

  function query(record) {
    return {
      select() {
        return this;
      },
      async lean() {
        return record;
      },
    };
  }

  const Tenant = {
    findOne() {
      return query(stored);
    },
    findOneAndUpdate(filter, update) {
      assert.equal(filter.status, 'active');
      assert.equal(filter['_internal.database'], 'db_acme');
      assert.deepEqual(update, {
        $unset: { frontendOrigin: 1 },
      });

      return query(null);
    },
  };

  const repository = createTenantRepository({ Tenant });

  const result = await repository.updateFrontendOrigin({
    tenantId: 'tenant-acme-001',
    frontendOrigin: undefined,
  });

  assert.equal(result, null);
  assert.equal(
    stored.frontendOrigin,
    'https://portal.acme.example'
  );
});
