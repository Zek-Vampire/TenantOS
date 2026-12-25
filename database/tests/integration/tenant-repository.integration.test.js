'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  setupTestDatabase,
  teardownTestDatabase,
  isCleanupComplete,
  getCleanupError,
  getTestDatabaseName,
  TEST_DATABASE_PREFIX,
} = require('../helpers/test-database');

const {
  createTenantRepository,
} = require('../../src/repositories/tenant.repository');

const {
  createTenantModel,
} = require('../../src/models/tenant.model');

const dbName = getTestDatabaseName();
assert.equal(
  dbName.startsWith(TEST_DATABASE_PREFIX),
  true,
  'Test database name must start with tenantos_test_ prefix'
);

const RUN_SUFFIX = `${Date.now().toString(36)}-${process.pid}`;
let seq = 0;
function makeSlug(label) {
  return `tenant-test-origin-${RUN_SUFFIX}-${label}-${++seq}`;
}

const UNKNOWN_OBJECT_ID = '000000000000000000000000';

let testDbConnection;
let tenantModel;
let tenantRepository;
const createdTenantIds = [];

async function createTenant({ slug, name = 'Test Tenant', status = 'active', frontendOrigin }) {
  const tenant = await tenantModel.create({
    slug,
    name,
    status,
    _internal: { database: `tenantos_test_${slug}` },
    ...(frontendOrigin !== undefined ? { frontendOrigin } : {}),
  });
  createdTenantIds.push(tenant._id);
  return tenant;
}

test.before(async () => {
  const ctx = await setupTestDatabase();
  testDbConnection = ctx.mongooseConnection;

  tenantModel = createTenantModel(testDbConnection);
  tenantRepository = createTenantRepository({ Tenant: tenantModel });
});

test.after(async () => {
  if (tenantModel && createdTenantIds.length > 0) {
    try {
      await tenantModel.deleteMany({ _id: { $in: createdTenantIds } });
    } catch {
    }
  }

  await teardownTestDatabase();

  if (!isCleanupComplete()) {
    throw new Error(
      `Test cleanup incomplete: ${getCleanupError() || 'unknown error'}`
    );
  }
});

