'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('../../database/node_modules/mongoose');
const { createRojinRbacProvider, mapError, toStringId, toObjectId } =
  require('../src/modules/rbac/rojin-storage-adapter');

const TENANT_A = 'a'.repeat(24);
const TENANT_B = 'b'.repeat(24);
const MASTER_NAME = 'registry';
const DB_A = 'tenant_a';
const DB_B = 'tenant_b';

function collection(rows = []) {
  const calls = [];
  const matches = (row, filter) => Object.entries(filter).every(([key, value]) => {
    if (value && typeof value === 'object' && Array.isArray(value.$in)) {
      return value.$in.some(item => String(row[key]) === String(item));
    }
    if (value && typeof value === 'object' && value.$in) {
      return false;
    }
    return String(row[key]) === String(value);
  });
  return {
    rows,
    calls,
    async findOne(filter, options) {
      calls.push(['findOne', filter, options]);
      return rows.find(row => matches(row, filter)) ?? null;
    },
    find(filter, options) {
      calls.push(['find', filter, options]);
      const selected = rows.filter(row => !filter || matches(row, filter));
      return {
        sortSpec: null,
        sort(spec) { this.sortSpec = spec; return this; },
        async toArray() {
          const copy = selected.map(row => ({ ...row }));
          if (this.sortSpec) {
            const [[key, direction]] = Object.entries(this.sortSpec);
            copy.sort((left, right) =>
              String(left[key]).localeCompare(String(right[key])) * direction);
          }
          return copy;
        },
      };
    },
    async countDocuments(filter, options) {
      calls.push(['countDocuments', filter, options]);
      return rows.filter(row => !filter || matches(row, filter)).length;
    },
    async insertOne(document) {
      calls.push(['insertOne', document]);
      rows.push({ ...document });
      return { insertedId: document._id };
    },
    async insertMany(documents) {
      calls.push(['insertMany', documents]);
      rows.push(...documents.map(document => ({ ...document })));
      return { insertedCount: documents.length };
    },
    async findOneAndUpdate(filter, update, options) {
      calls.push(['findOneAndUpdate', filter, update, options]);
      const row = rows.find(item => matches(item, filter));
      if (!row) return null;
      Object.assign(row, update.$set ?? {});
      if (update.$inc) {
        for (const [key, value] of Object.entries(update.$inc)) row[key] += value;
      }
      return { ...row };
    },
    async updateMany(filter, update, options) {
      calls.push(['updateMany', filter, update, options]);
      const selected = rows.filter(row => !filter || matches(row, filter));
      for (const row of selected) Object.assign(row, update.$set ?? {});
      return { acknowledged: true, modifiedCount: selected.length, matchedCount: selected.length };
    },
    async deleteOne(filter, options) {
      calls.push(['deleteOne', filter, options]);
      const index = rows.findIndex(item => matches(item, filter));
      if (index < 0) return { deletedCount: 0 };
      rows.splice(index, 1);
      return { deletedCount: 1 };
    },
  };
}

function createFakeStorageFactory(options = {}) {
  const calls = { initialize: 0, read: 0, write: 0 };
  const data = new Map();
  let failInitialization = options.failInitialization ?? 0;
  let writeTail = Promise.resolve();

  function forTenant(tenantId) {
    if (!data.has(tenantId)) {
      data.set(tenantId, {
        roles: collection(options.roles?.[tenantId] ?? []),
        permissions: collection(options.permissions?.[tenantId] ?? []),
        grants: collection(options.grants?.[tenantId] ?? []),
        memberships: collection(options.memberships?.[tenantId] ?? []),
        sessions: collection(options.sessions?.[tenantId] ?? []),
      });
    }
    return data.get(tenantId);
  }

  const factory = args => {
    calls.createArgs = args;
    const tenantId = args.tenantId;
    return {
      async initialize(input) {
        calls.initialize += 1;
        if (failInitialization > 0) {
          failInitialization -= 1;
          const error = new Error('private seed failure');
          error.code = options.failCode ?? 'DATABASE_OPERATION_FAILED';
          throw error;
        }
        return { ok: true, data: { roles: 5, permissions: 20, associations: 50 } };
      },
      async read(input, work) {
        calls.read += 1;
        return work({ ...forTenant(tenantId), session: { id: 'read-session' } });
      },
      write(input, work) {
        calls.write += 1;
        const task = async () => {
          const tenantData = forTenant(tenantId);
          const snapshot = Object.fromEntries(
            Object.entries(tenantData).map(([name, coll]) => [name, coll.rows.map(row => ({ ...row }))])
          );
          const transactionSession = { id: 'transaction-session', write: calls.write };
          factory.lastSession = transactionSession;
          try {
            return await work({ ...tenantData, session: transactionSession });
          } catch (error) {
            for (const [name, rows] of Object.entries(snapshot)) {
              tenantData[name].rows.splice(0, tenantData[name].rows.length, ...rows.map(row => ({ ...row })));
            }
            if (error && typeof error.code !== 'string') {
              error.code = 'DATABASE_OPERATION_FAILED';
            }
            throw error;
          }
        };
        const result = writeTail.then(task, task);
        writeTail = result.catch(() => {});
        return result;
      },
    };
  };
  factory.calls = calls;
  factory.data = data;
  factory.forTenant = forTenant;
  return factory;
}

