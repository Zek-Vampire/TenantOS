'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');
const { catalogue, defaultRoles } = require('../src/modules/rbac/policy');

const verifiedTenant = Object.freeze({
  id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
});

const principal = (overrides = {}) => ({
  userId: 'user-1',
  sessionId: 'session-1',
  tenantId: 'tenant-acme-001',
  role: 'owner',
  tokenId: 'token-1',
  ...overrides,
});

// --- Mock services -------------------------------------------------------

function createMockRoleService(overrides = {}) {
  const roles = new Map();
  const memberships = [{ userId: 'user-1', role: 'owner', status: 'active' }];

  for (const { key, name, permissionKeys } of defaultRoles) {
    roles.set(key, {
      _id: 'acme-' + key, key, name, description: '', revision: 0,
      isActive: true, isSystem: true, deletedAt: null, permissionKeys,
    });
  }

  const svc = {
    list: async () => ({ ok: true, data: [...roles.values()].filter(r => !r.deletedAt) }),
    findById: async ({ roleId }) => {
      const role = [...roles.values()].find(r => r._id === roleId || r.key === roleId);
      return { ok: true, data: role || null };
    },
    findRolePermissions: async ({ roleId }) => {
      const role = [...roles.values()].find(r => r._id === roleId || r.key === roleId);
      return { ok: true, data: { roleId, permissions: role ? [...role.permissionKeys] : [] } };
    },
    listMemberships: async () => ({ ok: true, data: { memberships: [...memberships] } }),
    create: async (input) => {
      // System keys are protected (checked before duplicates, like the real service)
      const { systemKeys } = require('../src/modules/rbac/policy');
      if (systemKeys.includes(input.key)) {
        throw new ServiceError({ code: 'ROLE_PROTECTED', statusCode: 403, message: 'Protected', publicMessage: 'Protected' });
      }
      if (roles.has(input.key)) {
        throw new ServiceError({ code: 'DUPLICATE_RECORD', statusCode: 409, message: 'Duplicate', publicMessage: 'Duplicate' });
      }
      const role = {
        _id: 'acme-' + input.key, key: input.key, name: input.name, description: input.description || '',
        revision: 0, isActive: true, isSystem: false, deletedAt: null,
      };
      roles.set(input.key, role);
      return { ok: true, data: role };
    },
    update: async (input) => {
      const role = [...roles.values()].find(r => r._id === input.roleId);
      if (!role) throw new ServiceError({ code: 'ROLE_NOT_FOUND', statusCode: 404, message: 'Not found', publicMessage: 'Not found' });
      if (role.revision !== input.expectedRevision) {
        throw new ServiceError({ code: 'ROLE_REVISION_CONFLICT', statusCode: 409, message: 'Conflict', publicMessage: 'Conflict' });
      }
      role.name = input.name;
      role.description = input.description ?? role.description;
      role.revision++;
      return { ok: true, data: role };
    },
    delete: async (input) => {
      const role = [...roles.values()].find(r => r._id === input.roleId);
      if (!role) throw new ServiceError({ code: 'ROLE_NOT_FOUND', statusCode: 404, message: 'Not found', publicMessage: 'Not found' });
      if (role.revision !== input.expectedRevision) {
        throw new ServiceError({ code: 'ROLE_REVISION_CONFLICT', statusCode: 409, message: 'Conflict', publicMessage: 'Conflict' });
      }
      role.isActive = false;
      role.deletedAt = new Date();
      role.revision++;
      return { ok: true, data: role };
    },
    assignPermissions: async (input) => {
      const role = [...roles.values()].find(r => r._id === input.roleId);
      if (!role) throw new ServiceError({ code: 'ROLE_NOT_FOUND', statusCode: 404, message: 'Not found', publicMessage: 'Not found' });
      if (role.revision !== input.expectedRevision) {
        throw new ServiceError({ code: 'ROLE_REVISION_CONFLICT', statusCode: 409, message: 'Conflict', publicMessage: 'Conflict' });
      }
      role.revision++;
      return { ok: true, data: role };
    },
    assignRole: async (input) => {
      if (!input.actingUserId) throw new ServiceError({ code: 'INVALID_RBAC_INPUT', statusCode: 400, message: 'Missing actingUserId', publicMessage: 'Missing actingUserId' });
      if (input.expectedRevision === undefined) throw new ServiceError({ code: 'INVALID_RBAC_INPUT', statusCode: 400, message: 'Missing expectedRevision', publicMessage: 'Missing expectedRevision' });
      const m = memberships.find(x => x.userId === input.userId);
      if (!m) throw new ServiceError({ code: 'MEMBERSHIP_NOT_FOUND', statusCode: 404, message: 'Not found', publicMessage: 'Not found' });
      if (input.roleKey === 'owner') throw new ServiceError({ code: 'ROLE_PROTECTED', statusCode: 403, message: 'Protected', publicMessage: 'Protected' });
      m.role = input.roleKey;
      m.revision++;
      return { ok: true, data: m };
    },
    ...overrides,
  };
  return svc;
}

