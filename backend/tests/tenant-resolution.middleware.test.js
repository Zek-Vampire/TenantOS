'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  tenantResolution,
  requireTenant,
} = require('../src/middleware/tenant-resolution.middleware');
const { TenantHostnameError } = require('../src/utils/tenant-hostname');

// These tests use the real configuration, so ROOT_DOMAIN must be tenantos.local
// in backend/.env.

// Runs a middleware with a fake request and returns what it passed to next().
const run = (middleware, req) =>
  new Promise((resolve) => {
    middleware(req, {}, (error) => resolve(error));
  });

test('tenantResolution attaches tenant context', async () => {
  const req = { headers: { host: 'acme.tenantos.local' } };
  const error = await run(tenantResolution, req);

  assert.equal(error, undefined);
  assert.deepEqual(req.tenantContext, { slug: 'acme', hostname: 'acme.tenantos.local' });
});

test('tenantResolution extracts a second tenant slug', async () => {
  const req = { headers: { host: 'ghouls.tenantos.local' } };
  const error = await run(tenantResolution, req);

  assert.equal(error, undefined);
  assert.deepEqual(req.tenantContext, { slug: 'ghouls', hostname: 'ghouls.tenantos.local' });
});

test('tenantResolution strips the port from the context hostname', async () => {
  const req = { headers: { host: 'acme.tenantos.local:5173' } };
  const error = await run(tenantResolution, req);

  assert.equal(error, undefined);
  assert.deepEqual(req.tenantContext, { slug: 'acme', hostname: 'acme.tenantos.local' });
});

test('tenantResolution keeps the root domain tenant-less', async () => {
  const req = { headers: { host: 'tenantos.local' } };
  const error = await run(tenantResolution, req);

  assert.equal(error, undefined);
  assert.equal(req.tenantContext, null);
});

test('tenantResolution rejects a reserved subdomain', async () => {
  const error = await run(tenantResolution, { headers: { host: 'admin.tenantos.local' } });

  assert.ok(error instanceof TenantHostnameError);
  assert.equal(error.code, 'RESERVED_SUBDOMAIN');
  assert.equal(error.status, 403);
});

test('tenantResolution rejects a nested subdomain', async () => {
  const error = await run(tenantResolution, { headers: { host: 'a.b.tenantos.local' } });

  assert.equal(error.code, 'INVALID_HOSTNAME');
  assert.equal(error.status, 400);
});

test('tenantResolution rejects an unsupported domain', async () => {
  const error = await run(tenantResolution, { headers: { host: 'acme.example.com' } });

  assert.equal(error.code, 'UNSUPPORTED_DOMAIN');
  assert.equal(error.status, 400);
});

test('tenantResolution rejects the previous development root', async () => {
  const error = await run(tenantResolution, { headers: { host: 'acme.localhost' } });

  assert.equal(error.code, 'UNSUPPORTED_DOMAIN');
  assert.equal(error.status, 400);
});

test('tenantResolution rejects a missing hostname', async () => {
  const error = await run(tenantResolution, { headers: {} });

  assert.equal(error.code, 'MISSING_HOSTNAME');
  assert.equal(error.status, 400);
});

test('requireTenant passes when a tenant is present', async () => {
  const req = {
    tenantContext: Object.freeze({ slug: 'ghouls', hostname: 'ghouls.tenantos.local' }),
  };

  assert.equal(await run(requireTenant, req), undefined);
});

test('requireTenant rejects the root domain', async () => {
  const error = await run(requireTenant, { tenantContext: null });

  assert.equal(error.code, 'TENANT_REQUIRED');
  assert.equal(error.status, 400);
});

test('tenant context is frozen so later code cannot edit the slug', async () => {
  const req = { headers: { host: 'zekyre.tenantos.local' } };
  await run(tenantResolution, req);

  assert.equal(Object.isFrozen(req.tenantContext), true);
});
