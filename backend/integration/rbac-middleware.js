'use strict';

// Combined snapshot only. Real M1 middleware and M2 crypto with controlled persistence.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { createServices } = require('../src/services');
const { createPasswordService } = require('../src/modules/auth/password');
const { loadAuthConfig } = require('../src/config/runtime');
const { tenant } = require('../tests/fixtures/rbac');
const { authenticate } = require('../src/middleware/auth.middleware');
const { requirePermission } = require('../src/middleware/permission.middleware');
const { appRuntime } = require('../src/runtime/app-runtime');

test('M1 authenticate and requirePermission use M2 services and the current tenant membership', async t => {
  const key = () => randomBytes(32).toString('base64url');
  const tenantId = 'acme';
  const state = tenant(tenantId);
  const password = key();
  const email = 'rbac@example.test';
  const account = { id: 'u', email, status: 'active' };
  const passwordHash = await createPasswordService().hash(password);
  let session;
  const storage = {
    identityRepository: { findByEmail: () => ({ ...account, passwordHash }), findById: () => account, create: assert.fail },
    membershipRepositoryProvider: () => ({
      findByUserId: () => ({ tenantId, ...state.members[0] }), create: assert.fail,
    }),
    sessionRepositoryProvider: () => ({
      create(data) { session = { ...data, sessionId: 's', revokedAt: null }; return session; },
      findById: () => session, findByRefreshTokenHash: assert.fail, rotate: assert.fail, revoke: assert.fail,
    }),
  };
  const services = createServices({
    tenantRepository: { findBySlug: assert.fail }, brandingRepository: { findByTenantId: assert.fail },
    rbacRepositoryProvider: ({ tenantId: requested }) => {
      assert.equal(requested, tenantId);
      return state.repositories;
    },
  }, { storage, config: loadAuthConfig({ AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key() }) });
  appRuntime.setTenantContainer(Object.freeze(services));
  t.after(() => appRuntime.reset());
  const { accessToken } = await services.authService.login({ tenantId, email, password });
  const req = { tenant: Object.freeze({ id: tenantId, slug: 'acme', name: 'Acme', status: 'active' }),
    headers: { authorization: 'Bearer ' + accessToken } };
  const run = (middleware, input = req) => new Promise(resolve => middleware(input, {}, resolve));
  const gate = requirePermission({ resource: 'projects', action: 'create' });
  assert.equal((await run(gate)).code, 'AUTHENTICATION_REQUIRED');
  assert.equal(await run(authenticate), undefined);
  assert.deepEqual(Object.keys(req.auth).sort(), ['role', 'sessionId', 'tenantId', 'tokenId', 'userId']);
  assert.ok(Object.isFrozen(req.auth));
  assert.equal(await run(gate), undefined);
  assert.equal((await run(gate, { ...req, tenant: Object.freeze({ id: 'globex' }) })).code, 'PERMISSION_DENIED');
  await services.roleService.assignRole({ tenantId, userId: 'u', expectedRole: 'manager', roleKey: 'viewer' });
  assert.equal(req.auth.role, 'manager');
  assert.equal((await run(gate)).code, 'PERMISSION_DENIED');
  state.repositories.membershipRepository.findByUserAndTenant = () => { throw Error('private fixture detail'); };
  const failure = await run(gate);
  assert.equal(failure.code, 'AUTHORIZATION_SERVICE_ERROR');
  assert.equal(failure.statusCode, 500);
  assert.ok(!JSON.stringify(failure).includes('private fixture detail'));
});

test('permission middleware consumes the production hook container and fails closed without RBAC', async t => {
  const { runtimeFixture } = require('../tests/fixtures/rbac-runtime');
  const { hooks, a, b, selected } = runtimeFixture();
  const container = hooks().buildContainer({ masterConnection: {} });
  appRuntime.setTenantContainer(container);
  t.after(() => appRuntime.reset());
  const tenantId = a.record.id;
  const req = {
    tenant: Object.freeze({ id: tenantId }),
    auth: Object.freeze({ tenantId, userId: 'u', role: 'manager', sessionId: 's', tokenId: 't' }),
  };
  const gate = requirePermission({ resource: 'projects', action: 'create' });
  const run = input => new Promise(resolve => gate(input, {}, resolve));
  assert.equal((await run({ ...req, auth: { ...req.auth, tenantId: b.record.id } })).code, 'PERMISSION_DENIED');
  assert.deepEqual(selected, []);
  assert.equal(await run(req), undefined);
  await container.roleService.assignRole({ tenantId, userId: 'u', expectedRole: 'manager', roleKey: 'viewer' });
  assert.equal((await run(req)).code, 'PERMISSION_DENIED');
  appRuntime.reset();
  appRuntime.setTenantContainer(Object.freeze({ tenantService: container.tenantService }));
  assert.equal((await run(req)).code, 'AUTHORIZATION_SERVICE_ERROR');
});
