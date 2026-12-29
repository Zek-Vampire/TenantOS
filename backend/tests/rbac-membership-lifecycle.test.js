'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { randomBytes, randomUUID } = require('node:crypto');
const mongoose = require('../../database/node_modules/mongoose');

const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { createDatabaseHooks } = require('../src/tenant-integration');
const { loadBackendConfig } = require('../src/config/runtime');
const { createPasswordService } = require('../src/modules/auth/password');
const { catalogue } = require('../src/modules/rbac/policy');

const TENANT_A = '1'.repeat(24);
const TENANT_B = '2'.repeat(24);
const ACTOR_ID = 'a'.repeat(24);
const TARGET_ID = 'b'.repeat(24);
const TARGET_B_ID = 'c'.repeat(24);
const SUSPENDED_ID = 'd'.repeat(24);
const REMOVE_ID = 'e'.repeat(24);

const ACTOR_EMAIL = 'actor@example.com';
const TARGET_EMAIL = 'target@example.com';
const TARGET_B_EMAIL = 'target-b@example.com';
const SUSPENDED_EMAIL = 'suspended@example.com';
const REMOVE_EMAIL = 'remove@example.com';
const PASSWORD = 'correct horse battery staple';
const passwordHashPromise = createPasswordService().hash(PASSWORD);

const key = () => randomBytes(32).toString('base64url');
const config = loadBackendConfig({
  NODE_ENV: 'test',
  CLIENT_URL: 'https://client.example',
  PORT: '5000',
  MONGO_URI: 'mongodb://registry.example',
  MONGO_DB_NAME: 'registry',
  AUTH_JWT_SECRET: key(),
  AUTH_REFRESH_TOKEN_PEPPER: key(),
});

function collection(rows = []) {
  const matches = (row, filter) => Object.entries(filter).every(([field, value]) => {
    if (value && typeof value === 'object' && Array.isArray(value.$in)) {
      return value.$in.some(item => String(row[field]) === String(item));
    }
    if (value && typeof value === 'object' && value.$in) return false;
    return String(row[field]) === String(value);
  });
  return {
    rows,
    async findOne(filter) {
      return rows.find(row => matches(row, filter)) ?? null;
    },
    find(filter) {
      const selected = rows.filter(row => !filter || matches(row, filter));
      return {
        sortSpec: null,
        sort(spec) { this.sortSpec = spec; return this; },
        async toArray() {
          const copy = selected.map(row => ({ ...row }));
          if (this.sortSpec) {
            const [[field, direction]] = Object.entries(this.sortSpec);
            copy.sort((left, right) =>
              String(left[field]).localeCompare(String(right[field])) * direction);
          }
          return copy;
        },
      };
    },
    async countDocuments(filter) {
      return rows.filter(row => !filter || matches(row, filter)).length;
    },
    async findOneAndUpdate(filter, update) {
      const row = rows.find(item => matches(item, filter));
      if (!row) return null;
      Object.assign(row, update.$set ?? {});
      return { ...row };
    },
    async deleteOne(filter) {
      const index = rows.findIndex(item => matches(item, filter));
      if (index < 0) return { deletedCount: 0 };
      rows.splice(index, 1);
      return { deletedCount: 1 };
    },
    async insertOne(document) {
      rows.push({ ...document });
      return { insertedId: document._id };
    },
  };
}

function seedTenant(tenantId, slug, databaseName, memberships) {
  const now = new Date(1);
  const roleId = new mongoose.Types.ObjectId();
  const permissions = catalogue.map(permission => ({
    _id: new mongoose.Types.ObjectId(),
    key: permission.key,
    resource: permission.resource,
    action: permission.action,
  }));
  const roles = [{
    _id: roleId,
    key: 'owner',
    name: 'Owner',
    description: '',
    isSystem: true,
    isActive: true,
    revision: 0,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  }];
  const grants = permissions.map(permission => ({
    _id: new mongoose.Types.ObjectId(),
    roleId,
    permissionId: permission._id,
    createdAt: now,
    updatedAt: now,
  }));
  const sessions = [];
  return {
    record: {
      id: tenantId,
      slug,
      name: `${slug} tenant`,
      status: 'active',
      frontendOrigin: `https://${slug}.example.com`,
      _internal: { database: databaseName },
    },
    memberships: memberships.map(member => ({ ...member })),
    sessions,
    roles,
    permissions,
    grants,
    models: {
      Role: { modelName: 'Role' },
      Permission: { modelName: 'Permission' },
      RolePermission: { modelName: 'RolePermission' },
      Membership: { modelName: 'Membership' },
      Session: {
        modelName: 'Session',
        collection: { name: 'sessions' },
        schema: {
          path: name => ['userId', 'revokedAt'].includes(name) ? {} : null,
        },
      },
    },
  };
}