function createMockAuthService(overrides = {}) {
  return {
    authenticateAccessToken: async ({ accessToken, tenantId }) => {
      if (accessToken === 'valid-token') {
        return principal({ tenantId });
      }
      throw new ServiceError({ code: 'INVALID_CREDENTIALS', statusCode: 401, message: 'Invalid', publicMessage: 'Authentication required' });
    },
    ...overrides,
  };
}

function createMockTenantService(overrides = {}) {
  return {
    getActiveTenant: async (slug) => {
      if (slug === 'acme') return verifiedTenant;
      throw new ServiceError({ code: 'TENANT_NOT_FOUND', statusCode: 404, message: 'Not found', publicMessage: 'Tenant not found' });
    },
    ...overrides,
  };
}

function createMockPermissionService(overrides = {}) {
  return {
    evaluate: async () => ({ allowed: true }),
    ...overrides,
  };
}

function installContainer({ roleService, authService, tenantService, permissionService } = {}) {
  appRuntime.reset();
  appRuntime.setTenantContainer({
    tenantService: tenantService || createMockTenantService(),
    authService: authService || createMockAuthService(),
    roleService: roleService || createMockRoleService(),
    permissionService: permissionService || createMockPermissionService(),
  });
}

function request(port, path, { host = 'acme.tenantos.local', method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port, path, method,
      headers: { Host: host, Connection: 'close', ...headers },
    }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => raw += chunk);
      res.on('end', () => {
        let parsed = raw;
        try { parsed = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, body: parsed, raw });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

async function withServer(run) {
  const server = app.listen(0);
  await once(server, 'listening');
  try { await run(server.address().port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test.beforeEach(() => { appRuntime.reset(); });
test.after(() => { appRuntime.reset(); });

// --- helpers -----------------------------------------------------------

function authHeaders(token = 'valid-token') {
  return { Authorization: `Bearer ${token}` };
}

function assertErrorEnvelope(response, expectedStatus, expectedCode, expectedMessage) {
  assert.equal(response.status, expectedStatus);
  assert.equal(response.body.success, false);
  assert.deepEqual(Object.keys(response.body).sort(), ['error', 'success']);
  assert.equal(response.body.error.code, expectedCode);
  assert.equal(response.body.error.message, expectedMessage);
}

// --- GET /api/v1/tenant/roles ------------------------------------------

test('RBAC API: GET /api/v1/tenant/roles lists roles for the authenticated tenant', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      headers: authHeaders(),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.ok(Array.isArray(response.body.data.roles));
    assert.equal(response.body.data.roles.length, 5);
    const keys = response.body.data.roles.map(r => r.key).sort();
    assert.deepEqual(keys, ['admin', 'manager', 'member', 'owner', 'viewer']);
  });
});

test('RBAC API: GET /api/v1/tenant/roles excludes deleted roles', async () => {
  const roleService = createMockRoleService();
  await roleService.create({ tenantId: 'tenant-acme-001', key: 'temp', name: 'Temp' });
  await roleService.delete({ tenantId: 'tenant-acme-001', roleId: 'acme-temp', expectedRevision: 0 });
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      headers: authHeaders(),
    });
    assert.equal(response.status, 200);
    const keys = response.body.data.roles.map(r => r.key);
    assert.equal(keys.includes('temp'), false);
  });
});

test('RBAC API: GET /api/v1/tenant/roles without authentication returns 401', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles');
    // authenticate middleware returns UNAUTHORIZED for missing credentials
    assertErrorEnvelope(response, 401, 'UNAUTHORIZED', 'Authentication required');
  });
});

test('RBAC API: GET /api/v1/tenant/roles with insufficient permission returns 403', async () => {
  installContainer({
    permissionService: createMockPermissionService({ evaluate: async () => ({ allowed: false }) }),
  });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      headers: authHeaders(),
    });
    assertErrorEnvelope(response, 403, 'PERMISSION_DENIED', 'Forbidden');
  });
});

test('RBAC API: GET /api/v1/tenant/roles with missing tenant context returns 400', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      host: 'tenantos.local',
      headers: authHeaders(),
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'TENANT_REQUIRED');
  });
});

test('RBAC API: GET /api/v1/tenant/roles with cross-tenant principal returns 401', async () => {
  installContainer({
    authService: createMockAuthService({
      authenticateAccessToken: async () => principal({ tenantId: 'tenant-other-999' }),
    }),
  });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      headers: authHeaders(),
    });
    assertErrorEnvelope(response, 401, 'UNAUTHORIZED', 'Authentication required');
  });
});

// --- GET /api/v1/tenant/roles/:roleId ----------------------------------

