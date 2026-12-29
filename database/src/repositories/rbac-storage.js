'use strict';

const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const {
  getMasterConnection,
} = require('../database/master-connection');

const {
  createMasterTransactionRunner,
} = require('../database/master-transaction');

const {
  ROLE_KEY_PATTERN,
  SYSTEM_ROLE_KEYS,
} = require('../models/role.model');

const {
  PERMISSION_KEYS,
  PERMISSION_CATALOGUE,
  SYSTEM_ROLE_SEEDS,
} = require('../database/rbac-policy');

const ERROR_CODES = new Set([
  'ROLE_NOT_FOUND',
  'ROLE_PROTECTED',
  'ROLE_IN_USE',
  'ROLE_REVISION_CONFLICT',
  'PERMISSION_NOT_FOUND',
  'MEMBERSHIP_NOT_FOUND',
  'MEMBERSHIP_ROLE_CONFLICT',
  'LAST_OWNER_PROTECTED',
  'TENANT_SCOPE_VIOLATION',
  'DUPLICATE_RECORD',
  'DATABASE_OPERATION_FAILED',
  'TRANSACTIONS_REQUIRED',
  'INVALID_RBAC_INPUT',
]);

const COLLECTIONS = Object.freeze({
  Role: 'roles',
  Permission: 'permissions',
  RolePermission: 'rolepermissions',
  Membership: 'memberships',
  Session: 'sessions',
});

const initializedIndexes = new WeakMap();
const initializedSeeds = new WeakMap();

function failure(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function reject(code) {
  throw failure(code);
}

function success(data) {
  return { ok: true, data };
}

async function protect(work) {
  try {
    return await work();
  } catch (error) {
    if (ERROR_CODES.has(error?.code)) {
      throw error;
    }

    if (error?.code === 11000) {
      reject('DUPLICATE_RECORD');
    }

    reject('DATABASE_OPERATION_FAILED');
  }
}

function objectId(value) {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{24}$/u.test(value)
  ) {
    reject('INVALID_RBAC_INPUT');
  }

  return new mongoose.Types.ObjectId(value);
}

function roleKey(value) {
  if (
    typeof value !== 'string' ||
    !ROLE_KEY_PATTERN.test(value)
  ) {
    reject('INVALID_RBAC_INPUT');
  }

  return value;
}

function expectedRevision(value) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value >= Number.MAX_SAFE_INTEGER
  ) {
    reject('INVALID_RBAC_INPUT');
  }

  return value;
}

function metadata(name, description = '') {
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    /[\x00-\x1f\x7f]/u.test(name) ||
    typeof description !== 'string'
  ) {
    reject('INVALID_RBAC_INPUT');
  }

  const normalizedName = name.trim();

  if (
    SYSTEM_ROLE_KEYS.includes(
      normalizedName.normalize('NFKC').toLowerCase()
    )
  ) {
    reject('ROLE_PROTECTED');
  }

  return {
    name: normalizedName,
    description,
  };
}

function validDate(value) {
  return (
    value instanceof Date &&
    Number.isFinite(value.getTime())
  );
}

function roleRecord(row) {
  if (!row) {
    return null;
  }

  if (
    !row._id ||
    typeof row.key !== 'string' ||
    !ROLE_KEY_PATTERN.test(row.key) ||
    typeof row.name !== 'string' ||
    !row.name.trim() ||
    /[\x00-\x1f\x7f]/u.test(row.name) ||
    typeof row.description !== 'string' ||
    typeof row.isSystem !== 'boolean' ||
    typeof row.isActive !== 'boolean' ||
    row.isSystem !== SYSTEM_ROLE_KEYS.includes(row.key) ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0 ||
    (row.deletedAt != null &&
      (!validDate(row.deletedAt) || row.isActive)) ||
    (row.isSystem &&
      (!row.isActive || row.deletedAt != null)) ||
    !validDate(row.createdAt) ||
    !validDate(row.updatedAt)
  ) {
    reject('DATABASE_OPERATION_FAILED');
  }

  const id = String(row._id);

  if (!/^[a-f0-9]{24}$/u.test(id)) {
    reject('DATABASE_OPERATION_FAILED');
  }

  return {
    _id: id,
    key: row.key,
    name: row.name,
    description: row.description,
    isSystem: row.isSystem,
    isActive: row.isActive,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt ?? null,
  };
}