function createFakeSessionRepository(state, tenantId) {
  const copy = row => (row ? { ...row } : null);
  return {
    async create({ tenantId: requested, userId, refreshTokenHash, expiresAt }) {
      assert.equal(requested, tenantId);
      const session = {
        tenantId,
        userId,
        sessionId: randomUUID(),
        refreshTokenHash,
        expiresAt: new Date(expiresAt),
        revokedAt: null,
      };
      state.sessions.push(session);
      return copy(session);
    },
    async findById({ tenantId: requested, sessionId }) {
      assert.equal(requested, tenantId);
      return copy(state.sessions.find(session => session.sessionId === sessionId));
    },
    async findByRefreshTokenHash({ tenantId: requested, refreshTokenHash }) {
      assert.equal(requested, tenantId);
      return copy(state.sessions.find(session => session.refreshTokenHash === refreshTokenHash));
    },
    async rotate({ tenantId: requested, sessionId, oldTokenHash, newTokenHash, expiresAt }) {
      assert.equal(requested, tenantId);
      const session = state.sessions.find(row => row.sessionId === sessionId);
      if (!session || session.revokedAt !== null ||
          session.refreshTokenHash !== oldTokenHash ||
          new Date(session.expiresAt).getTime() !== new Date(expiresAt).getTime() ||
          new Date(session.expiresAt).getTime() <= Date.now()) return null;
      session.refreshTokenHash = newTokenHash;
      return copy(session);
    },
    async revoke({ tenantId: requested, sessionId }) {
      assert.equal(requested, tenantId);
      const session = state.sessions.find(row => row.sessionId === sessionId);
      if (!session || session.revokedAt !== null) return null;
      session.revokedAt = new Date();
      return copy(session);
    },
  };
}