test('RBAC API: GET /api/v1/tenant/roles/:roleId returns role details', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-owner', {
      headers: authHeaders(),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.role.key, 'owner');
    assert.equal(response.body.data.role.isSystem, true);
  });
});

test('RBAC API: GET /api/v1/tenant/roles/:roleId with invalid roleId returns 400', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/' + encodeURIComponent('Invalid Role!'), {
      headers: authHeaders(),
    });
    assertErrorEnvelope(response, 400, 'VALIDATION_ERROR', '"roleId" has an invalid format');
  });
});

test('RBAC API: GET /api/v1/tenant/roles/:roleId not found returns 404', async () => {
  const roleService = createMockRoleService({
    findById: async () => {
      throw new ServiceError({ code: 'ROLE_NOT_FOUND', statusCode: 404, message: 'Not found', publicMessage: 'Not found' });
    },
  });
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-nonexistent', {
      headers: authHeaders(),
    });
    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'ROLE_NOT_FOUND');
  });
});

// --- POST /api/v1/tenant/roles -----------------------------------------

test('RBAC API: POST /api/v1/tenant/roles creates a custom role', async () => {
  const roleService = createMockRoleService();
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { key: 'billing-manager', name: 'Billing Manager' },
    });
    assert.equal(response.status, 201);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.role.key, 'billing-manager');
    assert.equal(response.body.data.role.name, 'Billing Manager');
    assert.equal(response.body.data.role.isSystem, false);
  });
});

test('RBAC API: POST /api/v1/tenant/roles with system role key returns 403', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { key: 'owner', name: 'Owner' },
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'ROLE_PROTECTED');
  });
});

test('RBAC API: POST /api/v1/tenant/roles with duplicate key returns 409', async () => {
  const roleService = createMockRoleService({
    create: async () => {
      throw new ServiceError({ code: 'DUPLICATE_RECORD', statusCode: 409, message: 'Duplicate', publicMessage: 'Duplicate' });
    },
  });
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { key: 'manager', name: 'Manager' },
    });
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'DUPLICATE_RECORD');
  });
});

test('RBAC API: POST /api/v1/tenant/roles with invalid key format returns 400', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { key: 'Invalid Key!', name: 'Test' },
    });
    assertErrorEnvelope(response, 400, 'VALIDATION_ERROR', '"key" has an invalid format');
  });
});

test('RBAC API: POST /api/v1/tenant/roles without required name returns 400', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { key: 'test-role' },
    });
    assertErrorEnvelope(response, 400, 'VALIDATION_ERROR', '"name" is required');
  });
});

// --- PATCH /api/v1/tenant/roles/:roleId --------------------------------

test('RBAC API: PATCH /api/v1/tenant/roles/:roleId updates a role', async () => {
  const roleService = createMockRoleService();
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-manager', {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { name: 'Updated Manager', expectedRevision: '0' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.role.name, 'Updated Manager');
    assert.equal(response.body.data.role.revision, 1);
  });
});

test('RBAC API: PATCH /api/v1/tenant/roles/:roleId with wrong revision returns 409', async () => {
  const roleService = createMockRoleService();
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-manager', {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { name: 'Updated Manager', expectedRevision: '999' },
    });
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'ROLE_REVISION_CONFLICT');
  });
});

test('RBAC API: PATCH /api/v1/tenant/roles/:roleId for system role returns 403', async () => {
  const roleService = createMockRoleService({
    update: async () => {
      throw new ServiceError({ code: 'ROLE_PROTECTED', statusCode: 403, message: 'Protected', publicMessage: 'Protected' });
    },
  });
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-owner', {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { name: 'Changed', expectedRevision: '0' },
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'ROLE_PROTECTED');
  });
});

// --- DELETE /api/v1/tenant/roles/:roleId -------------------------------

test('RBAC API: DELETE /api/v1/tenant/roles/:roleId deactivates a role', async () => {
  const roleService = createMockRoleService();
  await roleService.create({ tenantId: 'tenant-acme-001', key: 'temp', name: 'Temp' });
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-temp?expectedRevision=0', {
      method: 'DELETE',
      headers: authHeaders(),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.role.isActive, false);
  });
});

test('RBAC API: DELETE /api/v1/tenant/roles/:roleId for system role returns 403', async () => {
  const roleService = createMockRoleService({
    delete: async () => {
      throw new ServiceError({ code: 'ROLE_PROTECTED', statusCode: 403, message: 'Protected', publicMessage: 'Protected' });
    },
  });
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-owner?expectedRevision=0', {
      method: 'DELETE',
      headers: authHeaders(),
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'ROLE_PROTECTED');
  });
});

// --- GET /api/v1/tenant/permissions ------------------------------------