test('updates frontend origin for an active tenant', async () => {
  const slug = makeSlug('active');
  const tenant = await createTenant({ slug, name: 'Acme Active', status: 'active' });
  const tenantId = String(tenant._id);

  const record = await tenantRepository.updateFrontendOrigin({
    tenantId,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.equal(record.id, tenantId);
  assert.equal(record.slug, slug);
  assert.equal(record.name, 'Acme Active');
  assert.equal(record.status, 'active');
  assert.equal(record.frontendOrigin, 'https://acme.example.com');
  assert.deepEqual(record._internal, { database: `tenantos_test_${slug}` });

  const found = await tenantRepository.findById({ tenantId });
  assert.equal(found.frontendOrigin, 'https://acme.example.com');
});

test('stores normalized frontend origin', async () => {
  const slug = makeSlug('norm');
  await createTenant({ slug, status: 'active' });

  const record = await tenantRepository.updateFrontendOrigin({
    tenantId: String((await tenantModel.findOne({ slug }))._id),
    frontendOrigin: '  https://ACME.EXAMPLE.COM/  ',
  });

  assert.equal(record.frontendOrigin, 'https://acme.example.com');
});

test('clearing frontend origin removes the persisted field', async () => {
  const slug = makeSlug('clear');
  const tenant = await createTenant({
    slug,
    status: 'active',
    frontendOrigin: 'https://acme.example.com',
  });
  const tenantId = String(tenant._id);

  const record = await tenantRepository.updateFrontendOrigin({
    tenantId,
    frontendOrigin: undefined,
  });

  assert.equal(record.id, tenantId);
  assert.equal(record.status, 'active');
  assert.equal(record.slug, slug);
  assert.equal(record.frontendOrigin, undefined);

  const found = await tenantRepository.findById({ tenantId });
  assert.equal(found.frontendOrigin, undefined);
});

test('suspended tenant cannot update frontend origin', async () => {
  const slug = makeSlug('suspended');
  const tenant = await createTenant({ slug, status: 'suspended' });
  const tenantId = String(tenant._id);

  const result = await tenantRepository.updateFrontendOrigin({
    tenantId,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.equal(result, null);
});

test('provisioning tenant cannot update frontend origin', async () => {
  const slug = makeSlug('provisioning');
  const tenant = await createTenant({ slug, status: 'provisioning' });
  const tenantId = String(tenant._id);

  const result = await tenantRepository.updateFrontendOrigin({
    tenantId,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.equal(result, null);
});

test('unknown tenant returns null for frontend origin update', async () => {
  const result = await tenantRepository.updateFrontendOrigin({
    tenantId: UNKNOWN_OBJECT_ID,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.equal(result, null);
});

test('clearing origin does not store null, empty string, or "undefined"', async () => {
  const slug = makeSlug('clear-value');
  const tenant = await createTenant({
    slug,
    status: 'active',
    frontendOrigin: 'https://acme.example.com',
  });
  const tenantId = String(tenant._id);

  await tenantRepository.updateFrontendOrigin({
    tenantId,
    frontendOrigin: undefined,
  });

  const found = await tenantRepository.findById({ tenantId });
  assert.equal(found.frontendOrigin, undefined);
  assert.notEqual(found.frontendOrigin, '');
  assert.notEqual(found.frontendOrigin, 'undefined');
  assert.notEqual(found.frontendOrigin, null);
});

test('rejects invalid URL as frontend origin', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      tenantId: UNKNOWN_OBJECT_ID,
      frontendOrigin: 'not-a-url',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('rejects unsupported protocol as frontend origin', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      tenantId: UNKNOWN_OBJECT_ID,
      frontendOrigin: 'ftp://acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('rejects credentials in frontend origin', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      tenantId: UNKNOWN_OBJECT_ID,
      frontendOrigin: 'https://user:pass@acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('rejects path in frontend origin', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      tenantId: UNKNOWN_OBJECT_ID,
      frontendOrigin: 'https://acme.example.com/app',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('rejects query string in frontend origin', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      tenantId: UNKNOWN_OBJECT_ID,
      frontendOrigin: 'https://acme.example.com?x=1',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('rejects fragment in frontend origin', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      tenantId: UNKNOWN_OBJECT_ID,
      frontendOrigin: 'https://acme.example.com#section',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('rejects empty frontend origin value', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      tenantId: UNKNOWN_OBJECT_ID,
      frontendOrigin: '',
    }),
    {
      name: 'TypeError',
      message: 'A valid frontend origin is required',
    }
  );
});

test('suspension before update prevents active-only update', async () => {
  const slug = makeSlug('suspend-before');
  const tenant = await createTenant({ slug, status: 'active' });
  const tenantId = String(tenant._id);

  await tenantModel.updateOne({ _id: tenantId }, { status: 'suspended' });

  const result = await tenantRepository.updateFrontendOrigin({
    tenantId,
    frontendOrigin: 'https://acme.example.com',
  });

  assert.equal(result, null);
});

test('concurrent frontend origin updates both resolve', async () => {
  const slug = makeSlug('concurrent');
  const tenant = await createTenant({ slug, status: 'active' });
  const tenantId = String(tenant._id);

  const [first, second] = await Promise.all([
    tenantRepository.updateFrontendOrigin({
      tenantId,
      frontendOrigin: 'https://first.example.com',
    }),
    tenantRepository.updateFrontendOrigin({
      tenantId,
      frontendOrigin: 'https://second.example.com',
    }),
  ]);

  assert.equal(first.id, tenantId);
  assert.equal(second.id, tenantId);
  assert.ok(
    first.frontendOrigin === 'https://first.example.com' ||
      first.frontendOrigin === 'https://second.example.com'
  );
  assert.ok(
    second.frontendOrigin === 'https://first.example.com' ||
      second.frontendOrigin === 'https://second.example.com'
  );

  const found = await tenantRepository.findById({ tenantId });
  assert.ok(
    found.frontendOrigin === 'https://first.example.com' ||
      found.frontendOrigin === 'https://second.example.com'
  );
});

test('rejects invalid tenant ID', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      tenantId: 'invalid tenant ID',
      frontendOrigin: 'https://acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});

test('rejects empty tenant ID', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      tenantId: '',
      frontendOrigin: 'https://acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});

test('rejects missing tenant ID', async () => {
  await assert.rejects(
    tenantRepository.updateFrontendOrigin({
      frontendOrigin: 'https://acme.example.com',
    }),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});
