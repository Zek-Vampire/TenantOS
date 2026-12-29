'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const mongoose = require('../../database/node_modules/mongoose');

const {
  createRojinRbacProvider,
  mapError,
  toStringId,
  toObjectId,
} = require('./rojin-storage-adapter.js');
const { scoped } = require('../../backend/src/modules/rbac/repositories');

const TENANT_A = 'a'.repeat(24);
const TENANT_B = 'b'.repeat(24);
const TENANT_P = 'c'.repeat(24);
const MASTER_NAME = 'registry';
const DB_A = 'tenant_a';
const DB_B = 'tenant_b';
const DB_P = 'tenant_p';
const DB_ALT = 'tenant_alt';

function collection(rows = []) {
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
    async findOne(filter) {
      return rows.find(row => matches(row, filter)) ?? null;
    },
    find(filter) {
      let selected = rows.filter(row => !filter || matches(row, filter));
      return {
        sort() { return this; },
        async toArray() { return selected.map(row => ({ ...row })); },
      };
    },
    async insertOne(document) {
      rows.push({ ...document });
      return { insertedId: document._id };
    },
    async insertMany(documents) {
      rows.push(...documents.map(document => ({ ...document })));
      return { insertedCount: documents.length };
    },
    async findOneAndUpdate(filter, update) {
      const row = rows.find(item => matches(item, filter));
      if (!row) return null;
      Object.assign(row, update.$set ?? {});
      if (update.$inc) {
        for (const [key, value] of Object.entries(update.$inc)) row[key] += value;
      }
      return { ...row };
    },
    async deleteOne(filter) {
      const index = rows.findIndex(item => matches(item, filter));
      if (index < 0) return { deletedCount: 0 };
      rows.splice(index, 1);
      return { deletedCount: 1 };
    },
  };
}

function createFakeStorageFactory(options = {}) {
  const calls = {
    initialize: 0,
    read: 0,
    write: 0,
    allowProvisioning: [],
    createArgsList: [],
    initializeArgs: [],
  };
  const data = new Map();
  let failInitialization = options.failInitialization ?? 0;
  const initializationGate = options.initializationGate ?? null;

  function forTenant(tenantId) {
    if (!data.has(tenantId)) {
      data.set(tenantId, {
        roles: collection(options.roles?.[tenantId] ?? []),
        permissions: collection(options.permissions?.[tenantId] ?? []),
        grants: collection(options.grants?.[tenantId] ?? []),
        memberships: collection(options.memberships?.[tenantId] ?? []),
      });
    }
    return data.get(tenantId);
  }

  const factory = args => {
    calls.allowProvisioning.push(args.allowProvisioning);
    calls.models = args.models;
    calls.masterConnection = args.masterConnection;
    calls.createArgs = args;
    calls.createArgsList.push(args);
    const tenantId = args.tenantId;
    return {
      async initialize(input) {
        calls.initialize += 1;
        calls.initializeArgs.push(input);
        if (initializationGate) await initializationGate;
        if (failInitialization > 0) {
          failInitialization -= 1;
          const error = new Error('private seed failure');
          error.code = options.failCode ?? 'DATABASE_OPERATION_FAILED';
          throw error;
        }
        return {
          ok: true,
          data: options.initializeResult ?? { roles: 5, permissions: 20, associations: 50 },
        };
      },
      async read(input, work) {
        calls.read += 1;
        if (options.readError) throw options.readError;
        return work(forTenant(tenantId));
      },
      async write(input, work) {
        calls.write += 1;
        if (options.writeError) throw options.writeError;
        return work({ ...forTenant(tenantId), session: { id: 'session' } });
      },
    };
  };
  factory.calls = calls;
  factory.data = data;
  return factory;
}

function setup(options = {}) {
  const now = new Date('2026-01-02T03:04:05.000Z');
  const roleId = new mongoose.Types.ObjectId();
  const records = new Map([
    [TENANT_A, { id: TENANT_A, status: 'active', _internal: { database: DB_A } }],
    [TENANT_B, { id: TENANT_B, status: 'active', _internal: { database: DB_B } }],
    [TENANT_P, { id: TENANT_P, status: 'provisioning', _internal: { database: DB_P } }],
  ]);
  const models = {
    [DB_A]: { Role: { modelName: 'Role' }, Permission: {}, RolePermission: {}, Membership: {} },
    [DB_B]: { Role: { modelName: 'Role' }, Permission: {}, RolePermission: {}, Membership: {} },
    [DB_P]: { Role: { modelName: 'Role' }, Permission: {}, RolePermission: {}, Membership: {} },
    [DB_ALT]: { Role: { modelName: 'Role' }, Permission: {}, RolePermission: {}, Membership: {} },
  };
  const providerCalls = [];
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
      providerCalls.push(['active', tenant.id, tenant._internal.database]);
      return models[tenant._internal.database];
    },
    async getProvisioningTenantModels(tenant) {
      providerCalls.push(['provisioning', tenant.id, tenant._internal.database]);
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
    providerCalls,
    records,
    models,
    roleId,
    now,
  };
}