test('RBAC API: GET /api/v1/tenant/permissions lists the permission catalogue', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/permissions', {
      headers: authHeaders(),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.ok(Array.isArray(response.body.data.permissions));
    assert.equal(response.body.data.permissions.length, catalogue.length);
    const first = response.body.data.permissions[0];
    assert.equal(Object.keys(first).sort().join(','), ['action', 'key', 'resource'].join(','));
  });
});

// --- GET /api/v1/tenant/roles/:roleId/permissions ----------------------

test('RBAC API: GET /api/v1/tenant/roles/:roleId/permissions returns role permissions', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-manager/permissions', {
      headers: authHeaders(),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.roleId, 'acme-manager');
    assert.ok(Array.isArray(response.body.data.permissions));
    assert.ok(response.body.data.permissions.includes('projects.read'));
  });
});

// --- POST /api/v1/tenant/roles/:roleId/permissions ---------------------

test('RBAC API: POST /api/v1/tenant/roles/:roleId/permissions assigns permissions', async () => {
  const roleService = createMockRoleService();
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-manager/permissions', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { expectedRevision: '0', permissionIds: ['acme-users.read'] },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  });
});

test('RBAC API: POST /api/v1/tenant/roles/:roleId/permissions with empty permissionIds returns 400', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-manager/permissions', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { expectedRevision: '0', permissionIds: [] },
    });
    assertErrorEnvelope(response, 400, 'VALIDATION_ERROR', 'permissionIds must be a non-empty array of non-empty strings');
  });
});

test('RBAC API: POST /api/v1/tenant/roles/:roleId/permissions with duplicates returns 400', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles/acme-manager/permissions', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { expectedRevision: '0', permissionIds: ['acme-users.read', 'acme-users.read'] },
    });
    assertErrorEnvelope(response, 400, 'VALIDATION_ERROR', 'permissionIds contains duplicate entries');
  });
});

// --- GET /api/v1/tenant/memberships ------------------------------------

test('RBAC API: GET /api/v1/tenant/memberships lists tenant memberships', async () => {
  installContainer();
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/memberships', {
      headers: authHeaders(),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.ok(Array.isArray(response.body.data.memberships));
    assert.equal(response.body.data.memberships.length, 1);
    assert.equal(response.body.data.memberships[0].userId, 'user-1');
    assert.equal(response.body.data.memberships[0].role, 'owner');
    assert.equal(response.body.data.memberships[0].status, 'active');
  });
});

// --- PATCH /api/v1/tenant/memberships/:userId --------------------------

test('RBAC API: PATCH /api/v1/tenant/memberships/:userId updates membership role', async () => {
  const roleService = createMockRoleService();
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/memberships/user-1', {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { role: 'admin', expectedRole: 'owner', expectedRevision: '0' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.membership.role, 'admin');
  });
});

test('RBAC API: PATCH /api/v1/tenant/memberships/:userId assigning owner returns 403', async () => {
  const roleService = createMockRoleService();
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/memberships/user-1', {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { role: 'owner', expectedRole: 'member', expectedRevision: '0' },
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'ROLE_PROTECTED');
  });
});

test('RBAC API: PATCH /api/v1/tenant/memberships/:userId not found returns 404', async () => {
  const roleService = createMockRoleService({
    assignRole: async (input) => {
      if (!input.actingUserId) throw new ServiceError({ code: 'INVALID_RBAC_INPUT', statusCode: 400, message: 'Missing actingUserId', publicMessage: 'Missing actingUserId' });
      if (input.expectedRevision === undefined) throw new ServiceError({ code: 'INVALID_RBAC_INPUT', statusCode: 400, message: 'Missing expectedRevision', publicMessage: 'Missing expectedRevision' });
      throw new ServiceError({ code: 'MEMBERSHIP_NOT_FOUND', statusCode: 404, message: 'Not found', publicMessage: 'Not found' });
    },
  });
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/memberships/unknown-user', {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: { role: 'admin', expectedRole: 'owner', expectedRevision: '0' },
    });
    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'MEMBERSHIP_NOT_FOUND');
  });
});

// --- service failure -----------------------------------------------------

test('RBAC API: role service failure returns 503', async () => {
  const roleService = createMockRoleService({
    list: async () => {
      throw new ServiceError({ code: 'DATABASE_OPERATION_FAILED', statusCode: 503, message: 'DB failed', publicMessage: 'Authorization unavailable' });
    },
  });
  installContainer({ roleService });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      headers: authHeaders(),
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, 'DATABASE_OPERATION_FAILED');
  });
});

test('RBAC API: missing role service returns 503', async () => {
  appRuntime.reset();
  appRuntime.setTenantContainer({
    tenantService: createMockTenantService(),
    authService: createMockAuthService(),
    permissionService: createMockPermissionService(),
  });
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/roles', {
      headers: authHeaders(),
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, 'SERVICE_CONFIGURATION_ERROR');
  });
});
