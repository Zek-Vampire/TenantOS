'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { registryTenantResolution } = require('../src/middleware/tenant-resolution.middleware');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');

const record = {
  id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
  _internal: { database: 'db_acme', credentials: 'do-not-expose' },
  plan: 'growth',
};

const candidateRequest = () => ({
  tenantContext: Object.freeze({ slug: 'acme', hostname: 'acme.tenantos.local' }),
});

const run = (req) =>
  new Promise((resolve) => {
    registryTenantResolution(req, {}, (error) => resolve(error));
  });

const installService = (service) => {
  appRuntime.setTenantContainer({ tenantService: service });
};

test.beforeEach(() => {
  appRuntime.reset();
});

test.after(() => {
  appRuntime.reset();
});

test('registry middleware attaches exactly the four approved fields and freezes them', async () => {
  const calls = [];
  installService({
    async getActiveTenant(slug) {
      calls.push(slug);
      return record;
    },
  });

  const req = candidateRequest();
  const error = await run(req);

  assert.equal(error, undefined);
  assert.deepEqual(calls, ['acme']);
  assert.deepEqual(req.tenant, {
    id: 'tenant-acme-001',
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'active',
    frontendOrigin: undefined,
  });
  assert.deepEqual(Object.keys(req.tenant).sort(), ['frontendOrigin', 'id', 'name', 'slug', 'status']);
  assert.equal(Object.isFrozen(req.tenant), true);
  assert.equal('_internal' in req.tenant, false);
  assert.equal('credentials' in req.tenant, false);
  assert.equal(JSON.stringify(req.tenant).includes('db_acme'), false);

  // The candidate context remains available and separate from the verified identity.
  assert.deepEqual(req.tenantContext, {
    slug: 'acme',
    hostname: 'acme.tenantos.local',
  });
  assert.equal(Object.isFrozen(req.tenantContext), true);
  assert.notEqual(req.tenantContext, req.tenant);
});

test('no tenant is marked verified before the registry lookup succeeds', async () => {
  let resolveLookup;
  installService({
    getActiveTenant() {
      return new Promise((resolve) => {
        resolveLookup = resolve;
      });
    },
  });

  const req = candidateRequest();
  const pending = run(req);

  await Promise.resolve();
  assert.equal(Object.hasOwn(req, 'tenant'), false);
  assert.ok(req.tenantContext);
  assert.ok(resolveLookup);

  resolveLookup(record);

  assert.equal(await pending, undefined);
  assert.equal(req.tenant.slug, 'acme');
});

test('a failed registry lookup leaves no verified tenant', async () => {
  installService({
    async getActiveTenant() {
      throw new ServiceError({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant not found',
        statusCode: 404,
        publicMessage: 'Tenant not found',
      });
    },
  });

  const req = candidateRequest();
  const error = await run(req);

  assert.equal(error.code, 'TENANT_NOT_FOUND');
  assert.equal(error.statusCode, 404);
  assert.equal(Object.hasOwn(req, 'tenant'), false);
  assert.ok(req.tenantContext);
});

test('root-domain candidate request fails before any registry lookup', async () => {
  let lookups = 0;
  installService({
    async getActiveTenant() {
      lookups += 1;
      return record;
    },
  });

  const req = { tenantContext: null };
  const error = await run(req);

  assert.equal(error.code, 'TENANT_REQUIRED');
  assert.equal(error.status, 400);
  assert.equal(lookups, 0);
  assert.equal(Object.hasOwn(req, 'tenant'), false);
});

test('unavailable container returns controlled 503 and attaches no tenant', async () => {
  const req = candidateRequest();
  const error = await run(req);

  assert.ok(error instanceof ServiceError);
  assert.equal(error.code, 'TENANT_CONTAINER_UNAVAILABLE');
  assert.equal(error.statusCode, 503);
  assert.equal(Object.hasOwn(req, 'tenant'), false);
});

test('null service record (tenant not found) returns 404 TENANT_NOT_FOUND', async () => {
  appRuntime.reset();
  installService({
    async getActiveTenant() {
      return null;
    },
  });

  const req = candidateRequest();
  const error = await run(req);

  assert.equal(error.code, 'TENANT_NOT_FOUND');
  assert.equal(error.statusCode, 404);
  assert.equal(Object.hasOwn(req, 'tenant'), false);
});

test('malformed service records never become a verified tenant', async () => {
  const invalidRecords = [
    {},
    { ...record, id: '' },
    { ...record, slug: 'other' },
    { ...record, name: ' ' },
    { id: 'tenant-1', slug: 'acme', name: 'Acme' },
  ];

  for (const invalid of invalidRecords) {
    appRuntime.reset();
    installService({
      async getActiveTenant() {
        return invalid;
      },
    });

    const req = candidateRequest();
    const error = await run(req);

    assert.equal(error.code, 'INVALID_TENANT_RECORD');
    assert.equal(error.statusCode, 500);
    assert.equal(Object.hasOwn(req, 'tenant'), false);
  }
});

test('a non-active record is rejected even if the service does not throw', async () => {
  for (const status of ['suspended', 'provisioning']) {
    appRuntime.reset();
    installService({
      async getActiveTenant() {
        return { ...record, status };
      },
    });

    const req = candidateRequest();
    const error = await run(req);

    assert.equal(error.code, 'TENANT_INACTIVE');
    assert.equal(error.statusCode, 403);
    assert.equal(Object.hasOwn(req, 'tenant'), false);
  }
});