function createFakeSessionModel() {
  return {
    modelName: 'Session',
    collection: { name: 'sessions' },
    schema: {
      path: name => ['userId', 'revokedAt'].includes(name) ? {} : null,
    },
  };
}

function setup(options = {}) {
  const roleId = new mongoose.Types.ObjectId();
  const records = new Map([
    [TENANT_A, { id: TENANT_A, status: 'active', _internal: { database: DB_A } }],
    [TENANT_B, { id: TENANT_B, status: 'active', _internal: { database: DB_B } }],
  ]);
  const models = {
    [DB_A]: {
      Role: { modelName: 'Role' },
      Permission: {},
      RolePermission: {},
      Membership: {},
      Session: createFakeSessionModel(),
    },
    [DB_B]: {
      Role: { modelName: 'Role' },
      Permission: {},
      RolePermission: {},
      Membership: {},
      Session: createFakeSessionModel(),
    },
  };
  const master = {
    tenantRepository: {
      async findById({ tenantId }) {
        return records.get(tenantId) ?? null;
      },
    },
  };
  const masterConnection = {
    readyState: 1,
    db: { databaseName: MASTER_NAME },
    getClient() { return { id: 'master-client' }; },
  };
  const tenantProvider = {
    async getTenantModels(tenant) {
      return models[tenant._internal.database];
    },
    async getProvisioningTenantModels(tenant) {
      return models[tenant._internal.database];
    },
  };
  const createRbacStorage = options.createRbacStorage ?? createFakeStorageFactory(options);
  const createProvider = (overrides = {}) => createRojinRbacProvider({
    master,
    masterName: MASTER_NAME,
    masterConnection,
    provider: tenantProvider,
    createRbacStorage,
    ...overrides,
  });
  return {
    adapter: createProvider(),
    createProvider,
    createRbacStorage,
    master,
    masterConnection,
    tenantProvider,
    records,
    models,
    roleId,
  };
}

async function repositoriesFor(adapter, tenantId = TENANT_A) {
  await adapter.initialize({ tenantId });
  return adapter({ tenantId });
}

// ---- Membership listing semantics ----

test('backend passes validated RBAC and Session models to storage and uses raw sessions collection', async () => {
  const storage = createFakeStorageFactory({
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }] },
    sessions: { [TENANT_A]: [{ userId: 'u1', revokedAt: null }] },
  });
  const calls = [];
  const wrapped = (args) => { calls.push(args); return storage(args); };
  const { adapter } = setup({ createRbacStorage: wrapped });
  const repos = await repositoriesFor(adapter);

  assert.ok(calls.length >= 2);
  for (const call of calls) {
    assert.deepEqual(Object.keys(call.models).sort(),
      ['Membership', 'Permission', 'Role', 'RolePermission', 'Session']);
    assert.equal(call.models.Session.collection.name, 'sessions');
  }
  const result = await repos.membershipRepository.updateStatus({
    tenantId: TENANT_A, userId: 'u1', status: 'suspended',
  });
  assert.equal(result.data.status, 'suspended');
  assert.equal(storage.forTenant(TENANT_A).sessions.calls.filter(([name]) => name === 'updateMany').length, 1);
  assert.ok(storage.forTenant(TENANT_A).sessions.rows[0].revokedAt instanceof Date);
});

test('backend findMembersByTenant returns active and suspended memberships sorted by userId', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [
        { userId: 'u2', role: 'owner', status: 'suspended' },
        { userId: 'u1', role: 'member', status: 'active' },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  const result = await repos.membershipRepository.findMembersByTenant({ tenantId: TENANT_A });
  assert.equal(result.ok, true);
  assert.equal(result.data.length, 2);
  assert.deepEqual(result.data.map((m) => m.userId), ['u1', 'u2']);
  assert.deepEqual(result.data.map((m) => m.status), ['active', 'suspended']);
  assert.ok(result.data.every((m) => m.tenantId === TENANT_A));
  assert.deepEqual(storage.forTenant(TENANT_A).memberships.calls.find(([name]) => name === 'find')[1], {});
});

