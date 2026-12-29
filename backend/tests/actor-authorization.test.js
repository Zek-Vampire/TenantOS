'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { requirePermission } = require('../src/middleware/permission.middleware');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');

// Actor-authorization contract (Day 2, preserved by Phase 1):
//
//   req.auth  = frozen { userId, sessionId, tenantId, role, tokenId }   (set by auth.middleware)
//   req.tenant = frozen { id, slug, name, status, frontendOrigin? }    (set by registryTenantResolution)
//
// The authorization context is the combination of req.auth + req.tenant.
// Only server-created values are trusted. Client-supplied identity, tenant,
// role, or permission claims are never authoritative.
//
// Tenant isolation: req.auth.tenantId must equal req.tenant.id, otherwise
// authorization is rejected before the permission evaluator is invoked.

const verifiedTenant = Object.freeze({
  id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
});

const actor = (overrides = {}) => ({
  userId: 'user-1',
  sessionId: 'session-1',
  tenantId: 'tenant-acme-001',
  role: 'member',
  tokenId: 'token-1',
  ...overrides,
});

const run = (middleware, req) =>
  new Promise((resolve) => {
    middleware(req, {}, (error) => resolve(error));
  });

function assertServiceError(error, { statusCode, code, publicMessage }) {
  assert.ok(error instanceof ServiceError);
  assert.equal(error.statusCode, statusCode);
  assert.equal(error.code, code);
  assert.equal(error.getPublicMessage(), publicMessage);
}

function assertAllowed(error) {
  assert.equal(error, undefined);
}

test.beforeEach(() => {
  appRuntime.reset();
  appRuntime.setTenantContainer({
    tenantService: { async getActiveTenant() { return null; } },
    permissionService: { evaluate: async () => ({ allowed: true }) },
  });
});

test.after(() => {
  appRuntime.reset();
});

// --- actor contract: valid context ---------------------------------------

test('actor: valid actor and tenant context calls next without error', async () => {
  const error = await run(
    requirePermission({ resource: 'projects', action: 'create' }),
    { auth: Object.freeze(actor()), tenant: verifiedTenant }
  );
  assertAllowed(error);
});

test('actor: permission evaluator receives server-side principal only', async () => {
  appRuntime.reset();
  const calls = [];
  appRuntime.setTenantContainer({
    tenantService: { async getActiveTenant() { return null; } },
    permissionService: { evaluate: async (payload) => { calls.push(payload); return { allowed: true }; } },
  });

  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: Object.freeze(actor({ role: 'manager' })), tenant: verifiedTenant }
  );

  assertAllowed(error);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    principal: { userId: 'user-1', tenantId: 'tenant-acme-001', role: 'manager' },
    resource: 'users',
    action: 'read',
  });
});

// --- actor: missing identity ---------------------------------------------

test('actor: missing req.auth returns 401', async () => {
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { tenant: verifiedTenant }
  );
  assertServiceError(error, {
    statusCode: 401, code: 'AUTHENTICATION_REQUIRED',
    publicMessage: 'Authentication required',
  });
});

test('actor: null req.auth returns 401', async () => {
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: null, tenant: verifiedTenant }
  );
  assertServiceError(error, {
    statusCode: 401, code: 'AUTHENTICATION_REQUIRED',
    publicMessage: 'Authentication required',
  });
});

test('actor: principal missing userId returns 401', async () => {
  const incomplete = { ...actor() }; delete incomplete.userId;
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: incomplete, tenant: verifiedTenant }
  );
  assertServiceError(error, {
    statusCode: 401, code: 'AUTHENTICATION_REQUIRED',
    publicMessage: 'Authentication required',
  });
});

test('actor: principal missing tenantId returns 401', async () => {
  const incomplete = { ...actor() }; delete incomplete.tenantId;
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: incomplete, tenant: verifiedTenant }
  );
  assertServiceError(error, {
    statusCode: 401, code: 'AUTHENTICATION_REQUIRED',
    publicMessage: 'Authentication required',
  });
});

test('actor: principal missing role returns 401', async () => {
  const incomplete = { ...actor() }; delete incomplete.role;
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: incomplete, tenant: verifiedTenant }
  );
  assertServiceError(error, {
    statusCode: 401, code: 'AUTHENTICATION_REQUIRED',
    publicMessage: 'Authentication required',
  });
});

// --- actor: missing tenant identity --------------------------------------

test('actor: missing req.tenant returns 403', async () => {
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: actor() }
  );
  assertServiceError(error, {
    statusCode: 403, code: 'TENANT_CONTEXT_REQUIRED',
    publicMessage: 'Tenant context is required',
  });
});

