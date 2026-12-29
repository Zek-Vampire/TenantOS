'use strict';

// backend/src/modules/rbac/actor-service.test.js
//
// Tests for actor-service.js:
// - Actor context construction from auth + tenant
// - Client-supplied tenant ID override rejection
// - Cross-tenant rejection
// - Suspended tenant rejection
// - Missing auth rejection
// - Missing tenant rejection
// - Permission evaluation integration
// - Permission denied rejection
//
// Run with: node --test backend/src/modules/rbac/actor-service.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildActor,
  isVerifiedActor,
  requirePermission,
  requireActorCanManageRoles,
  requireActorCanManagePermissions,
  requireActorCanManageMemberships,
  requireActorCanReadMemberships,
} = require('./actor-service');

const { ServiceError } = require('../../utils/service-error');

// ---- Test helpers ----

function makeAuth(overrides = {}) {
  return Object.freeze({
    userId: 'user-1',
    sessionId: 'session-1',
    tenantId: 'tenant-1',
    role: 'admin',
    tokenId: 'token-1',
    ...overrides,
  });
}

function makeTenant(overrides = {}) {
  return Object.freeze({
    id: 'tenant-1',
    slug: 'acme',
    name: 'Acme Corp',
    status: 'active',
    ...overrides,
  });
}

function makePermissionService(allow = true, shouldThrow = false) {
  return {
    evaluate: async () => {
      if (shouldThrow) throw new Error('Service error');
      return { allowed: allow };
    },
  };
}

// ---- Tests ----

test('buildActor: creates verified actor from auth and tenant', () => {
  const auth = makeAuth();
  const tenant = makeTenant();
  const actor = buildActor(auth, tenant);

  assert.strictEqual(actor.userId, 'user-1');
  assert.strictEqual(actor.sessionId, 'session-1');
  assert.strictEqual(actor.tenantId, 'tenant-1');
  assert.strictEqual(actor.role, 'admin');
  assert.strictEqual(actor.tokenId, 'token-1');
  assert.strictEqual(actor.tenantSlug, 'acme');
  assert.strictEqual(actor.tenantName, 'Acme Corp');
  assert.strictEqual(actor.tenantStatus, 'active');
  assert.ok(isVerifiedActor(actor));
  assert.ok(Object.isFrozen(actor));
});

test('buildActor: rejects missing auth', () => {
  assert.throws(() => buildActor(null, makeTenant()), {
    code: 'AUTHENTICATION_REQUIRED',
    statusCode: 401,
  });
});

test('buildActor: rejects missing tenant', () => {
  assert.throws(() => buildActor(makeAuth(), null), {
    code: 'TENANT_CONTEXT_REQUIRED',
    statusCode: 403,
  });
});

test('buildActor: rejects client-supplied tenant ID override', () => {
  const auth = makeAuth({ tenantId: 'tenant-2' });
  const tenant = makeTenant({ id: 'tenant-1' });

  assert.throws(() => buildActor(auth, tenant), {
    code: 'TENANT_SCOPE_VIOLATION',
    statusCode: 403,
  });
});

test('buildActor: rejects suspended tenant', () => {
  const auth = makeAuth();
  const tenant = makeTenant({ status: 'suspended' });

  assert.throws(() => buildActor(auth, tenant), {
    code: 'TENANT_SUSPENDED',
    statusCode: 403,
  });
});

test('buildActor: rejects auth with missing fields', () => {
  const auth = Object.freeze({ userId: 'user-1' }); // missing sessionId, tenantId, role, tokenId
  const tenant = makeTenant();

  assert.throws(() => buildActor(auth, tenant), {
    code: 'AUTHENTICATION_REQUIRED',
    statusCode: 401,
  });
});

test('buildActor: rejects non-frozen tenant', () => {
  const auth = makeAuth();
  const tenant = { id: 'tenant-1', slug: 'acme', name: 'Acme', status: 'active' }; // not frozen

  assert.throws(() => buildActor(auth, tenant), {
    code: 'TENANT_CONTEXT_REQUIRED',
    statusCode: 403,
  });
});

test('isVerifiedActor: returns true for valid actor', () => {
  const actor = buildActor(makeAuth(), makeTenant());
  assert.ok(isVerifiedActor(actor));
});

test('isVerifiedActor: returns false for null', () => {
  assert.ok(!isVerifiedActor(null));
});

test('isVerifiedActor: returns false for missing fields', () => {
  const actor = Object.freeze({ userId: 'user-1' });
  assert.ok(!isVerifiedActor(actor));
});

test('requirePermission: allows when evaluation returns allowed true', async () => {
  const actor = buildActor(makeAuth(), makeTenant());
  const service = makePermissionService(true);

  await assert.doesNotReject(
    requirePermission(actor, service, 'roles', 'read')
  );
});

test('requirePermission: rejects when evaluation returns allowed false', async () => {
  const actor = buildActor(makeAuth(), makeTenant());
  const service = makePermissionService(false);

  await assert.rejects(
    requirePermission(actor, service, 'roles', 'read'),
    { code: 'PERMISSION_DENIED', statusCode: 403 }
  );
});

test('requirePermission: rejects when service throws', async () => {
  const actor = buildActor(makeAuth(), makeTenant());
  const service = makePermissionService(true, true);

  await assert.rejects(
    requirePermission(actor, service, 'roles', 'read'),
    { code: 'AUTHORIZATION_SERVICE_ERROR', statusCode: 500 }
  );
});

test('requirePermission: rejects when service returns malformed result', async () => {
  const actor = buildActor(makeAuth(), makeTenant());
  const service = { evaluate: async () => ({ ok: true }) };

  await assert.rejects(
    requirePermission(actor, service, 'roles', 'read'),
    { code: 'AUTHORIZATION_SERVICE_ERROR', statusCode: 500 }
  );
});

test('requireActorCanManageRoles: requires roles.manage permission', async () => {
  const actor = buildActor(makeAuth(), makeTenant());
  const service = makePermissionService(false);

  await assert.rejects(
    requireActorCanManageRoles(actor, service),
    { code: 'PERMISSION_DENIED', statusCode: 403 }
  );
});

test('requireActorCanManagePermissions: requires roles.assign permission', async () => {
  const actor = buildActor(makeAuth(), makeTenant());
  const service = makePermissionService(false);

  await assert.rejects(
    requireActorCanManagePermissions(actor, service),
    { code: 'PERMISSION_DENIED', statusCode: 403 }
  );
});

test('requireActorCanManageMemberships: requires users.update permission', async () => {
  const actor = buildActor(makeAuth(), makeTenant());
  const service = makePermissionService(false);

  await assert.rejects(
    requireActorCanManageMemberships(actor, service),
    { code: 'PERMISSION_DENIED', statusCode: 403 }
  );
});

test('requireActorCanReadMemberships: requires users.read permission', async () => {
  const actor = buildActor(makeAuth(), makeTenant());
  const service = makePermissionService(false);

  await assert.rejects(
    requireActorCanReadMemberships(actor, service),
    { code: 'PERMISSION_DENIED', statusCode: 403 }
  );
});

test('requirePermission: passes through ServiceError', async () => {
  const actor = buildActor(makeAuth(), makeTenant());
  const service = {
    evaluate: async () => {
      throw new ServiceError({
        code: 'RBAC_CONFIGURATION_ERROR',
        statusCode: 500,
        message: 'Config error',
        publicMessage: 'Authorization unavailable',
      });
    },
  };

  await assert.rejects(
    requirePermission(actor, service, 'roles', 'read'),
    { code: 'RBAC_CONFIGURATION_ERROR', statusCode: 500 }
  );
});