function permissionRecord(row) {
  if (!row) {
    return null;
  }

  const id = String(row._id);

  if (
    !/^[a-f0-9]{24}$/u.test(id) ||
    !PERMISSION_KEYS.includes(row.key) ||
    row.key !== row.resource + '.' + row.action
  ) {
    reject('DATABASE_OPERATION_FAILED');
  }

  return {
    _id: id,
    key: row.key,
    resource: row.resource,
    action: row.action,
  };
}

async function mutableRole(
  roles,
  id,
  revision,
  session
) {
  const row = await roles.findOne(
    { _id: id },
    { session }
  );

  const record = roleRecord(row);

  if (!record) {
    reject('ROLE_NOT_FOUND');
  }

  if (record.isSystem) {
    reject('ROLE_PROTECTED');
  }

  if (!record.isActive || record.deletedAt != null) {
    reject('ROLE_NOT_FOUND');
  }

  if (record.revision !== revision) {
    reject('ROLE_REVISION_CONFLICT');
  }

  return record;
}

async function ensureIndexes(client, db) {
  let cache = initializedIndexes.get(client);

  if (!cache) {
    cache = new Map();
    initializedIndexes.set(client, cache);
  }

  const name = db.databaseName;

  if (cache.has(name)) {
    return cache.get(name);
  }

  const task = (async () => {
    await db.collection('roles').createIndexes([
      {
        key: { key: 1 },
        unique: true,
        name: 'rbac_role_key_unique',
      },
      {
        key: { isActive: 1, key: 1 },
        name: 'rbac_role_active_lookup',
      },
    ]);

    await db.collection('permissions').createIndexes([
      {
        key: { key: 1 },
        unique: true,
        name: 'rbac_permission_key_unique',
      },
      {
        key: { resource: 1, action: 1 },
        unique: true,
        name: 'rbac_permission_resource_action_unique',
      },
    ]);

    await db.collection('rolepermissions').createIndex(
      { roleId: 1, permissionId: 1 },
      {
        unique: true,
        name: 'rbac_role_permission_unique',
      }
    );

    await db.collection('memberships').createIndex(
      { userId: 1 },
      {
        unique: true,
        name: 'userId_1',
      }
    );

    await db.collection('memberships').createIndex(
      { role: 1, status: 1 },
      {
        name: 'rbac_membership_role_status',
      }
    );
  })();

  cache.set(name, task);

  try {
    await task;
  } catch (error) {
    cache.delete(name);
    throw error;
  }
}