test('toStringId preserves Dates, BSON values, null/undefined, and nested documents', () => {
  const id = new mongoose.Types.ObjectId('0123456789abcdef01234567');
  const nestedId = new mongoose.Types.ObjectId('abcdef0123456789abcdef01');
  const now = new Date('2026-02-03T04:05:06.000Z');
  const buffer = Buffer.from('binary');
  const decimal = mongoose.Types.Decimal128.fromString('12.50');
  const input = {
    _id: id,
    deletedAt: now,
    createdAt: now,
    updatedAt: now,
    revision: 4,
    isActive: false,
    nested: {
      roleId: nestedId,
      history: [{ at: now, by: nestedId }],
    },
    nullable: null,
    missing: undefined,
    buffer,
    decimal,
  };
  const output = toStringId(input);
  assert.equal(output._id, id.toHexString());
  assert.equal(output.deletedAt, now);
  assert.ok(output.deletedAt instanceof Date);
  assert.equal(output.createdAt.getTime(), now.getTime());
  assert.equal(output.revision, 4);
  assert.equal(output.isActive, false);
  assert.equal(output.nested.roleId, nestedId.toHexString());
  assert.equal(output.nested.history[0].at, now);
  assert.ok(output.nested.history[0].at instanceof Date);
  assert.equal(output.nested.history[0].by, nestedId.toHexString());
  assert.equal(output.nullable, null);
  assert.ok(Object.hasOwn(output, 'missing'));
  assert.equal(output.missing, undefined);
  assert.strictEqual(output.buffer, buffer);
  assert.strictEqual(output.decimal, decimal);
  assert.deepEqual(toStringId([now, id, null, undefined]), [now, id.toHexString(), null, undefined]);
});

test('ObjectId conversion accepts strings and ObjectIds and rejects invalid values', () => {
  const id = new mongoose.Types.ObjectId();
  assert.equal(String(toObjectId(id.toHexString(), mongoose)), String(id));
  assert.equal(String(toObjectId(id, mongoose)), String(id));
  assert.throws(() => toObjectId('not-an-id', mongoose), { code: 'INVALID_RBAC_INPUT', statusCode: 400 });
  assert.throws(() => toObjectId('A'.repeat(24), mongoose), { code: 'INVALID_RBAC_INPUT' });
});

test('mapError maps documented codes and hides unknown driver failures', () => {
  for (const [code, expectedCode, statusCode] of [
    ['ROLE_NOT_FOUND', 'ROLE_NOT_FOUND', 404],
    ['ROLE_PROTECTED', 'ROLE_PROTECTED', 403],
    ['ROLE_IN_USE', 'ROLE_IN_USE', 409],
    ['ROLE_REVISION_CONFLICT', 'ROLE_REVISION_CONFLICT', 409],
    ['PERMISSION_NOT_FOUND', 'PERMISSION_NOT_FOUND', 404],
    ['MEMBERSHIP_NOT_FOUND', 'MEMBERSHIP_NOT_FOUND', 404],
    ['MEMBERSHIP_ROLE_CONFLICT', 'MEMBERSHIP_ROLE_CONFLICT', 409],
    ['TENANT_SCOPE_VIOLATION', 'TENANT_SCOPE_VIOLATION', 403],
    ['DUPLICATE_RECORD', 'DUPLICATE_RECORD', 409],
    ['DATABASE_OPERATION_FAILED', 'DATABASE_OPERATION_FAILED', 503],
    ['INVALID_RBAC_INPUT', 'INVALID_RBAC_INPUT', 400],
    ['AUTH_TENANT_MISMATCH', 'TENANT_SCOPE_VIOLATION', 403],
    ['TENANT_MISMATCH', 'TENANT_SCOPE_VIOLATION', 403],
    ['REPOSITORY_FAILURE', 'DATABASE_OPERATION_FAILED', 503],
    ['RBAC_CONFIGURATION_ERROR', 'RBAC_CONFIGURATION_ERROR', 500],
  ]) {
    const mapped = mapError({ code, message: 'private detail' });
    assert.equal(mapped.code, expectedCode);
    assert.equal(mapped.statusCode, statusCode);
    assert.doesNotMatch(mapped.publicMessage, /private/);
    assert.doesNotMatch(mapped.message, /private/);
  }
  const unknown = mapError(new Error('driver secret host=internal'));
  assert.equal(unknown.code, 'AUTHORIZATION_SERVICE_ERROR');
  assert.equal(unknown.statusCode, 500);
  assert.doesNotMatch(JSON.stringify(unknown), /driver secret|internal/);
});

test('provider configuration requires explicit active masterConnection and application provider', () => {
  const { master, tenantProvider, createRbacStorage } = setup();
  const base = {
    master,
    masterName: MASTER_NAME,
    masterConnection: {
      readyState: 1,
      db: {},
      getClient() {},
    },
    provider: tenantProvider,
    createRbacStorage,
  };
  assert.throws(() => createRojinRbacProvider({ ...base, masterConnection: undefined }),
    { code: 'RBAC_CONFIGURATION_ERROR', statusCode: 500 });
  assert.throws(() => createRojinRbacProvider({ ...base, masterConnection: { readyState: 0, db: {}, getClient() {} } }),
    { code: 'RBAC_CONFIGURATION_ERROR' });
  assert.throws(() => createRojinRbacProvider({ ...base, provider: undefined }),
    { code: 'RBAC_CONFIGURATION_ERROR' });
  assert.throws(() => createRojinRbacProvider({ ...base, createRbacStorage: undefined }),
    { code: 'RBAC_CONFIGURATION_ERROR' });
  assert.throws(() => createRojinRbacProvider({ ...base, masterName: '../bad' }),
    { code: 'RBAC_CONFIGURATION_ERROR' });
  // A master provider with only repositories is accepted when the connection
  // is supplied explicitly; no invented master.connection property is used.
  const adapter = createRojinRbacProvider({ ...base, master: { tenantRepository: master.tenantRepository } });
  assert.equal(typeof adapter, 'function');
  assert.equal(typeof adapter.initialize, 'function');
  assert.equal(typeof adapter.initializeForProvisioning, 'function');
});

