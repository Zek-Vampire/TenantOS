'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTenantService } = require('../src/modules/tenant/tenant.service');
const { ServiceError } = require('../src/utils/service-error');
const { createTenantRepositoryMock } = require('./fixtures/tenant.repository.mock');

function buildService({ repository, failOn = null } = {}) {
  return createTenantService({
    tenantRepository: repository || createTenantRepositoryMock({ failOn }),
  });
}

// --- Existing 23 scenarios (preserved) ---

test('service creation with a valid repository', async () => {
  const service = buildService();
  assert.ok(typeof service.getTenantBySlug === 'function');
  assert.ok(typeof service.getActiveTenant === 'function');
  assert.ok(typeof service.getPublicTenantContext === 'function');
});

test('rejection of a missing repository', () => {
  assert.throws(() => createTenantService({}), ServiceError);
  assert.throws(() => createTenantService({ tenantRepository: null }), ServiceError);
  assert.throws(() => createTenantService({ tenantRepository: undefined }), ServiceError);
});

test('rejection of an invalid repository interface', () => {
  assert.throws(() => createTenantService({ tenantRepository: {} }), ServiceError);
  assert.throws(() => createTenantService({ tenantRepository: { findBySlug: 'not-a-function' } }), ServiceError);
  assert.throws(() => createTenantService({ tenantRepository: 42 }), ServiceError);
});

test('successful tenant lookup', async () => {
  const service = buildService();
  const tenant = await service.getTenantBySlug('acme-corp');
  assert.strictEqual(tenant.slug, 'acme-corp');
  assert.strictEqual(tenant.name, 'Acme Corporation');
  assert.strictEqual(tenant.status, 'active');
});

test('successful active tenant retrieval', async () => {
  const service = buildService();
  const tenant = await service.getActiveTenant('acme-corp');
  assert.strictEqual(tenant.status, 'active');
});

test('rejection of nonexistent tenants', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getTenantBySlug('does-not-exist'),
    (err) => err instanceof ServiceError && err.code === 'TENANT_NOT_FOUND' && err.statusCode === 404
  );
});

test('rejection of suspended tenants', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getActiveTenant('initech-suspended'),
    (err) => err instanceof ServiceError && err.code === 'TENANT_INACTIVE' && err.statusCode === 403
  );
});

test('rejection of provisioning tenants', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getActiveTenant('hooli-provisioning'),
    (err) => err instanceof ServiceError && err.code === 'TENANT_INACTIVE' && err.statusCode === 403
  );
});

test('rejection of unexpected tenant statuses', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getActiveTenant('unexpected-status'),
    (err) => err instanceof ServiceError && err.code === 'TENANT_INACTIVE' && err.statusCode === 403
  );
});

test('rejection of missing tenant statuses', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getActiveTenant('missing-status'),
    (err) => err instanceof ServiceError && err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of empty tenant slugs', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getTenantBySlug(''),
    (err) => err instanceof ServiceError && err.code === 'INVALID_TENANT_SLUG' && err.statusCode === 400
  );
});

test('rejection of invalid slug data types', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getTenantBySlug(null),
    (err) => err.code === 'INVALID_TENANT_SLUG'
  );
  await assert.rejects(
    () => service.getTenantBySlug(123),
    (err) => err.code === 'INVALID_TENANT_SLUG'
  );
  await assert.rejects(
    () => service.getTenantBySlug({}),
    (err) => err.code === 'INVALID_TENANT_SLUG'
  );
});

test('rejection of malformed slugs', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getTenantBySlug('ACME-Corp'),
    (err) => err.code === 'INVALID_TENANT_SLUG'
  );
  await assert.rejects(
    () => service.getTenantBySlug('has spaces'),
    (err) => err.code === 'INVALID_TENANT_SLUG'
  );
  await assert.rejects(
    () => service.getTenantBySlug('has_underscores'),
    (err) => err.code === 'INVALID_TENANT_SLUG'
  );
  await assert.rejects(
    () => service.getTenantBySlug('a'.repeat(65)),
    (err) => err.code === 'INVALID_TENANT_SLUG'
  );
});

