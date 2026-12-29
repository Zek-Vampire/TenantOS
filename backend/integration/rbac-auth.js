'use strict';

// Service-only verification with real password and token services and fixture storage.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { createPasswordService } = require('../src/modules/auth/password');
const { runtimeFixture } = require('../tests/fixtures/rbac-runtime');

test('one access token follows current membership while Member retains profile access', async () => {
  const { a, b, hooks, database, master } = runtimeFixture();
  const tenantId = a.record.id;
  const userId = a.members[0].userId;
  const email = 'rbac@example.test';
  const password = randomBytes(32).toString('base64url');
  const passwordHash = await createPasswordService().hash(password);
  const account = { id: userId, email, status: 'active' };
  master.identityRepository.findByEmail = () => ({ ...account, passwordHash });
  master.identityRepository.findById = () => account;
  Object.assign(a.repositories.membershipRepository, {
    findByUserId: () => ({ tenantId, ...a.members[0] }), create: assert.fail,
  });
  let session;
  database.createSessionRepository = scope => {
    assert.equal(scope.tenantId, tenantId);
    return {
      create({ userId, expiresAt }) {
        session = { tenantId, userId, expiresAt, sessionId: 's', revokedAt: null };
        return session;
      },
      findById: () => session, findByRefreshTokenHash: assert.fail, rotate: assert.fail, revoke: assert.fail,
    };
  };

  const { authService, roleService, permissionService } = hooks().buildContainer({ masterConnection: {} });
  const { accessToken } = await authService.login({ tenantId, email, password });
  const authenticate = () => authService.authenticateAccessToken({ tenantId, accessToken });
  const manager = await authenticate();
  assert.deepEqual(Object.keys(manager).sort(), ['role', 'sessionId', 'tenantId', 'tokenId', 'userId']);
  const evaluate = ({ userId, tenantId, role }) => permissionService.evaluate({
    principal: { userId, tenantId, role }, resource: 'projects', action: 'create',
  });
  assert.deepEqual(await evaluate(manager), { allowed: true });
  await assert.rejects(authService.authenticateAccessToken({ tenantId: b.record.id, accessToken }),
    { code: 'AUTH_TENANT_MISMATCH' });
  await roleService.assignRole({ tenantId, userId, expectedRole: 'manager', roleKey: 'member' });
  assert.deepEqual(await evaluate(manager), { allowed: false });
  const member = await authenticate();
  assert.equal(member.role, 'member');
  assert.equal(member.sessionId, manager.sessionId);
  assert.deepEqual(await authService.getCurrentUser({ tenantId, userId }), { id: userId, email, role: 'member' });
  assert.deepEqual(await evaluate(member), { allowed: false });
  a.members[0].status = 'suspended';
  await assert.rejects(authenticate(), { code: 'AUTH_INVALID_CREDENTIALS' });
  assert.deepEqual(await evaluate(member), { allowed: false });
});