test('backend findActiveMembersByTenant returns only active memberships sorted by userId', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [
        { userId: 'u3', role: 'member', status: 'active' },
        { userId: 'u2', role: 'owner', status: 'suspended' },
        { userId: 'u1', role: 'member', status: 'active' },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  const result = await repos.membershipRepository.findActiveMembersByTenant({ tenantId: TENANT_A });
  assert.equal(result.ok, true);
  assert.equal(result.data.length, 2);
  assert.deepEqual(result.data.map((m) => m.userId), ['u1', 'u3']);
  assert.ok(result.data.every((m) => m.status === 'active'));
  assert.ok(result.data.every((m) => m.tenantId === TENANT_A));
  assert.deepEqual(
    storage.forTenant(TENANT_A).memberships.calls.find(([name]) => name === 'find')[1],
    { status: 'active' }
  );
});

test('backend membership listing preserves tenant isolation', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }],
      [TENANT_B]: [{ userId: 'u2', role: 'owner', status: 'suspended' }],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const reposA = await repositoriesFor(adapter, TENANT_A);
  const reposB = await repositoriesFor(adapter, TENANT_B);

  const resultA = await reposA.membershipRepository.findMembersByTenant({ tenantId: TENANT_A });
  const resultB = await reposB.membershipRepository.findMembersByTenant({ tenantId: TENANT_B });

  assert.equal(resultA.data.length, 1);
  assert.equal(resultA.data[0].userId, 'u1');
  assert.equal(resultB.data.length, 1);
  assert.equal(resultB.data[0].userId, 'u2');
  assert.equal(resultB.data[0].status, 'suspended');
});

test('backend membership listings return empty arrays with the repository envelope', async () => {
  const storage = createFakeStorageFactory({ memberships: { [TENANT_A]: [] } });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  for (const method of ['findMembersByTenant', 'findActiveMembersByTenant']) {
    const result = await repos.membershipRepository[method]({ tenantId: TENANT_A });
    assert.equal(result.ok, true);
    assert.ok(Array.isArray(result.data));
    assert.equal(result.data.length, 0);
  }
});

// ---- Membership lifecycle ----

test('backend updateStatus suspends an active membership and revokes only target user sessions in current tenant', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }],
      [TENANT_B]: [{ userId: 'u1', role: 'member', status: 'active' }],
    },
    sessions: {
      [TENANT_A]: [
        { userId: 'u1', revokedAt: null },
        { userId: 'u2', revokedAt: null },
      ],
      [TENANT_B]: [
        { userId: 'u1', revokedAt: null },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const before = Date.now();
  const reposA = await repositoriesFor(adapter, TENANT_A);
  await repositoriesFor(adapter, TENANT_B);

  const result = await reposA.membershipRepository.updateStatus({
    tenantId: TENANT_A,
    userId: 'u1',
    status: 'suspended',
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.tenantId, TENANT_A);
  assert.equal(result.data.status, 'suspended');
  assert.ok(result.data.updatedAt instanceof Date);
  assert.ok(result.data.updatedAt.getTime() >= before);
  assert.ok(result.data.updatedAt.getTime() <= Date.now());
  assert.equal(storage.forTenant(TENANT_A).memberships.rows[0].status, 'suspended');
  assert.equal(storage.forTenant(TENANT_B).memberships.rows[0].status, 'active');

  const sessionsA = storage.forTenant(TENANT_A).sessions;
  assert.equal(sessionsA.calls.filter(([name]) => name === 'updateMany').length, 1);
  const revocation = sessionsA.calls.find(([name]) => name === 'updateMany');
  assert.deepEqual(revocation[1], { userId: 'u1', revokedAt: null });
  assert.ok(revocation[2].$set.revokedAt instanceof Date);
  assert.equal(revocation[2].$set.revokedAt.getTime(), result.data.updatedAt.getTime());
  assert.ok(sessionsA.rows[0].revokedAt instanceof Date);
  assert.equal(sessionsA.rows[1].revokedAt, null);
  assert.equal(storage.forTenant(TENANT_B).sessions.rows[0].revokedAt, null);
  assert.equal(storage.forTenant(TENANT_B).sessions.calls.filter(([name]) => name === 'updateMany').length, 0);

  const membershipSession = storage.forTenant(TENANT_A).memberships.calls
    .find(([name]) => name === 'findOne')[2].session;
  assert.strictEqual(revocation[3].session, membershipSession);
  assert.strictEqual(
    storage.forTenant(TENANT_A).memberships.calls.find(([name]) => name === 'findOneAndUpdate')[3].session,
    membershipSession
  );
});

test('backend updateStatus reactivates a suspended membership without revoking sessions', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'suspended' }],
    },
    sessions: { [TENANT_A]: [{ userId: 'u1', revokedAt: new Date(1) }] },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  const result = await repos.membershipRepository.updateStatus({
    tenantId: TENANT_A,
    userId: 'u1',
    status: 'active',
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.status, 'active');
  assert.equal(storage.forTenant(TENANT_A).memberships.rows[0].status, 'active');
  assert.equal(storage.forTenant(TENANT_A).sessions.calls.filter(([name]) => name === 'updateMany').length, 0);
  assert.ok(storage.forTenant(TENANT_A).sessions.rows[0].revokedAt instanceof Date);
});