test('rejection of malformed tenant records', async () => {
  const service = buildService({
    repository: createTenantRepositoryMock({
      tenants: { 'bad-record': { id: 'x', slug: 'bad-record' } },
    }),
  });
  await assert.rejects(
    () => service.getTenantBySlug('bad-record'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of records belonging to a different slug', async () => {
  const service = buildService({
    repository: createTenantRepositoryMock({
      tenants: { 'requested-slug': { id: 'x', slug: 'different-slug', name: 'X', status: 'active' } },
    }),
  });
  await assert.rejects(
    () => service.getTenantBySlug('requested-slug'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('correct handling of repository failures', async () => {
  const service = buildService({ failOn: true });
  await assert.rejects(
    () => service.getTenantBySlug('acme-corp'),
    (err) => err instanceof ServiceError && err.code === 'TENANT_REPOSITORY_FAILURE' && err.statusCode === 503
  );
});

test('successful public tenant metadata retrieval', async () => {
  const service = buildService();
  const context = await service.getPublicTenantContext('acme-corp');
  assert.deepStrictEqual(context, { slug: 'acme-corp', name: 'Acme Corporation', status: 'active' });
});

test('exclusion of database configuration from public responses', async () => {
  const service = buildService();
  const context = await service.getPublicTenantContext('acme-corp');
  assert.ok(!('_internal' in context));
  assert.strictEqual(context.database, undefined);
  assert.strictEqual(context.credentials, undefined);
});

test('exclusion of credentials and unexpected private fields', async () => {
  const service = buildService();
  const context = await service.getPublicTenantContext('globex');
  assert.deepStrictEqual(Object.keys(context).sort(), ['name', 'slug', 'status']);
  assert.strictEqual(context._internal, undefined);
  assert.strictEqual(context.id, undefined);
});

test('confirmation that repository records are not mutated', async () => {
  const repository = createTenantRepositoryMock();
  const service = buildService({ repository });

  await service.getTenantBySlug('acme-corp');
  await service.getActiveTenant('acme-corp');
  await service.getPublicTenantContext('acme-corp');

  const stored = repository.findBySlug('acme-corp');
  await stored.then((record) => {
    assert.deepStrictEqual(record, {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
      _internal: { database: 'db_acme', credentials: 'do-not-expose' },
    });
  });
});

test('confirmation that invalid input does not trigger repository queries', async () => {
  let called = false;
  const repository = createTenantRepositoryMock();
  const originalFindBySlug = repository.findBySlug;
  repository.findBySlug = async (slug) => {
    called = true;
    return originalFindBySlug(slug);
  };

  const service = buildService({ repository });
  await assert.rejects(() => service.getTenantBySlug(''), (err) => err.code === 'INVALID_TENANT_SLUG');
  assert.strictEqual(called, false);
});

test('requests for different tenants return their respective records', async () => {
  const service = buildService();
  const acme = await service.getTenantBySlug('acme-corp');
  const globex = await service.getTenantBySlug('globex');
  assert.notStrictEqual(acme.id, globex.id);
  assert.strictEqual(acme.name, 'Acme Corporation');
  assert.strictEqual(globex.name, 'Globex Corporation');
});

test('verification of standardized service error codes', () => {
  const invalidSlug = new ServiceError({
    code: 'INVALID_TENANT_SLUG',
    message: 'bad slug',
    statusCode: 400,
  });
  assert.strictEqual(invalidSlug.code, 'INVALID_TENANT_SLUG');
  assert.strictEqual(invalidSlug.statusCode, 400);
  assert.strictEqual(invalidSlug.getPublicMessage(), 'bad slug');
  assert.ok(invalidSlug instanceof Error);
  assert.ok(invalidSlug instanceof ServiceError);
  assert.ok(invalidSlug.stack);

  const notFound = new ServiceError({
    code: 'TENANT_NOT_FOUND',
    message: 'missing',
    statusCode: 404,
  });
  assert.strictEqual(notFound.code, 'TENANT_NOT_FOUND');
  assert.strictEqual(notFound.statusCode, 404);

  const inactive = new ServiceError({
    code: 'TENANT_INACTIVE',
    message: 'not active',
    statusCode: 403,
  });
  assert.strictEqual(inactive.code, 'TENANT_INACTIVE');
  assert.strictEqual(inactive.statusCode, 403);

  const badRecord = new ServiceError({
    code: 'INVALID_TENANT_RECORD',
    message: 'malformed',
    statusCode: 500,
  });
  assert.strictEqual(badRecord.code, 'INVALID_TENANT_RECORD');
  assert.strictEqual(badRecord.statusCode, 500);

  const repoFailure = new ServiceError({
    code: 'TENANT_REPOSITORY_FAILURE',
    message: 'unavailable',
    statusCode: 503,
    cause: new Error('db down'),
  });
  assert.strictEqual(repoFailure.code, 'TENANT_REPOSITORY_FAILURE');
  assert.strictEqual(repoFailure.statusCode, 503);
  assert.ok(repoFailure.cause instanceof Error);

  const json = notFound.toJSON();
  assert.deepStrictEqual(json, {
    success: false,
    error: { code: 'TENANT_NOT_FOUND', message: 'missing' },
  });
});

// --- New corrective audit scenarios ---

test('acceptance of single-character valid slug', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { a: { id: 't-a', slug: 'a', name: 'A Tenant', status: 'active' } },
  });
  const service = buildService({ repository });
  const tenant = await service.getTenantBySlug('a');
  assert.strictEqual(tenant.slug, 'a');
});

test('acceptance of valid 63-character slug', async () => {
  const slug = 'a' + '-'.repeat(61) + 'b'; // exactly 63 characters
  assert.strictEqual(slug.length, 63);
  const repository = createTenantRepositoryMock({
    tenants: { [slug]: { id: 't-63', slug, name: 'Sixty Three', status: 'active' } },
  });
  const service = buildService({ repository });
  const tenant = await service.getTenantBySlug(slug);
  assert.strictEqual(tenant.slug, slug);
});

test('rejection of invalid 64-character slug', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getTenantBySlug('a'.repeat(64)),
    (err) => err.code === 'INVALID_TENANT_SLUG' && err.statusCode === 400
  );
});

test('acceptance of consecutive internal hyphens', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { 'a--b': { id: 't-double', slug: 'a--b', name: 'Double Hyphen', status: 'active' } },
  });
  const service = buildService({ repository });
  const tenant = await service.getTenantBySlug('a--b');
  assert.strictEqual(tenant.slug, 'a--b');
});