async function createHarness() {
  const passwordHash = await passwordHashPromise;
  const states = new Map([
    [TENANT_A, seedTenant(TENANT_A, 'acme', 'tenant_acme', [
      { userId: ACTOR_ID, role: 'owner', status: 'active' },
      { userId: TARGET_ID, role: 'member', status: 'active' },
      { userId: SUSPENDED_ID, role: 'member', status: 'suspended' },
      { userId: REMOVE_ID, role: 'member', status: 'active' },
    ])],
    [TENANT_B, seedTenant(TENANT_B, 'globex', 'tenant_globex', [
      { userId: ACTOR_ID, role: 'owner', status: 'active' },
      { userId: TARGET_B_ID, role: 'member', status: 'active' },
    ])],
  ]);
  const identities = new Map([
    [ACTOR_ID, { id: ACTOR_ID, email: ACTOR_EMAIL, status: 'active', passwordHash }],
    [TARGET_ID, { id: TARGET_ID, email: TARGET_EMAIL, status: 'active', passwordHash }],
    [TARGET_B_ID, { id: TARGET_B_ID, email: TARGET_B_EMAIL, status: 'active', passwordHash }],
    [SUSPENDED_ID, { id: SUSPENDED_ID, email: SUSPENDED_EMAIL, status: 'active', passwordHash }],
    [REMOVE_ID, { id: REMOVE_ID, email: REMOVE_EMAIL, status: 'active', passwordHash }],
  ]);
  const bySlug = new Map(Array.from(states.values()).map(state => [state.record.slug, state]));
  const master = {
    tenantRepository: {
      async findById({ tenantId }) {
        return states.get(tenantId)?.record ?? null;
      },
      async findBySlug(slug) {
        return bySlug.get(slug)?.record ?? null;
      },
    },
    tenantBrandingRepository: { findByTenantId: async () => null },
    identityRepository: {
      async findById({ userId }) {
        return identities.get(userId) ?? null;
      },
      async findByEmail({ email }) {
        return Array.from(identities.values()).find(identity => identity.email === email) ?? null;
      },
      async create() { throw new Error('identity creation is not used in this test'); },
    },
  };
  const membershipByTenant = state => ({
    async findByUserId({ tenantId, userId }) {
      assert.equal(tenantId, state.record.id);
      const row = state.memberships.find(member => member.userId === userId);
      return row ? { tenantId, ...row } : null;
    },
    async create() { throw new Error('membership create is not used in this test'); },
  });
  const createAuthStorage = () => ({
    identityRepository: master.identityRepository,
    membershipRepositoryProvider: async ({ tenantId }) => membershipByTenant(states.get(tenantId)),
    sessionRepositoryProvider: async ({ tenantId }) => createFakeSessionRepository(states.get(tenantId), tenantId),
    registrationPolicy: () => ({ allowed: false }),
    async withRegistration() { throw new Error('registration is not used in this test'); },
  });
  const createRbacStorage = ({ tenantId }) => {
    const state = states.get(tenantId);
    const collections = {
      roles: collection(state.roles),
      permissions: collection(state.permissions),
      grants: collection(state.grants),
      memberships: collection(state.memberships),
    };
    return {
      async initialize() {
        return { ok: true, data: { roles: 5, permissions: 20, associations: 50 } };
      },
      async read(input, work) {
        assert.equal(input.tenantId, tenantId);
        return work(collections);
      },
      async write(input, work) {
        assert.equal(input.tenantId, tenantId);
        const transactionSession = { id: 'transaction-session' };
        const sessionCollection = {
          async updateMany(filter, update, options) {
            assert.strictEqual(options?.session, transactionSession);
            let modifiedCount = 0;
            for (const session of state.sessions) {
              if (session.userId === filter.userId && session.revokedAt === filter.revokedAt) {
                session.revokedAt = update.$set.revokedAt;
                modifiedCount += 1;
              }
            }
            return { acknowledged: true, modifiedCount };
          },
        };
        return work({
          ...collections,
          sessions: sessionCollection,
          session: transactionSession,
        });
      },
    };
  };
  const database = {
    createMasterDatabaseProvider: () => master,
    createTenantModelRegistry: ({ modelDefinitions }) => modelDefinitions,
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: () => ({
      getTenantModels(record) {
        const state = Array.from(states.values()).find(item => item.record.id === record.id);
        return state.models;
      },
      getProvisioningTenantModels(record) {
        return database.createTenantDatabaseProvider().getTenantModels(record);
      },
      stopAcceptingNewConnections() {},
      closeAll() {},
    }),
    createRbacStorage,
    closeMasterDatabase: async () => {},
  };
  const masterConnection = { readyState: 1, db: { databaseName: 'registry' }, getClient: () => ({}) };
  const hooks = createDatabaseHooks(database, config, [], createAuthStorage, undefined, undefined,
    { allowLegacyRbac: false });
  const container = hooks.buildContainer({ masterConnection });
  return { container, states, tenantIdA: TENANT_A, tenantIdB: TENANT_B };
}