test('backend updateStatus rejects invalid status, foreign tenant and missing membership', async () => {
  const storage = createFakeStorageFactory({
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }] },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  await assert.rejects(
    repos.membershipRepository.updateStatus({ tenantId: TENANT_A, userId: 'u1', status: 'deleted' }),
    { code: 'INVALID_RBAC_INPUT', statusCode: 400 }
  );
  await assert.rejects(
    repos.membershipRepository.updateStatus({ tenantId: TENANT_B, userId: 'u1', status: 'suspended' }),
    { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 }
  );
  await assert.rejects(
    repos.membershipRepository.updateStatus({ tenantId: TENANT_A, userId: 'missing', status: 'suspended' }),
    { code: 'MEMBERSHIP_NOT_FOUND', statusCode: 404 }
  );
  assert.equal(storage.forTenant(TENANT_A).memberships.rows[0].status, 'active');
});

test('backend updateStatus protects the last active owner and allows suspension when another active owner exists', async () => {
  const single = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [{ userId: 'owner-1', role: 'owner', status: 'active' }],
    },
    sessions: { [TENANT_A]: [{ userId: 'owner-1', revokedAt: null }] },
  });
  const singleSetup = setup({ createRbacStorage: single });
  const singleRepos = await repositoriesFor(singleSetup.adapter);
  await assert.rejects(
    singleRepos.membershipRepository.updateStatus({
      tenantId: TENANT_A,
      userId: 'owner-1',
      status: 'suspended',
    }),
    { code: 'LAST_OWNER_PROTECTED', statusCode: 409 }
  );
  assert.equal(single.forTenant(TENANT_A).memberships.rows[0].status, 'active');
  assert.equal(single.forTenant(TENANT_A).sessions.calls.filter(([name]) => name === 'updateMany').length, 0);
  assert.equal(single.forTenant(TENANT_A).sessions.rows[0].revokedAt, null);
  assert.deepEqual(
    single.forTenant(TENANT_A).memberships.calls.find(([name]) => name === 'countDocuments')[1],
    { role: 'owner', status: 'active' }
  );

  const second = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [
        { userId: 'owner-1', role: 'owner', status: 'active' },
        { userId: 'owner-2', role: 'owner', status: 'active' },
      ],
    },
    sessions: { [TENANT_A]: [{ userId: 'owner-1', revokedAt: null }] },
  });
  const secondSetup = setup({ createRbacStorage: second });
  const secondRepos = await repositoriesFor(secondSetup.adapter);
  const result = await secondRepos.membershipRepository.updateStatus({
    tenantId: TENANT_A,
    userId: 'owner-1',
    status: 'suspended',
  });
  assert.equal(result.data.status, 'suspended');
  assert.equal(second.forTenant(TENANT_A).sessions.calls.filter(([name]) => name === 'updateMany').length, 1);
});