test('rejection of leading hyphen in slug', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getTenantBySlug('-abc'),
    (err) => err.code === 'INVALID_TENANT_SLUG' && err.statusCode === 400
  );
});

test('rejection of trailing hyphen in slug', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getTenantBySlug('abc-'),
    (err) => err.code === 'INVALID_TENANT_SLUG' && err.statusCode === 400
  );
});

test('rejection of null tenant id', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { 'null-id': { id: null, slug: 'null-id', name: 'Null ID', status: 'active' } },
  });
  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('null-id'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of empty tenant id', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { 'empty-id': { id: '', slug: 'empty-id', name: 'Empty ID', status: 'active' } },
  });
  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('empty-id'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of null tenant name', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { 'null-name': { id: 't', slug: 'null-name', name: null, status: 'active' } },
  });
  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('null-name'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of empty tenant name', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { 'empty-name': { id: 't', slug: 'empty-name', name: '', status: 'active' } },
  });
  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('empty-name'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of object-valued tenant name containing simulated private data', async () => {
  const repository = createTenantRepositoryMock({
    tenants: {
      'object-name': {
        id: 't',
        slug: 'object-name',
        name: { _secret: 'private data' },
        status: 'active',
      },
    },
  });
  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('object-name'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of invalid tenant status types', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { 'bad-status': { id: 't', slug: 'bad-status', name: 'Bad', status: 123 } },
  });
  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('bad-status'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of required fields inherited through a prototype', async () => {
  const proto = {
    id: 'proto-id',
    slug: 'proto-slug',
    name: 'Prototype',
    status: 'active',
  };
  const record = Object.create(proto);
  // No own properties; all fields are inherited.

  const repository = {
    findBySlug: async () => record,
  };

  const service = createTenantService({ tenantRepository: repository });
  await assert.rejects(
    () => service.getTenantBySlug('proto-slug'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('repository-thrown ServiceError with sensitive information is sanitized', async () => {
  const sensitiveError = new ServiceError({
    code: 'DB_CONNECTION_ERROR',
    message: 'Connection failed: postgres://admin:secret@db-host:5432/tenants',
    statusCode: 500,
  });

  const repository = createTenantRepositoryMock();
  repository.findBySlug = async () => {
    throw sensitiveError;
  };

  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('acme-corp'),
    (err) => {
      assert.strictEqual(err.code, 'TENANT_REPOSITORY_FAILURE');
      assert.strictEqual(err.statusCode, 503);
      assert.strictEqual(err.getPublicMessage(), 'Unable to look up tenant');
      assert.strictEqual(err.message, 'Unable to look up tenant');
      assert.ok(err.cause instanceof ServiceError);
      assert.strictEqual(err.cause.code, 'DB_CONNECTION_ERROR');
      // Sensitive connection string must not appear in public message.
      assert.ok(!err.getPublicMessage().includes('postgres://'));
      assert.ok(!err.getPublicMessage().includes('secret'));
      return true;
    }
  );
});

test('rejection of missing factory arguments', () => {
  assert.throws(() => createTenantService(), ServiceError);
});

test('rejection of null factory arguments', () => {
  assert.throws(() => createTenantService(null), ServiceError);
});

test('direct verification that returned repository records are not mutated', async () => {
  const originalRecord = Object.freeze({
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
    _internal: { database: 'db_acme', credentials: 'do-not-expose' },
  });

  const repository = {
    findBySlug: async () => originalRecord,
  };

  const service = createTenantService({ tenantRepository: repository });

  await service.getTenantBySlug('acme-corp');
  await service.getActiveTenant('acme-corp');
  await service.getPublicTenantContext('acme-corp');

  // Original record must remain unchanged.
  assert.deepStrictEqual(originalRecord, {
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
    _internal: { database: 'db_acme', credentials: 'do-not-expose' },
  });
});

// --- Day 1 regression additions (corrective audit) ---

test('rejection of whitespace-only tenant id', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { 'ws-id': { id: '   ', slug: 'ws-id', name: 'WS ID', status: 'active' } },
  });
  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('ws-id'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of whitespace-only tenant name', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { 'ws-name': { id: 't', slug: 'ws-name', name: '\t ', status: 'active' } },
  });
  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('ws-name'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of whitespace-only tenant status', async () => {
  const repository = createTenantRepositoryMock({
    tenants: { 'ws-status': { id: 't', slug: 'ws-status', name: 'WS', status: '\n' } },
  });
  const service = buildService({ repository });
  await assert.rejects(
    () => service.getTenantBySlug('ws-status'),
    (err) => err.code === 'INVALID_TENANT_RECORD' && err.statusCode === 500
  );
});