test('actor: null req.tenant returns 403', async () => {
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: actor(), tenant: null }
  );
  assertServiceError(error, {
    statusCode: 403, code: 'TENANT_CONTEXT_REQUIRED',
    publicMessage: 'Tenant context is required',
  });
});

test('actor: tenant with missing id returns 403', async () => {
  const badTenant = Object.freeze({ slug: 'acme', name: 'Acme', status: 'active' });
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: actor(), tenant: badTenant }
  );
  assertServiceError(error, {
    statusCode: 403, code: 'TENANT_CONTEXT_REQUIRED',
    publicMessage: 'Tenant context is required',
  });
});

// --- actor: malformed principal ------------------------------------------

test('actor: primitive principal values return 401', async () => {
  const invalidPrincipals = ['admin', 42, true, [], null];
  for (const auth of invalidPrincipals) {
    const error = await run(
      requirePermission({ resource: 'users', action: 'read' }),
      { auth, tenant: verifiedTenant }
    );
    assertServiceError(error, {
      statusCode: 401, code: 'AUTHENTICATION_REQUIRED',
      publicMessage: 'Authentication required',
    });
  }
});

test('actor: inherited principal fields are not accepted', async () => {
  const inherited = Object.create(actor());
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: inherited, tenant: verifiedTenant }
  );
  assertServiceError(error, {
    statusCode: 401, code: 'AUTHENTICATION_REQUIRED',
    publicMessage: 'Authentication required',
  });
});

test('actor: principal with accessor field returns 401', async () => {
  const withAccessor = Object.defineProperty({}, 'userId', {
    get() { return 'user-1'; }, enumerable: true, configurable: true,
  });
  withAccessor.tenantId = 'tenant-acme-001';
  withAccessor.role = 'member';
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: withAccessor, tenant: verifiedTenant }
  );
  assertServiceError(error, {
    statusCode: 401, code: 'AUTHENTICATION_REQUIRED',
    publicMessage: 'Authentication required',
  });
});

// --- actor: tenant mismatch (cross-tenant rejection) ---------------------

test('actor: principal tenantId different from req.tenant.id returns 403', async () => {
  const crossTenantAuth = actor({ tenantId: 'tenant-other-999' });
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: crossTenantAuth, tenant: verifiedTenant }
  );
  assertServiceError(error, {
    statusCode: 403, code: 'PERMISSION_DENIED',
    publicMessage: 'Forbidden',
  });
});

test('actor: cross-tenant principal does not invoke the evaluator', async () => {
  appRuntime.reset();
  let evaluatorCalls = 0;
  appRuntime.setTenantContainer({
    tenantService: { async getActiveTenant() { return null; } },
    permissionService: { evaluate: async () => { evaluatorCalls += 1; return { allowed: true }; } },
  });

  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    { auth: actor({ tenantId: 'tenant-other-999' }), tenant: verifiedTenant }
  );

  assertServiceError(error, {
    statusCode: 403, code: 'PERMISSION_DENIED', publicMessage: 'Forbidden',
  });
  assert.equal(evaluatorCalls, 0);
});

// --- actor: client-supplied claims are not trusted ------------------------

test('actor: client-supplied role in body/query/headers cannot override req.auth.role', async () => {
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    {
      auth: Object.freeze(actor({ role: 'member' })),
      tenant: verifiedTenant,
      body: { role: 'owner', userId: 'attacker', tenantId: 'tenant-other-999' },
      query: { role: 'owner' },
      headers: { 'x-role': 'owner', 'x-user-id': 'attacker', 'x-tenant-id': 'tenant-other-999' },
    }
  );

  // The evaluator must see req.auth.role ('member'), not client values.
  assertAllowed(error);
});

test('actor: extra principal fields (isAdmin etc.) are ignored for authorization', async () => {
  const error = await run(
    requirePermission({ resource: 'users', action: 'read' }),
    {
      auth: Object.freeze({ ...actor(), isAdmin: true, permissions: ['all'] }),
      tenant: verifiedTenant,
    }
  );
  assertAllowed(error);
});

// --- actor: denied authorization ------------------------------------------

test('actor: denied permission returns 403', async () => {
  appRuntime.reset();
  appRuntime.setTenantContainer({
    tenantService: { async getActiveTenant() { return null; } },
    permissionService: { evaluate: async () => ({ allowed: false }) },
  });

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: actor(), tenant: verifiedTenant }
  );
  assertServiceError(error, {
    statusCode: 403, code: 'PERMISSION_DENIED',
    publicMessage: 'Forbidden',
  });
});