test('backend updateStatus fails closed when Session is unavailable or revocation fails', async () => {
  const storage = createFakeStorageFactory({
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }] },
  });
  const missing = setup({ createRbacStorage: storage });
  delete missing.models[DB_A].Session;
  const repos = await repositoriesFor(missing.adapter);
  await assert.rejects(
    repos.membershipRepository.updateStatus({
      tenantId: TENANT_A,
      userId: 'u1',
      status: 'suspended',
    }),
    { code: 'RBAC_CONFIGURATION_ERROR', statusCode: 500 }
  );
  assert.equal(storage.forTenant(TENANT_A).memberships.rows[0].status, 'active');

  const failingStorage = createFakeStorageFactory({
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }] },
    sessions: { [TENANT_A]: [{ userId: 'u1', revokedAt: null }] },
  });
  const failing = setup({ createRbacStorage: failingStorage });
  failingStorage.forTenant(TENANT_A).sessions.updateMany = async (filter, update, options) => {
    failingStorage.forTenant(TENANT_A).sessions.calls.push(['updateMany', filter, update, options]);
    return { acknowledged: false, modifiedCount: 0 };
  };
  const failingRepos = await repositoriesFor(failing.adapter);
  await assert.rejects(
    failingRepos.membershipRepository.updateStatus({
      tenantId: TENANT_A,
      userId: 'u1',
      status: 'suspended',
    }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 }
  );
  assert.equal(failingStorage.forTenant(TENANT_A).memberships.rows[0].status, 'active');
  assert.equal(failingStorage.forTenant(TENANT_A).sessions.rows[0].revokedAt, null);
});

test('backend updateStatus forced membership failure rolls back session revocation', async () => {
  const storage = createFakeStorageFactory({
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }] },
    sessions: { [TENANT_A]: [{ userId: 'u1', revokedAt: null }] },
  });
  storage.forTenant(TENANT_A).memberships.findOneAndUpdate = async (filter, update, options) => {
    storage.forTenant(TENANT_A).memberships.calls.push(['findOneAndUpdate', filter, update, options]);
    throw new Error('forced membership write failure');
  };
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  await assert.rejects(
    repos.membershipRepository.updateStatus({ tenantId: TENANT_A, userId: 'u1', status: 'suspended' }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 }
  );

  const sessions = storage.forTenant(TENANT_A).sessions;
  const membership = storage.forTenant(TENANT_A).memberships;
  const revocation = sessions.calls.find(([name]) => name === 'updateMany');
  assert.ok(revocation);
  assert.strictEqual(
    revocation[3].session,
    membership.calls.find(([name]) => name === 'findOneAndUpdate')[3].session
  );
  assert.equal(membership.rows[0].status, 'active');
  assert.equal(sessions.rows[0].revokedAt, null);
});

test('backend updateStatus forced revocation failure aborts and leaves membership and sessions unchanged', async () => {
  const storage = createFakeStorageFactory({
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }] },
    sessions: { [TENANT_A]: [{ userId: 'u1', revokedAt: null }] },
  });
  storage.forTenant(TENANT_A).sessions.updateMany = async (filter, update, options) => {
    storage.forTenant(TENANT_A).sessions.calls.push(['updateMany', filter, update, options]);
    storage.forTenant(TENANT_A).sessions.rows[0].revokedAt = update.$set.revokedAt;
    throw new Error('forced session revocation failure');
  };
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  await assert.rejects(
    repos.membershipRepository.updateStatus({ tenantId: TENANT_A, userId: 'u1', status: 'suspended' }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 }
  );
  const sessions = storage.forTenant(TENANT_A).sessions;
  const membership = storage.forTenant(TENANT_A).memberships;
  const revocation = sessions.calls.find(([name]) => name === 'updateMany');
  assert.ok(revocation);
  assert.strictEqual(revocation[3].session,
    membership.calls.find(([name]) => name === 'findOne')[2].session);
  assert.equal(membership.rows[0].status, 'active');
  assert.equal(sessions.rows[0].revokedAt, null);
});

test('backend remove protects the last active owner and deletes other memberships with session revocation', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [
        { userId: 'owner-1', role: 'owner', status: 'active' },
        { userId: 'member-1', role: 'member', status: 'active' },
        { userId: 'owner-2', role: 'owner', status: 'suspended' },
      ],
    },
    sessions: {
      [TENANT_A]: [
        { userId: 'owner-1', revokedAt: null },
        { userId: 'member-1', revokedAt: null },
        { userId: 'other-user', revokedAt: null },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  await assert.rejects(
    repos.membershipRepository.remove({ tenantId: TENANT_A, userId: 'owner-1' }),
    { code: 'LAST_OWNER_PROTECTED', statusCode: 409 }
  );
  assert.equal(storage.forTenant(TENANT_A).sessions.calls.filter(([name]) => name === 'updateMany').length, 0);

  const removedMember = await repos.membershipRepository.remove({
    tenantId: TENANT_A,
    userId: 'member-1',
  });
  assert.deepEqual(removedMember, { ok: true, data: { ok: true } });
  const revocation = storage.forTenant(TENANT_A).sessions.calls.find(([name]) => name === 'updateMany');
  assert.deepEqual(revocation[1], {
    userId: 'member-1',
    revokedAt: null,
  });
  assert.ok(revocation[2].$set.revokedAt instanceof Date);
  assert.ok(storage.forTenant(TENANT_A).sessions.rows[1].revokedAt instanceof Date);
  assert.equal(storage.forTenant(TENANT_A).sessions.rows[0].revokedAt, null);
  assert.equal(storage.forTenant(TENANT_A).sessions.rows[2].revokedAt, null);

  // A suspended owner does not count toward the active-owner invariant.
  const removedSuspendedOwner = await repos.membershipRepository.remove({
    tenantId: TENANT_A,
    userId: 'owner-2',
  });
  assert.deepEqual(removedSuspendedOwner, { ok: true, data: { ok: true } });
  assert.deepEqual(
    storage.forTenant(TENANT_A).memberships.rows.map((row) => row.userId),
    ['owner-1']
  );
});