test('rejection of slug containing trailing newline', async () => {
  const service = buildService();
  await assert.rejects(
    () => service.getTenantBySlug('acme-corp\n'),
    (err) => err.code === 'INVALID_TENANT_SLUG' && err.statusCode === 400
  );
});

test('configuration errors use SERVICE_CONFIGURATION_ERROR (500)', () => {
  assert.throws(
    () => createTenantService(),
    (err) => err instanceof ServiceError && err.code === 'SERVICE_CONFIGURATION_ERROR' && err.statusCode === 500
  );
  assert.throws(
    () => createTenantService(null),
    (err) => err instanceof ServiceError && err.code === 'SERVICE_CONFIGURATION_ERROR' && err.statusCode === 500
  );
  assert.throws(
    () => createTenantService({}),
    (err) => err instanceof ServiceError && err.code === 'SERVICE_CONFIGURATION_ERROR' && err.statusCode === 500
  );
  assert.throws(
    () => createTenantService({ tenantRepository: null }),
    (err) => err instanceof ServiceError && err.code === 'SERVICE_CONFIGURATION_ERROR' && err.statusCode === 500
  );
  assert.throws(
    () => createTenantService({ tenantRepository: {} }),
    (err) => err instanceof ServiceError && err.code === 'SERVICE_CONFIGURATION_ERROR' && err.statusCode === 500
  );
});

test('repository operation failures continue using TENANT_REPOSITORY_FAILURE (503)', async () => {
  const service = buildService({ failOn: true });
  await assert.rejects(
    () => service.getTenantBySlug('acme-corp'),
    (err) => err instanceof ServiceError && err.code === 'TENANT_REPOSITORY_FAILURE' && err.statusCode === 503
  );
});

test('tenant service rejects an invalid repository-specific ID validator', () => {
  assert.throws(() => createTenantService({
    tenantRepository: createTenantRepositoryMock(), isValidTenantId: 'invalid',
  }), { code: 'SERVICE_CONFIGURATION_ERROR', statusCode: 500 });
});