test('production adapter does not create or close connections and has no master.connection reference', () => {
  const source = readFileSync(
    join(__dirname, '../../backend/src/modules/rbac/rojin-storage-adapter.js'),
    'utf8'
  );
  assert.doesNotMatch(source, /mongoose\.createConnection/);
  assert.doesNotMatch(source, /master\.connection/);
  assert.doesNotMatch(source, /tenants?ModelCache/);
  assert.doesNotMatch(source, /\.close\(\)/);
});

test('initialization is explicit, idempotent, and not triggered by resolution or evaluation', async () => {
  const storage = createFakeStorageFactory();
  const { adapter } = setup({ createRbacStorage: storage });

  const preInitRepos = await adapter({ tenantId: TENANT_A });
  assert.equal(storage.calls.initialize, 0);
  const preInit = await preInitRepos.roleRepository.findAll({ tenantId: TENANT_A });
  assert.deepEqual(preInit.data, []);
  assert.equal(storage.calls.initialize, 0);
  assert.equal(storage.calls.createArgs.autoSeed, false);

  const result = await adapter.initialize({ tenantId: TENANT_A });
  assert.deepEqual(result.data, { roles: 5, permissions: 20, associations: 50 });
  assert.equal(storage.calls.initialize, 1);

  const repos = await adapter({ tenantId: TENANT_A });
  assert.equal(storage.calls.initialize, 1);
  assert.equal(repos.tenantId, TENANT_A);
  assert.equal(repos.close, undefined);

  const repeated = await adapter.initialize({ tenantId: TENANT_A });
  assert.equal(repeated, result);
  assert.equal(storage.calls.initialize, 1);
});

test('concurrent initialization shares one seeding operation', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const storage = createFakeStorageFactory({ initializationGate: gate });
  const { adapter } = setup({ createRbacStorage: storage });

  const first = adapter.initialize({ tenantId: TENANT_A });
  const second = adapter.initialize({ tenantId: TENANT_A });
  release();
  const [resultA, resultB] = await Promise.all([first, second]);
  assert.deepEqual(resultA, resultB);
  assert.equal(storage.calls.initialize, 1);
});

test('failed initialization is evicted and retryable', async () => {
  const storage = createFakeStorageFactory({ failInitialization: 1 });
  const { adapter } = setup({ createRbacStorage: storage });
  await assert.rejects(adapter.initialize({ tenantId: TENANT_A }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 });
  assert.equal(storage.calls.initialize, 1);
  const retried = await adapter.initialize({ tenantId: TENANT_A });
  assert.equal(retried.ok, true);
  assert.equal(storage.calls.initialize, 2);
  const repos = await adapter({ tenantId: TENANT_A });
  assert.equal(typeof repos.roleRepository.findAll, 'function');
  assert.equal(storage.calls.initialize, 2);
});