test('backend remove rejects missing memberships, foreign scope and unconfirmed deletion', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }],
      [TENANT_B]: [{ userId: 'u1', role: 'member', status: 'active' }],
    },
    sessions: {
      [TENANT_A]: [{ userId: 'u1', revokedAt: null }],
      [TENANT_B]: [{ userId: 'u1', revokedAt: null }],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  await assert.rejects(
    repos.membershipRepository.remove({ tenantId: TENANT_A, userId: 'missing' }),
    { code: 'MEMBERSHIP_NOT_FOUND', statusCode: 404 }
  );
  await assert.rejects(
    repos.membershipRepository.remove({ tenantId: TENANT_B, userId: 'u1' }),
    { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 }
  );

  storage.forTenant(TENANT_A).memberships.deleteOne = async (filter, options) => {
    storage.forTenant(TENANT_A).memberships.calls.push(['deleteOne', filter, options]);
    return { deletedCount: 0 };
  };
  await assert.rejects(
    repos.membershipRepository.remove({ tenantId: TENANT_A, userId: 'u1' }),
    { code: 'MEMBERSHIP_NOT_FOUND', statusCode: 404 }
  );
  assert.equal(storage.forTenant(TENANT_A).memberships.rows.length, 1);
  assert.equal(storage.forTenant(TENANT_B).memberships.rows.length, 1);
  assert.equal(storage.forTenant(TENANT_A).sessions.rows[0].revokedAt, null);
  assert.equal(storage.forTenant(TENANT_B).sessions.rows[0].revokedAt, null);
});

test('backend remove forced deletion failure rolls back session revocation', async () => {
  const storage = createFakeStorageFactory({
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }] },
    sessions: { [TENANT_A]: [{ userId: 'u1', revokedAt: null }] },
  });
  storage.forTenant(TENANT_A).memberships.deleteOne = async (filter, options) => {
    storage.forTenant(TENANT_A).memberships.calls.push(['deleteOne', filter, options]);
    throw new Error('forced membership delete failure');
  };
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  await assert.rejects(
    repos.membershipRepository.remove({ tenantId: TENANT_A, userId: 'u1' }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 }
  );
  assert.equal(storage.forTenant(TENANT_A).memberships.rows.length, 1);
  assert.equal(storage.forTenant(TENANT_A).sessions.rows[0].revokedAt, null);
  assert.ok(storage.forTenant(TENANT_A).sessions.calls.some(([name]) => name === 'updateMany'));
});