test('public origin is optional and updates return only safe tenant fields', async () => {
  const record = { id: 'a', name: 'Acme', slug: 'acme', status: 'active', _internal: { database: 'secret' } };
  const input = { tenantId: 'a', slug: 'acme', frontendOrigin: 'https://acme.example' };
  const writes = [];
  const tenantRepository = {
    findBySlug: () => record,
    updateFrontendOrigin(args) {
      writes.push(args);
      record.frontendOrigin = args.frontendOrigin;
      return { id: record.id, status: record.status, frontendOrigin: record.frontendOrigin, _internal: record._internal };
    },
  };
  // Stub the normalizer boundary only. The MongoDB harness uses the actual model.
  const service = createTenantService({ tenantRepository, normalizeFrontendOrigin: value => value });
  assert.equal(Object.hasOwn(await service.getPublicTenantContext('acme'), 'frontendOrigin'), false);
  const safe = { name: 'Acme', slug: 'acme', status: 'active', frontendOrigin: input.frontendOrigin };
  assert.deepEqual(await service.updateFrontendOrigin(input), safe);
  assert.deepEqual(await service.getPublicTenantContext('acme'), safe);
  await assert.rejects(service.updateFrontendOrigin({ ...input, tenantId: 'b' }), { statusCode: 403 });
  record.status = 'suspended';
  await assert.rejects(service.updateFrontendOrigin(input), { code: 'TENANT_INACTIVE' });
  assert.deepEqual(writes, [{ tenantId: 'a', frontendOrigin: input.frontendOrigin }]);
  record.status = 'active';
  tenantRepository.updateFrontendOrigin = () => { throw Error('secret'); };
  await assert.rejects(service.updateFrontendOrigin(input), e =>
    e.code === 'TENANT_REPOSITORY_FAILURE' && !JSON.stringify(e).includes('secret'));
});

test('only explicitly enabled development accepts loopback HTTP origins', async () => {
  const record = { id: 'a', slug: 'acme', name: 'Acme', status: 'active' };
  const tenantRepository = { findBySlug: () => record,
    updateFrontendOrigin: ({ frontendOrigin }) => ({ ...record, frontendOrigin }) };
  const input = { tenantId: 'a', slug: 'acme', frontendOrigin: 'http://localhost:5173' };
  const create = isDevelopment => createTenantService({
    tenantRepository, isDevelopment, normalizeFrontendOrigin: value => value,
  });
  await assert.rejects(create(false).updateFrontendOrigin(input), { statusCode: 400 });
  await assert.rejects(create(true).updateFrontendOrigin({ ...input, frontendOrigin: 'http://remote.example' }),
    { statusCode: 400 });
  assert.equal((await create(true).updateFrontendOrigin(input)).frontendOrigin, input.frontendOrigin);
});

test('browser origin must match the current active host tenant exactly', async () => {
  const record = { id: 'a', slug: 'acme', name: 'Acme', status: 'active' };
  const service = createTenantService({
    tenantRepository: { findBySlug: () => record },
    normalizeFrontendOrigin: value => value,
  });
  const check = origin => service.allowsBrowserOrigin('acme', origin);
  const first = 'https://acme.example';
  assert.equal(await check(first), false);
  record.frontendOrigin = first;
  assert.equal(await check(first), true);
  for (const origin of [undefined, null, '*', 'null', [first], first + '/', first + ':443',
    first + '.evil.example', 'https://globex.example']) assert.equal(await check(origin), false);
  record.frontendOrigin = 'http://localhost:5173';
  assert.equal(await check(first), false);
  assert.equal(await check(record.frontendOrigin), false);
  record.frontendOrigin = first;
  record.status = 'suspended';
  await assert.rejects(check(first), { code: 'TENANT_INACTIVE' });
});

test('development browser origins bind the local hostname and active tenant ID', async () => {
  const record = { id: 'a', slug: 'acme', name: 'Acme', status: 'active', frontendOrigin: 'http://acme.localhost:5187' };
  const check = isDevelopment => createTenantService({
    tenantRepository: { findBySlug: () => record },
    normalizeFrontendOrigin: value => value, isDevelopment,
  }).allowsBrowserOrigin;
  assert.equal(await check(true)('acme', record.frontendOrigin, 'a'), true);
  assert.equal(await check(true)('acme', record.frontendOrigin, 'other'), false);
  assert.equal(await check(false)('acme', record.frontendOrigin, 'a'), false);
  record.frontendOrigin = 'http://globex.localhost:5187';
  assert.equal(await check(true)('acme', record.frontendOrigin, 'a'), false);
});