function request(port, path, { host = 'acme.tenantos.local', headers = {}, body, method = 'GET', token } = {}) {
  return new Promise((resolve, reject) => {
    const allHeaders = { Host: host, Connection: 'close', ...headers };
    if (token !== undefined) allHeaders.Authorization = `Bearer ${token}`;
    if (body !== undefined) {
      allHeaders['Content-Type'] = 'application/json';
      allHeaders['Content-Length'] = Buffer.byteLength(body);
    }
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: allHeaders }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let parsed = raw;
        try { parsed = JSON.parse(raw); } catch { parsed = raw; }
        resolve({ status: res.statusCode, body: parsed, raw });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

async function withHarness(run, transformContainer = container => container) {
  const harness = await createHarness();
  appRuntime.reset();
  appRuntime.setTenantContainer(transformContainer(harness.container));
  const server = app.listen(0);
  await once(server, 'listening');
  try {
    await run({ ...harness, port: server.address().port });
  } finally {
    await new Promise(resolve => server.close(resolve));
    appRuntime.reset();
  }
}

async function login(container, tenantId, email) {
  return container.authService.login({ tenantId, email, password: PASSWORD });
}

test('membership provider is exposed and GET listing works with the composed production provider', async () => {
  await withHarness(async ({ container, port, states }) => {
    assert.equal(typeof container.rbacRepositoryProvider, 'function');

    const actor = await login(container, TENANT_A, ACTOR_EMAIL);
    const all = await request(port, '/api/v1/rbac/memberships', { token: actor.accessToken });
    assert.equal(all.status, 200);
    assert.equal(all.body.success, true);
    assert.equal(all.body.data.total, 4);
    assert.deepEqual(
      all.body.data.items.map(item => item.status).sort(),
      ['active', 'active', 'active', 'suspended']
    );
    assert.ok(all.body.data.items.some(item => item.id === TARGET_ID));
    assert.ok(all.body.data.items.some(item => item.status === 'suspended'));

    const active = await request(port, '/api/v1/rbac/memberships?status=active', {
      token: actor.accessToken,
    });
    assert.equal(active.status, 200);
    assert.equal(active.body.data.total, 3);
    assert.ok(active.body.data.items.every(item => item.status === 'active'));

    const suspended = await request(port, '/api/v1/rbac/memberships?status=suspended', {
      token: actor.accessToken,
    });
    assert.equal(suspended.status, 200);
    assert.equal(suspended.body.data.total, 1);
    assert.equal(suspended.body.data.items[0].id, SUSPENDED_ID);

    const actorB = await login(container, TENANT_B, ACTOR_EMAIL);
    const tenantB = await request(port, '/api/v1/rbac/memberships', {
      host: 'globex.tenantos.local',
      token: actorB.accessToken,
    });
    assert.equal(tenantB.status, 200);
    assert.equal(tenantB.body.data.total, 2);
    assert.ok(tenantB.body.data.items.some(item => item.id === TARGET_B_ID));
    assert.ok(tenantB.body.data.items.every(item => item.id !== TARGET_ID));

    const crossHost = await request(port, '/api/v1/rbac/memberships', {
      host: 'globex.tenantos.local',
      token: actor.accessToken,
    });
    assert.equal(crossHost.status, 401);
    assert.equal(crossHost.body.error.code, 'UNAUTHORIZED');
    assert.equal(states.get(TENANT_A).memberships.length, 4);
    assert.equal(states.get(TENANT_B).memberships.length, 2);
  });
});

test('PATCH membership status works with the composed provider and protects the last active owner', async () => {
  await withHarness(async ({ container, port, states }) => {
    const actor = await login(container, TENANT_A, ACTOR_EMAIL);
    const target = await login(container, TENANT_A, TARGET_EMAIL);
    const targetB = await login(container, TENANT_B, TARGET_B_EMAIL);

    const suspended = await request(port, `/api/v1/rbac/memberships/${TARGET_ID}`, {
      method: 'PATCH',
      token: actor.accessToken,
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(suspended.status, 200);
    assert.equal(suspended.body.data.membership.status, 'suspended');
    assert.equal(suspended.body.data.membership.userId, TARGET_ID);

    const stateA = states.get(TENANT_A);
    const stateB = states.get(TENANT_B);
    assert.equal(stateA.memberships.find(m => m.userId === TARGET_ID).status, 'suspended');
    assert.ok(stateA.sessions.find(s => s.userId === TARGET_ID).revokedAt instanceof Date);
    assert.equal(stateB.sessions.find(s => s.userId === TARGET_B_ID).revokedAt, null);
    assert.ok(stateA.sessions.find(s => s.userId === ACTOR_ID).revokedAt === null);

    // Recovery: reactivation is allowed and does not revive revoked sessions.
    const reactivated = await request(port, `/api/v1/rbac/memberships/${TARGET_ID}`, {
      method: 'PATCH',
      token: actor.accessToken,
      body: JSON.stringify({ status: 'active' }),
    });
    assert.equal(reactivated.status, 200);
    assert.equal(reactivated.body.data.membership.status, 'active');
    assert.ok(stateA.sessions.find(s => s.userId === TARGET_ID).revokedAt instanceof Date);

    const protectedOwner = await request(port, `/api/v1/rbac/memberships/${ACTOR_ID}`, {
      method: 'PATCH',
      token: actor.accessToken,
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(protectedOwner.status, 409);
    assert.equal(protectedOwner.body.error.code, 'LAST_OWNER_PROTECTED');
    assert.equal(stateA.memberships.find(m => m.userId === ACTOR_ID).status, 'active');
    assert.equal(stateA.sessions.find(s => s.userId === ACTOR_ID).revokedAt, null);

    // Target B was never affected.
    const bToken = await request(port, '/api/v1/auth/me', {
      host: 'globex.tenantos.local',
      token: targetB.accessToken,
    });
    assert.equal(bToken.status, 200);
    assert.equal(typeof target.accessToken, 'string');
  });
});

test('DELETE membership works with the composed provider and keeps tenant data isolated', async () => {
  await withHarness(async ({ container, port, states }) => {
    const actor = await login(container, TENANT_A, ACTOR_EMAIL);
    const target = await login(container, TENANT_A, TARGET_EMAIL);
    const targetB = await login(container, TENANT_B, TARGET_B_EMAIL);

    const crossTenant = await request(port, `/api/v1/rbac/memberships/${TARGET_B_ID}`, {
      method: 'DELETE',
      token: actor.accessToken,
    });
    assert.equal(crossTenant.status, 404);
    assert.equal(crossTenant.body.error.code, 'MEMBERSHIP_NOT_FOUND');
    assert.equal(states.get(TENANT_B).memberships.length, 2);
    assert.equal(states.get(TENANT_B).sessions.find(s => s.userId === TARGET_B_ID).revokedAt, null);

    const removed = await request(port, `/api/v1/rbac/memberships/${TARGET_ID}`, {
      method: 'DELETE',
      token: actor.accessToken,
    });
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.body.data, { ok: true });
    assert.equal(states.get(TENANT_A).memberships.some(m => m.userId === TARGET_ID), false);
    assert.ok(states.get(TENANT_A).sessions.find(s => s.userId === TARGET_ID).revokedAt instanceof Date);

    const protectedOwner = await request(port, `/api/v1/rbac/memberships/${ACTOR_ID}`, {
      method: 'DELETE',
      token: actor.accessToken,
    });
    assert.equal(protectedOwner.status, 409);
    assert.equal(protectedOwner.body.error.code, 'LAST_OWNER_PROTECTED');
    assert.equal(states.get(TENANT_A).memberships.some(m => m.userId === ACTOR_ID), true);

    const bToken = await request(port, '/api/v1/auth/me', {
      host: 'globex.tenantos.local',
      token: targetB.accessToken,
    });
    assert.equal(bToken.status, 200);
    assert.equal(typeof target.accessToken, 'string');
  });
});

test('issued access and refresh tokens fail after suspension or removal and reactivation does not revive sessions', async () => {
  await withHarness(async ({ container, port }) => {
    const actor = await login(container, TENANT_A, ACTOR_EMAIL);

    // Suspension path.
    const suspendedUser = await login(container, TENANT_A, TARGET_EMAIL);
    const suspend = await request(port, `/api/v1/rbac/memberships/${TARGET_ID}`, {
      method: 'PATCH',
      token: actor.accessToken,
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(suspend.status, 200);

    const accessAfterSuspend = await request(port, '/api/v1/auth/me', {
      token: suspendedUser.accessToken,
    });
    assert.equal(accessAfterSuspend.status, 401);
    assert.equal(accessAfterSuspend.body.error.code, 'UNAUTHORIZED');
    await assert.rejects(
      container.authService.refreshSession({
        tenantId: TENANT_A,
        refreshToken: suspendedUser.refreshToken,
      }),
      { code: 'AUTH_SESSION_REVOKED' }
    );

    const reactivate = await request(port, `/api/v1/rbac/memberships/${TARGET_ID}`, {
      method: 'PATCH',
      token: actor.accessToken,
      body: JSON.stringify({ status: 'active' }),
    });
    assert.equal(reactivate.status, 200);
    assert.equal((await request(port, '/api/v1/auth/me', {
      token: suspendedUser.accessToken,
    })).status, 401);
    await assert.rejects(
      container.authService.refreshSession({
        tenantId: TENANT_A,
        refreshToken: suspendedUser.refreshToken,
      }),
      { code: 'AUTH_SESSION_REVOKED' }
    );

    // Removal path.
    const removedUser = await login(container, TENANT_A, REMOVE_EMAIL);
    const remove = await request(port, `/api/v1/rbac/memberships/${REMOVE_ID}`, {
      method: 'DELETE',
      token: actor.accessToken,
    });
    assert.equal(remove.status, 200);

    const accessAfterRemove = await request(port, '/api/v1/auth/me', {
      token: removedUser.accessToken,
    });
    assert.equal(accessAfterRemove.status, 401);
    assert.equal(accessAfterRemove.body.error.code, 'UNAUTHORIZED');
    await assert.rejects(
      container.authService.refreshSession({
        tenantId: TENANT_A,
        refreshToken: removedUser.refreshToken,
      }),
      { code: 'AUTH_SESSION_REVOKED' }
    );
  });
});

test('suspended memberships still protect a referenced custom role from deletion', async () => {
  await withHarness(async ({ container, port, states }) => {
    const state = states.get(TENANT_A);
    const customRoleId = new mongoose.Types.ObjectId();
    state.roles.push({
      _id: customRoleId,
      key: 'field_agent',
      name: 'Field Agent',
      description: '',
      isSystem: false,
      isActive: true,
      revision: 0,
      deletedAt: null,
      createdAt: new Date(1),
      updatedAt: new Date(1),
    });
    state.memberships.find(member => member.userId === SUSPENDED_ID).role = 'field_agent';

    const actor = await login(container, TENANT_A, ACTOR_EMAIL);
    const response = await request(
      port,
      `/api/v1/rbac/roles/${customRoleId.toHexString()}?expectedRevision=0`,
      { method: 'DELETE', token: actor.accessToken }
    );

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'ROLE_IN_USE');
    const role = state.roles.find(item => String(item._id) === customRoleId.toHexString());
    assert.equal(role.isActive, true);
    assert.equal(role.deletedAt, null);
    assert.equal(
      state.memberships.find(member => member.userId === SUSPENDED_ID).status,
      'suspended'
    );
  });
});

test('POST invitations returns stable 501 for an authorized request and never calls membership creation', async () => {
  let providerCalls = 0;
  await withHarness(async ({ container, port, states }) => {
    const actor = await login(container, TENANT_A, ACTOR_EMAIL);
    const before = states.get(TENANT_A).memberships.length;
    const response = await request(port, '/api/v1/rbac/users/invitations', {
      method: 'POST',
      token: actor.accessToken,
      body: JSON.stringify({ email: 'new.member@example.com', roleKey: 'member' }),
    });
    assert.equal(response.status, 501);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'INVITATIONS_NOT_SUPPORTED');
    assert.equal(response.body.error.message, 'User invitations are not supported yet');
    assert.equal(providerCalls, 0);
    assert.equal(states.get(TENANT_A).memberships.length, before);
    assert.equal(states.get(TENANT_A).memberships.some(member => member.userId === 'new.member@example.com'), false);
  }, container => ({
    ...container,
    rbacRepositoryProvider: () => {
      providerCalls += 1;
      throw new Error('invitation endpoint must not access membership storage');
    },
  }));
});

test('POST invitations remains unauthorized without authentication and forbidden without users.invite', async () => {
  await withHarness(async ({ container, port, states }) => {
    const before = states.get(TENANT_A).memberships.length;
    const anonymous = await request(port, '/api/v1/rbac/users/invitations', {
      method: 'POST',
      body: JSON.stringify({ email: 'new.member@example.com', roleKey: 'member' }),
    });
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.body.success, false);
    assert.equal(anonymous.body.error.code, 'UNAUTHORIZED');

    const member = await login(container, TENANT_A, TARGET_EMAIL);
    const forbidden = await request(port, '/api/v1/rbac/users/invitations', {
      method: 'POST',
      token: member.accessToken,
      body: JSON.stringify({ email: 'new.member@example.com', roleKey: 'member' }),
    });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.success, false);
    assert.equal(forbidden.body.error.code, 'PERMISSION_DENIED');
    assert.equal(states.get(TENANT_A).memberships.length, before);
  });
});

test('PATCH membership role mutates through the fenced adapter and revokes target sessions', async () => {
  await withHarness(async ({ container, port, states }) => {
    const state = states.get(TENANT_A);
    state.roles.push({
      _id: new mongoose.Types.ObjectId(),
      key: 'viewer',
      name: 'Viewer',
      description: '',
      isSystem: true,
      isActive: true,
      revision: 0,
      deletedAt: null,
      createdAt: new Date(1),
      updatedAt: new Date(1),
    });
    const actor = await login(container, TENANT_A, ACTOR_EMAIL);
    const target = await login(container, TENANT_A, TARGET_EMAIL);

    const changed = await request(port, `/api/v1/rbac/memberships/${TARGET_ID}/role`, {
      method: 'PATCH',
      token: actor.accessToken,
      body: JSON.stringify({ roleKey: 'viewer', expectedRole: 'member' }),
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.membership.ok, true);
    assert.equal(changed.body.data.membership.data.role, 'viewer');
    assert.equal(state.memberships.find(member => member.userId === TARGET_ID).role, 'viewer');
    assert.ok(state.sessions.find(session => session.userId === TARGET_ID).revokedAt instanceof Date);

    const afterRoleChange = await request(port, '/api/v1/auth/me', {
      token: target.accessToken,
    });
    assert.equal(afterRoleChange.status, 401);
    assert.equal(afterRoleChange.body.error.code, 'UNAUTHORIZED');
  });
});