test('backend updateRole commits role change and session revocation in the same transaction session', async () => {
  const storage = createFakeStorageFactory({
    roles: { [TENANT_A]: [{ key: 'viewer', name: 'Viewer', isActive: true }] },
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }] },
    sessions: {
      [TENANT_A]: [
        { userId: 'u1', revokedAt: null },
        { userId: 'u2', revokedAt: null },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  const result = await repos.membershipRepository.updateRole({
    tenantId: TENANT_A,
    userId: 'u1',
    roleKey: 'viewer',
    expectedRole: 'member',
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.role, 'viewer');
  assert.equal(storage.forTenant(TENANT_A).memberships.rows[0].role, 'viewer');
  const sessions = storage.forTenant(TENANT_A).sessions;
  const revocation = sessions.calls.find(([name]) => name === 'updateMany');
  assert.ok(revocation);
  assert.deepEqual(revocation[1], { userId: 'u1', revokedAt: null });
  assert.ok(sessions.rows[0].revokedAt instanceof Date);
  assert.equal(sessions.rows[1].revokedAt, null);
  const membership = storage.forTenant(TENANT_A).memberships;
  const membershipSession = membership.calls.find(([name]) => name === 'findOneAndUpdate')[3].session;
  assert.strictEqual(revocation[3].session, membershipSession);
});

test('backend updateRole protects owner role and last active owner from demotion', async () => {
  const storage = createFakeStorageFactory({
    roles: { [TENANT_A]: [{ key: 'admin', name: 'Admin', isActive: true }] },
    memberships: {
      [TENANT_A]: [
        { userId: 'owner-1', role: 'owner', status: 'active' },
        { userId: 'member-1', role: 'member', status: 'active' },
      ],
    },
    sessions: {
      [TENANT_A]: [
        { userId: 'owner-1', revokedAt: null },
        { userId: 'member-1', revokedAt: null },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  await assert.rejects(
    repos.membershipRepository.updateRole({
      tenantId: TENANT_A,
      userId: 'owner-1',
      roleKey: 'admin',
      expectedRole: 'owner',
    }),
    { code: 'ROLE_PROTECTED', statusCode: 403 }
  );
  assert.equal(storage.forTenant(TENANT_A).memberships.rows[0].role, 'owner');
  assert.equal(storage.forTenant(TENANT_A).sessions.calls.filter(([name]) => name === 'updateMany').length, 0);
  assert.equal(storage.forTenant(TENANT_A).sessions.rows[0].revokedAt, null);

  await assert.rejects(
    repos.membershipRepository.updateRole({
      tenantId: TENANT_A,
      userId: 'member-1',
      roleKey: 'owner',
      expectedRole: 'member',
    }),
    { code: 'ROLE_PROTECTED', statusCode: 403 }
  );
  assert.equal(storage.forTenant(TENANT_A).memberships.rows[1].role, 'member');
  assert.equal(storage.forTenant(TENANT_A).sessions.calls.filter(([name]) => name === 'updateMany').length, 0);
});

test('backend updateRole forced mutation failure rolls back session revocation', async () => {
  const storage = createFakeStorageFactory({
    roles: { [TENANT_A]: [{ key: 'viewer', name: 'Viewer', isActive: true }] },
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }] },
    sessions: { [TENANT_A]: [{ userId: 'u1', revokedAt: null }] },
  });
  storage.forTenant(TENANT_A).memberships.findOneAndUpdate = async (filter, update, options) => {
    storage.forTenant(TENANT_A).memberships.calls.push(['findOneAndUpdate', filter, update, options]);
    throw new Error('forced membership role write failure');
  };
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  await assert.rejects(
    repos.membershipRepository.updateRole({
      tenantId: TENANT_A,
      userId: 'u1',
      roleKey: 'viewer',
      expectedRole: 'member',
    }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 }
  );
  assert.equal(storage.forTenant(TENANT_A).memberships.rows[0].role, 'member');
  assert.equal(storage.forTenant(TENANT_A).sessions.rows[0].revokedAt, null);
  const revocation = storage.forTenant(TENANT_A).sessions.calls.find(([name]) => name === 'updateMany');
  assert.ok(revocation);
});

test('backend sequential owner mutations leave at least one active owner and concurrent calls cannot remove the last owner', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [
        { userId: 'owner-1', role: 'owner', status: 'active' },
        { userId: 'owner-2', role: 'owner', status: 'active' },
        { userId: 'owner-3', role: 'owner', status: 'active' },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  const first = await repos.membershipRepository.updateStatus({
    tenantId: TENANT_A, userId: 'owner-1', status: 'suspended',
  });
  assert.equal(first.data.status, 'suspended');
  const second = await repos.membershipRepository.updateStatus({
    tenantId: TENANT_A, userId: 'owner-2', status: 'suspended',
  });
  assert.equal(second.data.status, 'suspended');
  assert.equal(storage.forTenant(TENANT_A).memberships.rows.filter(row => row.role === 'owner' && row.status === 'active').length, 1);

  const outcomes = await Promise.allSettled([
    repos.membershipRepository.updateStatus({
      tenantId: TENANT_A, userId: 'owner-3', status: 'suspended',
    }),
    repos.membershipRepository.updateStatus({
      tenantId: TENANT_A, userId: 'owner-3', status: 'suspended',
    }),
  ]);
  assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 0);
  assert.equal(outcomes.filter(row => row.status === 'rejected' && row.reason.code === 'LAST_OWNER_PROTECTED').length, 2);
  assert.equal(storage.forTenant(TENANT_A).memberships.rows.find(row => row.userId === 'owner-3').status, 'active');
  assert.ok(storage.forTenant(TENANT_A).memberships.rows.some(row => row.role === 'owner' && row.status === 'active'));
});

test('backend concurrent owner suspensions from two active owners keep one active owner', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [
        { userId: 'owner-1', role: 'owner', status: 'active' },
        { userId: 'owner-2', role: 'owner', status: 'active' },
      ],
    },
    sessions: {
      [TENANT_A]: [
        { userId: 'owner-1', revokedAt: null },
        { userId: 'owner-2', revokedAt: null },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  const repos = await repositoriesFor(adapter);

  const outcomes = await Promise.allSettled([
    repos.membershipRepository.updateStatus({ tenantId: TENANT_A, userId: 'owner-1', status: 'suspended' }),
    repos.membershipRepository.updateStatus({ tenantId: TENANT_A, userId: 'owner-2', status: 'suspended' }),
  ]);

  assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(row => row.status === 'rejected' && row.reason.code === 'LAST_OWNER_PROTECTED').length, 1);
  assert.equal(storage.forTenant(TENANT_A).memberships.rows.filter(row => row.role === 'owner' && row.status === 'active').length, 1);
  assert.equal(storage.forTenant(TENANT_A).sessions.rows.filter(row => row.revokedAt !== null).length, 1);
});

// ---- Existing repository contracts remain unchanged ----

test('backend toStringId preserves ObjectId conversion', async () => {
  const id = new mongoose.Types.ObjectId('0123456789abcdef01234567');
  const output = toStringId(id);
  assert.equal(output, id.toHexString());
});

test('backend toObjectId accepts valid and rejects invalid identifiers', async () => {
  const id = new mongoose.Types.ObjectId();
  assert.equal(String(toObjectId(id.toHexString(), mongoose)), String(id));
  assert.equal(String(toObjectId(id, mongoose)), String(id));
  assert.throws(() => toObjectId('not-an-id', mongoose), { code: 'INVALID_RBAC_INPUT', statusCode: 400 });
});

test('backend mapError maps documented codes', async () => {
  const mapped = mapError({ code: 'ROLE_REVISION_CONFLICT', message: 'private detail' });
  assert.equal(mapped.code, 'ROLE_REVISION_CONFLICT');
  assert.equal(mapped.statusCode, 409);
  assert.doesNotMatch(JSON.stringify(mapped), /private/);

  const lastOwner = mapError({ code: 'LAST_OWNER_PROTECTED', message: 'private detail' });
  assert.equal(lastOwner.code, 'LAST_OWNER_PROTECTED');
  assert.equal(lastOwner.statusCode, 409);
});

// ---- TRANSACTIONS_REQUIRED diagnostic mapping tests ----

test('backend mapError maps TRANSACTIONS_REQUIRED to HTTP 503', async () => {
  const mapped = mapError({
    code: 'TRANSACTIONS_REQUIRED',
    message: 'Transaction-capable MongoDB deployment required',
  });
  assert.equal(mapped.code, 'TRANSACTIONS_REQUIRED');
  assert.equal(mapped.statusCode, 503);
  assert.equal(mapped.publicMessage, 'Authorization unavailable');
});

test('backend mapError still maps DATABASE_OPERATION_FAILED to HTTP 503 (unchanged)', async () => {
  const mapped = mapError({ code: 'DATABASE_OPERATION_FAILED', message: 'db error' });
  assert.equal(mapped.code, 'DATABASE_OPERATION_FAILED');
  assert.equal(mapped.statusCode, 503);
});

test('backend mapError still maps existing RBAC error codes unchanged', async () => {
  const mapped = mapError({ code: 'ROLE_NOT_FOUND', message: 'role missing' });
  assert.equal(mapped.code, 'ROLE_NOT_FOUND');
  assert.equal(mapped.statusCode, 404);

  const mapped2 = mapError({ code: 'TENANT_SCOPE_VIOLATION', message: 'tenant mismatch' });
  assert.equal(mapped2.code, 'TENANT_SCOPE_VIOLATION');
  assert.equal(mapped2.statusCode, 403);
});

test('backend mapError defaults unknown codes to AUTHORIZATION_SERVICE_ERROR 500', async () => {
  const mapped = mapError({ code: 'UNKNOWN_ERROR', message: 'something else' });
  assert.equal(mapped.code, 'AUTHORIZATION_SERVICE_ERROR');
  assert.equal(mapped.statusCode, 500);
});