async function seedDefaults({
  roles,
  permissions,
  grants,
  session,
}) {
  const now = new Date();

  const records = await permissions.find(
    {},
    { session }
  ).toArray();

  const permissionIds = new Map();

  let createdPermissions = 0;
  let createdRoles = 0;
  let createdAssociations = 0;

  // Reject unknown or malformed permission definitions.
  // Never silently introduce unapproved permissions.

  for (const row of records) {
    const record = permissionRecord(row);

    if (permissionIds.has(record.key)) {
      reject('DATABASE_OPERATION_FAILED');
    }

    permissionIds.set(record.key, row._id);
  }

  for (const definition of PERMISSION_CATALOGUE) {
    if (permissionIds.has(definition.key)) {
      continue;
    }

    const row = {
      _id: new mongoose.Types.ObjectId(),
      ...definition,
      createdAt: now,
      updatedAt: now,
    };

    await permissions.insertOne(row, { session });

    permissionIds.set(row.key, row._id);

    createdPermissions += 1;
  }

  let totalAssociations = 0;

  for (const definition of SYSTEM_ROLE_SEEDS) {
    let row = await roles.findOne(
      { key: definition.key },
      { session }
    );

    const newlyCreated = !row;

    if (!row) {
      row = {
        _id: new mongoose.Types.ObjectId(),
        key: definition.key,
        name: definition.name,
        description: '',
        isSystem: true,
        isActive: true,
        revision: 0,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      await roles.insertOne(row, { session });

      createdRoles += 1;
    }

    const record = roleRecord(row);

    if (
      !record.isSystem ||
      !record.isActive ||
      record.deletedAt !== null ||
      record.name !== definition.name
    ) {
      reject('DATABASE_OPERATION_FAILED');
    }

    const expected = new Map(
      definition.permissionKeys.map(key => {
        const id = permissionIds.get(key);

        if (!id) {
          reject('DATABASE_OPERATION_FAILED');
        }

        return [String(id), id];
      })
    );

    const existing = await grants.find(
      { roleId: row._id },
      { session }
    ).toArray();

    const assigned = new Set();

    for (const grant of existing) {
      const id = String(grant.permissionId);

      // Additional grants on protected roles require a
      // separately approved policy migration.

      if (
        !expected.has(id) ||
        assigned.has(id)
      ) {
        reject('DATABASE_OPERATION_FAILED');
      }

      assigned.add(id);
    }

    const missing = [];

    for (const [id, permissionId] of expected) {
      if (!assigned.has(id)) {
        missing.push({
          roleId: row._id,
          permissionId,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    if (missing.length > 0) {
      await grants.insertMany(
        missing,
        { session }
      );

      createdAssociations += missing.length;

      // A repair of an existing protected role's approved
      // associations advances its revision.

      if (!newlyCreated) {
        const revision = expectedRevision(record.revision);

        const result = await roles.updateOne(
          {
            _id: row._id,
            isSystem: true,
            revision,
          },
          {
            $inc: {
              revision: 1,
            },
            $set: {
              updatedAt: now,
            },
          },
          { session }
        );

        if (result.matchedCount !== 1) {
          reject('ROLE_REVISION_CONFLICT');
        }
      }
    }

    totalAssociations += expected.size;
  }

  return {
    permissions: PERMISSION_CATALOGUE.length,
    roles: SYSTEM_ROLE_SEEDS.length,
    associations: totalAssociations,
    createdPermissions,
    createdRoles,
    createdAssociations,
  };
}

function createRbacStorage({
  tenantId,
  models,
  masterConnection,
  allowProvisioning = false,
  autoSeed = true,
} = {}) {
  if (
    typeof tenantId !== 'string' ||
    !/^[a-f0-9]{24}$/u.test(tenantId)
  ) {
    reject('TENANT_SCOPE_VIOLATION');
  }

  const entries = Object.entries(models || {});

  if (entries.length === 0) {
    reject('DATABASE_OPERATION_FAILED');
  }

  const connection = entries[0][1]?.db;

  for (const [name, model] of entries) {
    if (
      !model ||
      !Object.hasOwn(COLLECTIONS, name) ||
      model.modelName !== name ||
      model.db !== connection ||
      model.collection?.name !== COLLECTIONS[name]
    ) {
      reject('DATABASE_OPERATION_FAILED');
    }
  }

  const databaseName = connection?.name;

  if (
    typeof databaseName !== 'string' ||
    !databaseName ||
    Buffer.byteLength(databaseName, 'utf8') > 63 ||
    /[\s\x00-\x1f\x7f/\\."$*<>:|?]/u.test(databaseName)
  ) {
    reject('TENANT_SCOPE_VIOLATION');
  }

  const id = objectId(tenantId);

  function checkScope(input) {
    if (
      !input ||
      input.tenantId !== tenantId
    ) {
      reject('TENANT_SCOPE_VIOLATION');
    }
  }

  function master() {
    const current =
      masterConnection || getMasterConnection();

    if (
      !current ||
      current.readyState !== 1 ||
      !current.db ||
      typeof current.getClient !== 'function'
    ) {
      reject('DATABASE_OPERATION_FAILED');
    }

    if (
      [
        'admin',
        'local',
        'config',
        current.db.databaseName.toLowerCase(),
      ].includes(databaseName.toLowerCase())
    ) {
      reject('TENANT_SCOPE_VIOLATION');
    }

    return current;
  }

  async function verifyBinding(masterDb, session) {
    const filter = {
      _id: id,
      status: allowProvisioning === true
        ? { $in: ['active', 'provisioning'] }
        : 'active',
      '_internal.database': databaseName,
    };

    const tenant = await masterDb.collection('tenants')
      .findOne(filter, session ? { session } : {});

    if (!tenant) {
      reject('TENANT_SCOPE_VIOLATION');
    }

    return filter;
  }

  function collections(db) {
    return {
      roles: db.collection('roles'),
      permissions: db.collection('permissions'),
      grants: db.collection('rolepermissions'),
      memberships: db.collection('memberships'),
      sessions: db.collection(COLLECTIONS.Session),
    };
  }

  async function runFenced(current, work) {
    const runner = createMasterTransactionRunner({
      masterConnection: current,
    });

    return runner.run(async ({
      masterDb,
      client,
      session,
    }) => {
      const filter = await verifyBinding(
        masterDb,
        session
      );

      const result = await masterDb
        .collection('tenants')
        .updateOne(
          filter,
          {
            $set: {
              _rbacWriteFence: randomUUID(),
            },
          },
          { session }
        );

      if (result.matchedCount !== 1) {
        reject('TENANT_SCOPE_VIOLATION');
      }

      return work({
        ...collections(client.db(databaseName)),
        session,
      });
    });
  }

  function seedCache(current) {
    const client = current.getClient();

    let cache = initializedSeeds.get(client);

    if (!cache) {
      cache = new Map();
      initializedSeeds.set(client, cache);
    }

    return cache;
  }

  const seedKey = tenantId + ':' + databaseName;

  async function seed(current) {
    await verifyBinding(current.db);

    const client = current.getClient();

    await ensureIndexes(
      client,
      client.db(databaseName)
    );

    return runFenced(
      current,
      seedDefaults
    );
  }

  async function ensureSeed(current) {
    const cache = seedCache(current);

    if (cache.has(seedKey)) {
      return cache.get(seedKey);
    }

    const task = seed(current);

    cache.set(seedKey, task);

    try {
      return await task;
    } catch (error) {
      if (cache.get(seedKey) === task) {
        cache.delete(seedKey);
      }

      throw error;
    }
  }

  async function initialize(input = {}) {
    return protect(async () => {
      checkScope(input);

      const current = master();

      // Explicit initialization is idempotent and shares concurrent
      // in-flight work through the per-client seed cache. Failed entries
      // are evicted by ensureSeed so a later call can retry.

      const result = await ensureSeed(current);

      return success(result);
    });
  }

  async function read(input, work) {
    return protect(async () => {
      checkScope(input);

      const current = master();

      await verifyBinding(current.db);

      // Lazy seeding remains for direct database repositories. The production
      // adapter sets autoSeed=false and seeds only through explicit
      // initialize(), so ordinary permission evaluation never starts a seed
      // transaction.

      if (autoSeed) {
        await ensureSeed(current);
        await verifyBinding(current.db);
      }

      const db = current.getClient()
        .db(databaseName);

      return work(collections(db));
    });
  }

  async function write(input, work) {
    return protect(async () => {
      checkScope(input);

      const current = master();

      await verifyBinding(current.db);

      if (autoSeed) {
        await ensureSeed(current);
      }

      return runFenced(current, work);
    });
  }

  return {
    initialize,
    read,
    write,
  };
}

module.exports = {
  createRbacStorage,
  failure,
  reject,
  success,
  objectId,
  roleKey,
  expectedRevision,
  metadata,
  roleRecord,
  permissionRecord,
  mutableRole,
};