test('ordinary permission repository evaluation does not initialize or seed again', async () => {
  const now = new Date('2026-02-03T04:05:06.000Z');
  const storage = createFakeStorageFactory({
    roles: {
      [TENANT_A]: [{
        _id: new mongoose.Types.ObjectId(),
        key: 'manager',
        name: 'Manager',
        description: '',
        isSystem: true,
        isActive: true,
        revision: 3,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        nested: { created: now },
      }],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repos = await adapter({ tenantId: TENANT_A });
  assert.equal(storage.calls.initialize, 1);
  for (let i = 0; i < 5; i += 1) {
    const result = await repos.roleRepository.findByKey({ tenantId: TENANT_A, key: 'manager' });
    assert.equal(result.ok, true);
    assert.equal(result.data.revision, 3);
    assert.ok(result.data.createdAt instanceof Date);
    assert.equal(result.data.createdAt.getTime(), now.getTime());
    assert.ok(result.data.nested.created instanceof Date);
    assert.equal(result.data.tenantId, TENANT_A);
  }
  assert.equal(storage.calls.initialize, 1);
  assert.equal(storage.calls.read, 5);
});

test('soft-deleted roles preserve deletedAt Date and revision through adapter conversion', async () => {
  const deletedAt = new Date('2026-03-04T05:06:07.000Z');
  const row = {
    _id: new mongoose.Types.ObjectId(),
    key: 'temp-role',
    name: 'Temp',
    description: '',
    isSystem: false,
    isActive: false,
    revision: 2,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: deletedAt,
    deletedAt,
  };
  const storage = createFakeStorageFactory({ roles: { [TENANT_A]: [row] } });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repos = await adapter({ tenantId: TENANT_A });
  const result = await repos.roleRepository.findById({
    tenantId: TENANT_A,
    roleId: row._id.toHexString(),
  });
  assert.equal(result.data.deletedAt, deletedAt);
  assert.ok(result.data.deletedAt instanceof Date);
  assert.equal(result.data.revision, 2);
  assert.equal(result.data.isActive, false);
});

test('role create/find/update/delete use string IDs and tenantIsolation is preserved', async () => {
  const storage = createFakeStorageFactory();
  const { adapter, providerCalls } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  await adapter.initialize({ tenantId: TENANT_B });
  const reposA = await adapter({ tenantId: TENANT_A });
  const reposB = await adapter({ tenantId: TENANT_B });

  const created = await reposA.roleRepository.create({
    tenantId: TENANT_A,
    key: 'content-editor',
    name: 'Content Editor',
  });
  assert.match(created.data._id, /^[a-f0-9]{24}$/);
  assert.ok(created.data.createdAt instanceof Date);
  assert.equal(created.data.tenantId, TENANT_A);

  const found = await reposA.roleRepository.findById({
    tenantId: TENANT_A,
    roleId: created.data._id,
  });
  assert.equal(found.data._id, created.data._id);

  const updated = await reposA.roleRepository.update({
    tenantId: TENANT_A,
    roleId: created.data._id,
    expectedRevision: 0,
    name: 'Renamed',
  });
  assert.equal(updated.data.revision, 1);
  assert.equal(updated.data.name, 'Renamed');

  const deleted = await reposA.roleRepository.delete({
    tenantId: TENANT_A,
    roleId: created.data._id,
    expectedRevision: 1,
  });
  assert.equal(deleted.data.revision, 2);
  assert.equal(deleted.data.isActive, false);
  assert.ok(deleted.data.deletedAt instanceof Date);

  await assert.rejects(reposA.roleRepository.findById({
    tenantId: TENANT_B,
    roleId: created.data._id,
  }), { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });

  const before = providerCalls.length;
  const modelsB = await reposB.roleRepository.findAll({ tenantId: TENANT_B });
  assert.equal(modelsB.ok, true);
  assert.ok(providerCalls.slice(before).every(call => call[1] === TENANT_B));
});

test('storage and callback errors are mapped safely at the adapter boundary', async () => {
  const storage = createFakeStorageFactory({ readError: new Error('private driver detail') });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repos = await adapter({ tenantId: TENANT_A });
  await assert.rejects(repos.roleRepository.findAll({ tenantId: TENANT_A }), error =>
    error.code === 'AUTHORIZATION_SERVICE_ERROR' &&
    error.statusCode === 500 &&
    !JSON.stringify(error).includes('private driver detail'));

  const domainStorage = createFakeStorageFactory({ readError: { code: 'DATABASE_OPERATION_FAILED' } });
  const second = setup({ createRbacStorage: domainStorage }).adapter;
  await second.initialize({ tenantId: TENANT_A });
  const mappedRepos = await second({ tenantId: TENANT_A });
  await assert.rejects(mappedRepos.roleRepository.findAll({ tenantId: TENANT_A }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503, publicMessage: 'Authorization unavailable' });
});

test('provisioning initialization uses provisioning tenant provider and does not activate tenant', async () => {
  const storage = createFakeStorageFactory();
  const { adapter, records, providerCalls } = setup({ createRbacStorage: storage });
  await assert.rejects(adapter.initialize({ tenantId: TENANT_P }),
    { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });
  await assert.rejects(adapter({ tenantId: TENANT_P }),
    { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });

  const result = await adapter.initializeForProvisioning({ tenantId: TENANT_P });
  assert.equal(result.ok, true);
  assert.deepEqual(providerCalls, [['provisioning', TENANT_P, DB_P]]);
  assert.equal(records.get(TENANT_P).status, 'provisioning');
  assert.deepEqual(storage.calls.allowProvisioning, [true]);

  await assert.rejects(adapter({ tenantId: TENANT_P }),
    { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });
  records.get(TENANT_P).status = 'active';
  const repos = await adapter({ tenantId: TENANT_P });
  assert.equal(typeof repos.roleRepository.findAll, 'function');
  assert.equal(records.get(TENANT_P).status, 'active');
});

function roleRow(overrides = {}) {
  const now = new Date('2026-01-01T00:00:00.000Z');
  return {
    _id: new mongoose.Types.ObjectId(),
    key: 'manager',
    name: 'Manager',
    description: '',
    isSystem: true,
    isActive: true,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  };
}

function permissionRow(key, overrides = {}) {
  const [resource, action] = key.split('.');
  return { _id: new mongoose.Types.ObjectId(), key, resource, action, ...overrides };
}

async function readyAdapter(storageOptions = {}, tenantId = TENANT_A) {
  const storage = createFakeStorageFactory(storageOptions);
  const context = setup({ createRbacStorage: storage });
  await context.adapter.initialize({ tenantId });
  return { ...context, storage, repos: await context.adapter({ tenantId }) };
}

test('role repository protects system roles, blocks in-use deletion, and rejects revisions', async () => {
  const system = roleRow({ key: 'manager' });
  const custom = roleRow({ _id: new mongoose.Types.ObjectId(), key: 'editor', name: 'Editor',
    isSystem: false, revision: 2 });
  const storage = createFakeStorageFactory({
    roles: { [TENANT_A]: [system, custom] },
    memberships: { [TENANT_A]: [{ userId: 'u1', role: 'editor', status: 'active' }] },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repos = await adapter({ tenantId: TENANT_A });
  const id = String(custom._id);
  const writesBefore = storage.calls.write;

  for (const key of ['owner', 'admin', 'manager', 'viewer', 'member']) {
    await assert.rejects(repos.roleRepository.create({ tenantId: TENANT_A, key, name: key }),
      { code: 'ROLE_PROTECTED', statusCode: 403 });
  }
  assert.equal(storage.calls.write, writesBefore);

  await assert.rejects(repos.roleRepository.delete({ tenantId: TENANT_A, roleId: id,
    expectedRevision: 2 }), { code: 'ROLE_IN_USE', statusCode: 409 });
  await assert.rejects(repos.roleRepository.update({ tenantId: TENANT_A, roleId: id,
    expectedRevision: 1, name: 'Stale' }), { code: 'ROLE_REVISION_CONFLICT', statusCode: 409 });
  await assert.rejects(repos.roleRepository.delete({ tenantId: TENANT_A, roleId: id,
    expectedRevision: 1 }), { code: 'ROLE_REVISION_CONFLICT', statusCode: 409 });
  await assert.rejects(repos.roleRepository.update({ tenantId: TENANT_A,
    roleId: String(new mongoose.Types.ObjectId()), expectedRevision: 0, name: 'Missing' }),
  { code: 'ROLE_NOT_FOUND', statusCode: 404 });
  await assert.rejects(repos.roleRepository.delete({ tenantId: TENANT_A,
    roleId: String(system._id), expectedRevision: 0 }),
  { code: 'ROLE_PROTECTED', statusCode: 403 });
  await assert.rejects(repos.roleRepository.update({ tenantId: TENANT_A,
    roleId: String(system._id), expectedRevision: 0, name: 'Changed' }),
  { code: 'ROLE_PROTECTED', statusCode: 403 });

  const all = await repos.roleRepository.findAll({ tenantId: TENANT_A });
  assert.equal(all.data.length, 2);
  const byKey = await repos.roleRepository.findByKey({ tenantId: TENANT_A, key: 'manager' });
  assert.equal(byKey.data.key, 'manager');
  assert.ok(byKey.data.createdAt instanceof Date);
});

test('permission repository covers all read methods and input validation', async () => {
  const usersRead = permissionRow('users.read');
  const rolesRead = permissionRow('roles.read');
  const storage = createFakeStorageFactory({
    permissions: { [TENANT_A]: [usersRead, rolesRead] },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repo = (await adapter({ tenantId: TENANT_A })).permissionRepository;

  const byKey = await repo.findByKey({ tenantId: TENANT_A, key: 'users.read' });
  assert.equal(byKey.data._id, String(usersRead._id));
  assert.equal(byKey.data.tenantId, TENANT_A);
  const missing = await repo.findByKey({ tenantId: TENANT_A, key: 'missing.permission' });
  assert.equal(missing.data, null);
  const byResourceAction = await repo.findByResourceAndAction({
    tenantId: TENANT_A, resource: 'roles', action: 'read',
  });
  assert.equal(byResourceAction.data.key, 'roles.read');
  const all = await repo.findAll({ tenantId: TENANT_A });
  assert.equal(all.data.length, 2);
  assert.ok(all.data.every(row => row.tenantId === TENANT_A));
  const byIds = await repo.findByIds({
    tenantId: TENANT_A, permissionIds: [String(usersRead._id), String(rolesRead._id)],
  });
  assert.equal(byIds.data.length, 2);
  const objectIds = await repo.findByIds({
    tenantId: TENANT_A, permissionIds: [usersRead._id],
  });
  assert.equal(objectIds.data[0].key, 'users.read');
  await assert.rejects(repo.findByIds({ tenantId: TENANT_A, permissionIds: [] }),
    { code: 'INVALID_RBAC_INPUT', statusCode: 400 });
  await assert.rejects(repo.findByIds({
    tenantId: TENANT_A, permissionIds: [String(usersRead._id), String(usersRead._id)],
  }), { code: 'INVALID_RBAC_INPUT', statusCode: 400 });
  const readsBefore = storage.calls.read;
  await assert.rejects(repo.findByIds({ tenantId: TENANT_A, permissionIds: [] }),
    { code: 'INVALID_RBAC_INPUT' });
  assert.equal(storage.calls.read, readsBefore);
});

test('permission assignment and removal use write fence, revisions, and grants', async () => {
  const role = roleRow({ key: 'editor', name: 'Editor', isSystem: false, revision: 0 });
  const p1 = permissionRow('users.read');
  const p2 = permissionRow('roles.read');
  const storage = createFakeStorageFactory({
    roles: { [TENANT_A]: [role] },
    permissions: { [TENANT_A]: [p1, p2] },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repo = (await adapter({ tenantId: TENANT_A })).rolePermissionRepository;
  const roleId = String(role._id);
  const writesBefore = storage.calls.write;

  const assigned = await repo.assignPermissions({
    tenantId: TENANT_A, roleId, expectedRevision: 0,
    permissionIds: [String(p1._id), String(p2._id)],
  });
  assert.equal(assigned.data.revision, 1);
  assert.equal(storage.calls.write, writesBefore + 1);
  const grants = await repo.findPermissionsByRoleId({ tenantId: TENANT_A, roleId });
  assert.equal(grants.data.length, 2);
  assert.ok(grants.data.every(row => row.roleId === roleId && row.tenantId === TENANT_A));

  const repeated = await repo.assignPermissions({
    tenantId: TENANT_A, roleId, expectedRevision: 1,
    permissionIds: [String(p1._id), String(p2._id)],
  });
  assert.equal(repeated.data.revision, 1);
  assert.equal(storage.calls.write, writesBefore + 2);
  await assert.rejects(repo.assignPermissions({
    tenantId: TENANT_A, roleId, expectedRevision: 0, permissionIds: [String(p1._id)],
  }), { code: 'ROLE_REVISION_CONFLICT', statusCode: 409 });
  await assert.rejects(repo.assignPermissions({
    tenantId: TENANT_A, roleId, expectedRevision: 1,
    permissionIds: [String(new mongoose.Types.ObjectId())],
  }), { code: 'PERMISSION_NOT_FOUND', statusCode: 404 });
  await assert.rejects(repo.assignPermissions({
    tenantId: TENANT_A, roleId, expectedRevision: 1, permissionIds: [],
  }), { code: 'INVALID_RBAC_INPUT', statusCode: 400 });

  const removed = await repo.removePermission({
    tenantId: TENANT_A, roleId, expectedRevision: 1, permissionId: String(p2._id),
  });
  assert.equal(removed.data.revision, 2);
  const remaining = await repo.findPermissionsByRoleId({ tenantId: TENANT_A, roleId });
  assert.equal(remaining.data.length, 1);
  assert.equal(remaining.data[0].permissionId, String(p1._id));
  await assert.rejects(repo.removePermission({
    tenantId: TENANT_A, roleId, expectedRevision: 2, permissionId: String(new mongoose.Types.ObjectId()),
  }), { code: 'PERMISSION_NOT_FOUND', statusCode: 404 });
  await assert.rejects(repo.removePermission({
    tenantId: TENANT_A, roleId, expectedRevision: 1, permissionId: String(p1._id),
  }), { code: 'ROLE_REVISION_CONFLICT', statusCode: 409 });
  await assert.rejects(repo.findPermissionsByRoleId({
    tenantId: TENANT_A, roleId: String(new mongoose.Types.ObjectId()),
  }), { code: 'ROLE_NOT_FOUND', statusCode: 404 });
});

test('membership repository reads members and enforces role update protections', async () => {
  const manager = roleRow({ key: 'manager', name: 'Manager', isSystem: true });
  const storage = createFakeStorageFactory({
    roles: { [TENANT_A]: [manager] },
    memberships: {
      [TENANT_A]: [
        { userId: 'u1', role: 'member', status: 'active' },
        { userId: 'owner1', role: 'owner', status: 'active' },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repo = (await adapter({ tenantId: TENANT_A })).membershipRepository;

  const one = await repo.findByUserAndTenant({ tenantId: TENANT_A, userId: 'u1' });
  assert.equal(one.data.role, 'member');
  assert.equal(one.data.tenantId, TENANT_A);
  const missing = await repo.findByUserAndTenant({ tenantId: TENANT_A, userId: 'missing' });
  assert.equal(missing.data, null);
  const all = await repo.findMembersByTenant({ tenantId: TENANT_A });
  assert.equal(all.data.length, 2);

  await assert.rejects(repo.updateRole({ tenantId: TENANT_A, userId: 'u1',
    roleKey: 'owner', expectedRole: 'member' }), { code: 'ROLE_PROTECTED', statusCode: 403 });
  await assert.rejects(repo.updateRole({ tenantId: TENANT_A, userId: 'owner1',
    roleKey: 'manager', expectedRole: 'owner' }), { code: 'ROLE_PROTECTED', statusCode: 403 });
  await assert.rejects(repo.updateRole({ tenantId: TENANT_A, userId: 'missing',
    roleKey: 'manager', expectedRole: 'member' }), { code: 'MEMBERSHIP_NOT_FOUND', statusCode: 404 });
  await assert.rejects(repo.updateRole({ tenantId: TENANT_A, userId: 'u1',
    roleKey: 'manager', expectedRole: 'manager' }), { code: 'MEMBERSHIP_ROLE_CONFLICT', statusCode: 409 });
  await assert.rejects(repo.updateRole({ tenantId: TENANT_A, userId: 'u1',
    roleKey: 'missing-role', expectedRole: 'member' }), { code: 'ROLE_NOT_FOUND', statusCode: 404 });
  await assert.rejects(repo.updateRole({ tenantId: TENANT_A, userId: 'u1',
    roleKey: '', expectedRole: 'member' }), { code: 'INVALID_RBAC_INPUT', statusCode: 400 });
  await assert.rejects(repo.updateRole({ tenantId: TENANT_A, userId: 'u1',
    roleKey: 'manager', expectedRole: ' member' }), { code: 'INVALID_RBAC_INPUT', statusCode: 400 });

  const updated = await repo.updateRole({ tenantId: TENANT_A, userId: 'u1',
    roleKey: 'manager', expectedRole: 'member' });
  assert.equal(updated.data.role, 'manager');
  assert.ok(updated.data.updatedAt instanceof Date);
});

test('adapter routes reads and mutations through read/write storage operations', async () => {
  const storage = createFakeStorageFactory();
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repos = await adapter({ tenantId: TENANT_A });
  const baseline = { read: storage.calls.read, write: storage.calls.write };

  const created = await repos.roleRepository.create({ tenantId: TENANT_A, key: 'writer', name: 'Writer' });
  assert.equal(storage.calls.write, baseline.write + 1);
  await repos.roleRepository.findById({ tenantId: TENANT_A, roleId: created.data._id });
  assert.equal(storage.calls.read, baseline.read + 1);
  await repos.roleRepository.findByKey({ tenantId: TENANT_A, key: 'writer' });
  assert.equal(storage.calls.read, baseline.read + 2);
  await repos.roleRepository.findAll({ tenantId: TENANT_A });
  assert.equal(storage.calls.read, baseline.read + 3);
});

test('scoped compatibility works with adapter repositories and tenant checks', async () => {
  const row = roleRow({ key: 'manager', name: 'Manager', isSystem: true, revision: 3 });
  const storage = createFakeStorageFactory({ roles: { [TENANT_A]: [row] } });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const call = await scoped(adapter, TENANT_A);
  const result = await call('roleRepository', 'findByKey', { key: 'manager' });
  assert.equal(result._id, String(row._id));
  assert.equal(result.tenantId, TENANT_A);
  assert.ok(result.createdAt instanceof Date);
  await assert.rejects(scoped(adapter, 'bad'), { code: 'INVALID_RBAC_INPUT', statusCode: 400 });
});

test('provider resolution and initialization failures are mapped and not cached', async () => {
  const { createProvider, tenantProvider, models } = setup();
  const original = tenantProvider.getTenantModels;
  tenantProvider.getTenantModels = async () => {
    throw Object.assign(new Error('private provider detail'), { code: 'TENANT_MISMATCH' });
  };
  const adapter = createProvider();
  const mapped = await adapter.initialize({ tenantId: TENANT_A }).then(() => null, error => error);
  assert.equal(mapped.code, 'TENANT_SCOPE_VIOLATION');
  assert.equal(mapped.statusCode, 403);
  assert.doesNotMatch(JSON.stringify(mapped), /private provider/);

  tenantProvider.getTenantModels = async () => {
    throw new Error('private driver detail');
  };
  await assert.rejects(adapter.initialize({ tenantId: TENANT_A }), error =>
    error.code === 'AUTHORIZATION_SERVICE_ERROR' && error.statusCode === 500 &&
    !JSON.stringify(error).includes('private driver'));

  tenantProvider.getTenantModels = async () => ({ Role: {}, Permission: {},
    RolePermission: {}, Membership: undefined });
  tenantProvider.getTenantModels = async () => {
    const result = { ...models[DB_A] };
    delete result.Membership;
    return result;
  };
  await assert.rejects(adapter.initialize({ tenantId: TENANT_A }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 });

  tenantProvider.getTenantModels = original;
  const storage = createFakeStorageFactory();
  const second = setup({ createRbacStorage: () => { throw new Error('private raw storage'); } }).createProvider();
  await assert.rejects(second.initialize({ tenantId: TENANT_A }), error =>
    error.code === 'AUTHORIZATION_SERVICE_ERROR' && error.statusCode === 500 &&
    !JSON.stringify(error).includes('private raw'));
  const working = setup({ createRbacStorage: storage }).createProvider();
  const result = await working.initialize({ tenantId: TENANT_A });
  assert.equal(result.ok, true);
  assert.equal(storage.calls.initialize, 1);
});

test('initialization result verification failure is evicted and retryable', async () => {
  const options = { initializeResult: { roles: 0, permissions: 20, associations: 0 } };
  const storage = createFakeStorageFactory(options);
  const { adapter } = setup({ createRbacStorage: storage });
  await assert.rejects(adapter.initialize({ tenantId: TENANT_A }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 });
  assert.equal(storage.calls.initialize, 1);
  options.initializeResult = { roles: 5, permissions: 20, associations: 50 };
  const result = await adapter.initialize({ tenantId: TENANT_A });
  assert.equal(result.data.roles, 5);
  assert.equal(storage.calls.initialize, 2);
});

test('cache revalidates suspended tenants and does not return stale success', async () => {
  const storage = createFakeStorageFactory();
  const { adapter, records } = setup({ createRbacStorage: storage });
  const first = await adapter.initialize({ tenantId: TENANT_A });
  assert.equal(storage.calls.initialize, 1);

  records.get(TENANT_A).status = 'suspended';
  await assert.rejects(adapter.initialize({ tenantId: TENANT_A }),
    { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });
  await assert.rejects(adapter({ tenantId: TENANT_A }),
    { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });
  assert.equal(storage.calls.initialize, 1);

  records.get(TENANT_A).status = 'active';
  const again = await adapter.initialize({ tenantId: TENANT_A });
  assert.equal(again, first);
  assert.equal(storage.calls.initialize, 1);
});

test('cache separates provisioning and active authorization without duplicate seed', async () => {
  const storage = createFakeStorageFactory();
  const { adapter, records } = setup({ createRbacStorage: storage });
  const seeded = await adapter.initializeForProvisioning({ tenantId: TENANT_P });
  assert.equal(storage.calls.initialize, 1);
  await assert.rejects(adapter.initialize({ tenantId: TENANT_P }),
    { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });
  assert.equal(storage.calls.initialize, 1);

  records.get(TENANT_P).status = 'active';
  const active = await adapter.initialize({ tenantId: TENANT_P });
  assert.equal(active, seeded);
  assert.equal(storage.calls.initialize, 1);
});

test('database assignment changes invalidate cached initialization', async () => {
  const storage = createFakeStorageFactory();
  const { adapter, records, providerCalls, models } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  assert.equal(storage.calls.initialize, 1);

  records.get(TENANT_A)._internal.database = DB_ALT;
  const second = await adapter.initialize({ tenantId: TENANT_A });
  assert.equal(second.ok, true);
  assert.equal(storage.calls.initialize, 2);
  assert.equal(providerCalls.at(-1)[2], DB_ALT);
  assert.equal(storage.calls.createArgsList.at(-1).models.Role, models[DB_ALT].Role);
});

test('shutdown during pending initialization rejects and does not cache success', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const storage = createFakeStorageFactory({ initializationGate: gate });
  const { createProvider } = setup({ createRbacStorage: storage });
  let draining = false;
  const adapter = createProvider({ isDraining: () => draining });

  const pending = adapter.initialize({ tenantId: TENANT_A });
  while (storage.calls.initialize === 0) {
    await new Promise(resolve => setImmediate(resolve));
  }
  draining = true;
  release();
  await assert.rejects(pending, { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 });
  assert.equal(storage.calls.initialize, 1);
  await assert.rejects(adapter({ tenantId: TENANT_A }),
    { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 });

  draining = false;
  const retried = await adapter.initialize({ tenantId: TENANT_A });
  assert.equal(retried.ok, true);
  assert.equal(storage.calls.initialize, 2);
});

test('concurrent initialization for different tenants remains independent', async () => {
  const storage = createFakeStorageFactory();
  const { adapter } = setup({ createRbacStorage: storage });
  const [a, b] = await Promise.all([
    adapter.initialize({ tenantId: TENANT_A }),
    adapter.initialize({ tenantId: TENANT_B }),
  ]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(storage.calls.initialize, 2);
  assert.deepEqual(storage.calls.initializeArgs.map(args => args.tenantId).sort(),
    [TENANT_A, TENANT_B].sort());
});

// ---- Correction 1: Membership filtering (active only) ----

test('findMembersByTenant returns only active memberships', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [
        { userId: 'u1', role: 'member', status: 'active' },
        { userId: 'u2', role: 'owner', status: 'suspended' },
        { userId: 'u3', role: 'member', status: 'active' },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repos = await adapter({ tenantId: TENANT_A });

  const result = await repos.membershipRepository.findMembersByTenant({ tenantId: TENANT_A });
  assert.equal(result.ok, true);
  assert.equal(result.data.length, 2);
  assert.ok(result.data.every((m) => m.status === 'active'));
  assert.ok(result.data.every((m) => m.tenantId === TENANT_A));
});

test('findMembersByTenant excludes suspended memberships', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [
        { userId: 'u1', role: 'member', status: 'active' },
        { userId: 'u2', role: 'owner', status: 'suspended' },
      ],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repos = await adapter({ tenantId: TENANT_A });

  const result = await repos.membershipRepository.findMembersByTenant({ tenantId: TENANT_A });
  assert.equal(result.ok, true);
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0].userId, 'u1');
  assert.equal(result.data[0].status, 'active');
  assert.equal(result.data[0].tenantId, TENANT_A);
});

test('findMembersByTenant preserves tenant isolation', async () => {
  const storage = createFakeStorageFactory({
    memberships: {
      [TENANT_A]: [{ userId: 'u1', role: 'member', status: 'active' }],
      [TENANT_B]: [{ userId: 'u2', role: 'owner', status: 'active' }],
    },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  await adapter.initialize({ tenantId: TENANT_B });
  const reposA = await adapter({ tenantId: TENANT_A });
  const reposB = await adapter({ tenantId: TENANT_B });

  const resultA = await reposA.membershipRepository.findMembersByTenant({ tenantId: TENANT_A });
  const resultB = await reposB.membershipRepository.findMembersByTenant({ tenantId: TENANT_B });

  assert.equal(resultA.data.length, 1);
  assert.equal(resultA.data[0].userId, 'u1');
  assert.equal(resultB.data.length, 1);
  assert.equal(resultB.data[0].userId, 'u2');
});

test('findMembersByTenant returns empty array when no memberships', async () => {
  const storage = createFakeStorageFactory({
    memberships: { [TENANT_A]: [] },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repos = await adapter({ tenantId: TENANT_A });

  const result = await repos.membershipRepository.findMembersByTenant({ tenantId: TENANT_A });
  assert.equal(result.ok, true);
  assert.equal(result.data.length, 0);
  assert.deepEqual(result.data, []);
});

test('findMembersByTenant empty result has correct repository return structure', async () => {
  const storage = createFakeStorageFactory({
    memberships: { [TENANT_A]: [] },
  });
  const { adapter } = setup({ createRbacStorage: storage });
  await adapter.initialize({ tenantId: TENANT_A });
  const repos = await adapter({ tenantId: TENANT_A });

  const result = await repos.membershipRepository.findMembersByTenant({ tenantId: TENANT_A });
  assert.equal(result.ok, true);
  assert.ok(Array.isArray(result.data));
  assert.equal(result.data.length, 0);
});

// ---- Correction 2: Transaction topology error mapping ----

test('TRANSACTIONS_REQUIRED topology error maps to AUTHORIZATION_SERVICE_ERROR (500)', () => {
  const { mapError } = require('./rojin-storage-adapter.js');
  // TRANSACTIONS_REQUIRED is not explicitly handled by mapError; it falls
  // through to the unknown-error handler. In the real flow, protect() in
  // rbac-storage.js converts it to DATABASE_OPERATION_FAILED (503) before
  // it reaches mapError, so the end-user sees 503. The specific topology
  // diagnostic is lost.
  const mapped = mapError({
    code: 'TRANSACTIONS_REQUIRED',
    message: 'Transaction-capable MongoDB deployment required',
  });
  assert.equal(mapped.code, 'AUTHORIZATION_SERVICE_ERROR');
  assert.equal(mapped.statusCode, 500);
  assert.doesNotMatch(JSON.stringify(mapped), /Transaction-capable/);
});

test('DATABASE_OPERATION_FAILED maps to 503 (topology error end state)', () => {
  const { mapError } = require('./rojin-storage-adapter.js');
  // protect() in rbac-storage.js converts TRANSACTIONS_REQUIRED to
  // DATABASE_OPERATION_FAILED before mapError sees it.
  const mapped = mapError({
    code: 'DATABASE_OPERATION_FAILED',
    message: 'private detail',
  });
  assert.equal(mapped.code, 'DATABASE_OPERATION_FAILED');
  assert.equal(mapped.statusCode, 503);
  assert.doesNotMatch(mapped.publicMessage, /private/);
  assert.doesNotMatch(mapped.message, /private/);
});
