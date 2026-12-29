'use strict';

// Production RBAC adapter for Rojin persistence and TenantOS scoped services.
//
// Connection ownership:
//   - The application owns the master connection and passes it explicitly.
//   - The application tenant provider owns all tenant connections/models.
//   - This adapter never creates or closes a database connection or model.
//   - Explicit initialize({ tenantId }) is required before repository use.
//     Successful initialization is cached by tenant; failures are evicted.

const defaultMongoose = require('mongoose');
const { isDatabaseName } = require('../../config/runtime');
const { ServiceError } = require('../../utils/service-error');
const {
  resolveTenantAssignment,
} = require('../auth/storage-adapter');

const REQUIRED_MODELS = ['Role', 'Permission', 'RolePermission', 'Membership'];
const SYSTEM_ROLE_KEYS = ['owner', 'admin', 'manager', 'viewer', 'member'];

const RBAC_STATUS_CODES = Object.freeze({
  ROLE_NOT_FOUND: 404,
  ROLE_PROTECTED: 403,
  LAST_OWNER_PROTECTED: 409,
  ROLE_IN_USE: 409,
  ROLE_REVISION_CONFLICT: 409,
  PERMISSION_NOT_FOUND: 404,
  MEMBERSHIP_NOT_FOUND: 404,
  MEMBERSHIP_ROLE_CONFLICT: 409,
  TENANT_SCOPE_VIOLATION: 403,
  DUPLICATE_RECORD: 409,
  DATABASE_OPERATION_FAILED: 503,
  TRANSACTIONS_REQUIRED: 503,
  INVALID_RBAC_INPUT: 400,
  RBAC_CONFIGURATION_ERROR: 500,
  AUTHORIZATION_SERVICE_ERROR: 500,
});

const ERROR_CODE_ALIASES = Object.freeze({
  AUTH_TENANT_MISMATCH: 'TENANT_SCOPE_VIOLATION',
  TENANT_MISMATCH: 'TENANT_SCOPE_VIOLATION',
  CONFIGURATION_ERROR: 'RBAC_CONFIGURATION_ERROR',
  REPOSITORY_FAILURE: 'DATABASE_OPERATION_FAILED',
  TENANT_DATABASE_UNAVAILABLE: 'DATABASE_OPERATION_FAILED',
});

function validUserId(value) {
  return typeof value === 'string' && /^[^\s\x00-\x1f\x7f]{1,256}$/u.test(value);
}

function requireSessionModel(models) {
  const Session = models?.Session;
  // Session is a tenant model only for validation. Revocation itself uses the
  // raw `sessions` collection from the master-client transaction storage.
  if (!Session ||
      (Session.collection && Session.collection.name !== 'sessions') ||
      (Session.modelName && Session.modelName !== 'Session') ||
      (Session.schema && (
        !Session.schema.path?.('userId') ||
        !Session.schema.path?.('revokedAt')
      ))) {
    throw configurationError('Session model required for membership revocation');
  }
  return Session;
}

async function revokeMembershipSessions(sessions, session, userId, revokedAt) {
  if (!sessions || typeof sessions.updateMany !== 'function') {
    throw serviceError('DATABASE_OPERATION_FAILED', 'Session collection unavailable');
  }
  if (!session) {
    throw serviceError('DATABASE_OPERATION_FAILED', 'Transaction session required');
  }
  const result = await sessions.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt } },
    { session }
  );
  if (result?.acknowledged !== true ||
      !Number.isSafeInteger(result.modifiedCount) || result.modifiedCount < 0) {
    throw serviceError('DATABASE_OPERATION_FAILED', 'Session revocation failed');
  }
}

function serviceError(code, message = code) {
  const statusCode = RBAC_STATUS_CODES[code] ?? 500;
  return new ServiceError({
    code,
    statusCode,
    message,
    publicMessage: statusCode >= 500 ? 'Authorization unavailable' : 'Request failed',
  });
}

function configurationError(message) {
  return serviceError('RBAC_CONFIGURATION_ERROR', message);
}

/**
 * Map storage, registry, and tenant-resolution failures to safe ServiceError
 * instances. Internal driver messages are never copied into publicMessage;
 * unknown codes become AUTHORIZATION_SERVICE_ERROR without the raw message.
 */
function mapError(error) {
  const rawCode = error?.code;
  const code = typeof rawCode === 'string' && Object.hasOwn(ERROR_CODE_ALIASES, rawCode)
    ? ERROR_CODE_ALIASES[rawCode]
    : rawCode;
  if (code && Object.hasOwn(RBAC_STATUS_CODES, code)) {
    return serviceError(code);
  }
  return serviceError('AUTHORIZATION_SERVICE_ERROR', 'Authorization service error');
}

function isObjectIdLike(value) {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return value._bsontype === 'ObjectId' ||
    value._bsontype === 'ObjectID' ||
    value.constructor?.name === 'ObjectId' ||
    (typeof value.toHexString === 'function' && typeof value.equals === 'function');
}

function isValidObjectId(value) {
  return isObjectIdLike(value) ||
    (typeof value === 'string' && /^[a-f0-9]{24}$/u.test(value));
}

function toObjectId(value, mongoose) {
  if (!isValidObjectId(value)) {
    throw serviceError('INVALID_RBAC_INPUT', 'Invalid identifier');
  }
  const normalized = typeof value === 'string' ? value : value.toHexString();
  return new mongoose.Types.ObjectId(normalized);
}

function isPlainObject(value) {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Convert identifiers for the service layer while preserving non-identifier
 * values. ObjectIds become lowercase hex strings. Dates, Buffers, RegExp,
 * Maps/Sets, and other BSON scalar/container values are returned unchanged.
 * Plain objects and arrays are traversed recursively; null/undefined stay
 * unchanged.
 */
function toStringId(value) {
  if (value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(toStringId);
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (isObjectIdLike(value)) {
    return typeof value.toHexString === 'function'
      ? value.toHexString()
      : String(value);
  }
  // Preserve Date instances and BSON/native values such as Binary, Decimal128,
  // Long, Timestamp, UUID, Buffer, RegExp, Map, and Set.
  if (value instanceof Date || typeof value._bsontype === 'string' ||
      !isPlainObject(value)) {
    return value;
  }
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    result[key] = toStringId(entry);
  }
  return result;
}

function ensureTenantId(data, tenantId) {
  if (Array.isArray(data)) {
    return data.map(item => ({
      ...item,
      tenantId,
    }));
  }
  if (data && typeof data === 'object' && data !== null) {
    return { ...data, tenantId };
  }
  return data;
}

function validateAndSanitizeInput(input, tenantId) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw serviceError('INVALID_RBAC_INPUT', 'Invalid input');
  }
  if (Object.hasOwn(input, 'tenantId') && input.tenantId !== tenantId) {
    throw serviceError('TENANT_SCOPE_VIOLATION', 'Tenant scope violation');
  }
  const { tenantId: _, ...cleanInput } = input;
  return cleanInput;
}

function validateRevision(revision) {
  if (!Number.isSafeInteger(revision) || revision < 0 ||
      revision === Number.MAX_SAFE_INTEGER) {
    throw serviceError('INVALID_RBAC_INPUT', 'Invalid revision');
  }
}

function validatePermissionIds(permissionIds) {
  if (!Array.isArray(permissionIds) || permissionIds.length === 0 ||
      new Set(permissionIds).size !== permissionIds.length) {
    throw serviceError('INVALID_RBAC_INPUT', 'Invalid permission IDs');
  }
}

function assertInitializationResult(result) {
  const data = result?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      !Number.isSafeInteger(data.roles) || data.roles < 1 ||
      !Number.isSafeInteger(data.permissions) || data.permissions < 1 ||
      !Number.isSafeInteger(data.associations) || data.associations < 0) {
    throw serviceError('DATABASE_OPERATION_FAILED', 'RBAC initialization verification failed');
  }
}

function mappedStorage(rawStorage) {
  async function call(operation) {
    try {
      const result = await operation();
      if (!result || result.ok !== true || result.data === undefined) {
        throw serviceError('DATABASE_OPERATION_FAILED', 'Invalid storage result');
      }
      return result;
    } catch (error) {
      throw mapError(error);
    }
  }
  return {
    initialize: input => call(() => rawStorage.initialize(input)),
    read: (input, work) => call(() => rawStorage.read(input, work)),
    write: (input, work) => call(() => rawStorage.write(input, work)),
  };
}

function validateDependencies(deps) {
  const {
    master,
    masterName,
    masterConnection,
    provider,
    createRbacStorage,
  } = deps;
  if (!master || typeof master.tenantRepository?.findById !== 'function') {
    throw configurationError('Master tenant repository missing');
  }
  if (!isDatabaseName(masterName)) {
    throw configurationError('Invalid master database name');
  }
  if (!masterConnection ||
      masterConnection.readyState !== 1 ||
      !masterConnection.db ||
      typeof masterConnection.getClient !== 'function') {
    throw configurationError('Active explicit master connection required');
  }
  if (!provider || typeof provider.getTenantModels !== 'function') {
    throw configurationError('Application tenant model provider required');
  }
  if (typeof createRbacStorage !== 'function') {
    throw configurationError('createRbacStorage factory required');
  }
  const mongoose = deps.mongoose ?? defaultMongoose;
  if (!mongoose?.Types?.ObjectId) {
    throw configurationError('Mongoose ObjectId support required');
  }
  return mongoose;
}

async function resolveProvisioningTenant({ master, masterName }, tenantId) {
  if (!isDatabaseName(masterName)) {
    throw configurationError('Invalid master database name');
  }
  if (!isValidObjectId(tenantId)) {
    throw serviceError('INVALID_RBAC_INPUT', 'Invalid tenant ID');
  }
  const tenant = await master.tenantRepository.findById({ tenantId });
  if (!tenant || tenant.id !== tenantId || tenant.status !== 'provisioning' ||
      typeof tenant._internal?.database !== 'string') {
    throw serviceError('TENANT_SCOPE_VIOLATION', 'Provisioning tenant unavailable');
  }
  const dbName = tenant._internal.database;
  if (!isDatabaseName(dbName) ||
      ['admin', 'config', 'local', masterName.toLowerCase()].includes(dbName.toLowerCase())) {
    throw serviceError('DATABASE_OPERATION_FAILED', 'Invalid tenant database');
  }
  return tenant;
}

function validateModels(models) {
  if (!models || typeof models !== 'object' || Array.isArray(models)) {
    throw serviceError('DATABASE_OPERATION_FAILED', 'Tenant models unavailable');
  }
  const selected = {};
  for (const name of REQUIRED_MODELS) {
    if (!models[name]) {
      throw serviceError('DATABASE_OPERATION_FAILED', `Missing model: ${name}`);
    }
    selected[name] = models[name];
  }
  // Session is required only for membership revocation, so read-only RBAC
  // evaluation remains available when no Session model is supplied.
  return { ...selected, Session: models.Session };
}

// Session is included when present so storage validates its tenant collection
// name; the transaction uses the raw `sessions` collection from the same
// master-client database handle.
function selectStorageModels(models) {
  const selected = {};
  for (const name of REQUIRED_MODELS) {
    selected[name] = models[name];
  }
  if (models.Session) {
    selected.Session = models.Session;
  }
  return selected;
}

/**
 * Create an RBAC provider compatible with runtimeRbacProvider's injected
 * contract: async ({ tenantId }) => repositories. The returned function also
 * exposes explicit lifecycle methods:
 *   - initialize({ tenantId })              active tenant initialization
 *   - initializeForProvisioning({ tenantId }) provisioning initialization
 *
 * Both initialization methods are idempotent, share concurrent in-flight work,
 * and remove failed entries so a later retry can succeed.
 */
function createRojinRbacProvider(deps = {}) {
  const mongoose = validateDependencies(deps);
  const {
    master,
    masterName,
    masterConnection,
    provider: tenantProvider,
    createRbacStorage,
    resolveAssignment = resolveTenantAssignment,
    isDraining,
  } = deps;

  const initializations = new Map();
  const resolutions = new Map();

  function assertTenantId(tenantId) {
    if (!isValidObjectId(tenantId)) {
      throw serviceError('INVALID_RBAC_INPUT', 'Invalid tenant ID');
    }
  }

  function assertNotDraining() {
    if (typeof isDraining === 'function' && isDraining()) {
      throw serviceError('DATABASE_OPERATION_FAILED', 'RBAC is shutting down');
    }
  }

  function resolveBinding(provisioning, tenantId) {
    const mode = provisioning ? 'provisioning' : 'active';
    const key = mode + ':' + tenantId;
    const existing = resolutions.get(key);
    if (existing) {
      return existing;
    }
    const task = (provisioning
      ? loadProvisioningTenant(tenantId)
      : loadActiveTenant(tenantId))
      .finally(() => {
        if (resolutions.get(key) === task) {
          resolutions.delete(key);
        }
      });
    resolutions.set(key, task);
    return task;
  }

  async function loadActiveTenant(tenantId) {
    try {
      const tenant = await resolveAssignment({ master, masterName }, tenantId);
      if (!isDatabaseName(tenant._internal?.database) ||
          ['admin', 'config', 'local', masterName.toLowerCase()].includes(
            tenant._internal.database.toLowerCase()
          )) {
        throw serviceError('DATABASE_OPERATION_FAILED', 'Invalid tenant database');
      }
      const models = validateModels(
        await tenantProvider.getTenantModels(tenant)
      );
      return { tenant, models };
    } catch (error) {
      throw mapError(error);
    }
  }

  async function loadProvisioningTenant(tenantId) {
    try {
      if (typeof tenantProvider.getProvisioningTenantModels !== 'function') {
        throw configurationError('Provisioning tenant model provider required');
      }
      const tenant = await resolveProvisioningTenant(
        { master, masterName },
        tenantId
      );
      const models = validateModels(
        await tenantProvider.getProvisioningTenantModels(tenant)
      );
      return { tenant, models };
    } catch (error) {
      throw mapError(error);
    }
  }

  async function initializeInternal({ tenantId, provisioning = false } = {}) {
    assertTenantId(tenantId);
    assertNotDraining();

    // Resolve the current tenant state before consulting the cache. A cached
    // success is never returned for a suspended, provisioning, or reassigned
    // tenant without validating the current mode and database binding.
    const { tenant, models } = await resolveBinding(provisioning, tenantId);
    assertNotDraining();
    const dbName = tenant._internal.database;
    const cacheKey = tenantId + ':' + dbName;
    const existing = initializations.get(cacheKey);
    if (existing) {
      return existing.promise;
    }

    for (const [key, entry] of initializations) {
      if (entry.tenantId === tenantId && key !== cacheKey) {
        initializations.delete(key);
      }
    }

    const entry = {
      tenantId,
      dbName,
      provisioning,
      promise: null,
    };

    entry.promise = (async () => {
      try {
        assertNotDraining();
        const storage = mappedStorage(createRbacStorage({
          tenantId,
          models: selectStorageModels(models),
          masterConnection,
          allowProvisioning: provisioning,
          autoSeed: false,
        }));
        const result = await storage.initialize({ tenantId });
        assertInitializationResult(result);
        assertNotDraining();
        return result;
      } catch (error) {
        throw mapError(error);
      }
    })();

    initializations.set(cacheKey, entry);
    // Evict failures automatically and keep the shared promise observed.
    entry.promise.catch(() => {
      if (initializations.get(cacheKey) === entry) {
        initializations.delete(cacheKey);
      }
    });
    return entry.promise;
  }

  async function initialize(scope = {}) {
    if (!scope || typeof scope !== 'object' || Array.isArray(scope) ||
        !Object.hasOwn(scope, 'tenantId')) {
      throw serviceError('INVALID_RBAC_INPUT', 'Invalid tenant scope');
    }
    return initializeInternal({ tenantId: scope.tenantId, provisioning: false });
  }

  async function initializeForProvisioning(scope = {}) {
    if (!scope || typeof scope !== 'object' || Array.isArray(scope) ||
        !Object.hasOwn(scope, 'tenantId')) {
      throw serviceError('INVALID_RBAC_INPUT', 'Invalid tenant scope');
    }
    return initializeInternal({ tenantId: scope.tenantId, provisioning: true });
  }

  async function provider(scope = {}) {
    if (!scope || typeof scope !== 'object' || Array.isArray(scope) ||
        !Object.hasOwn(scope, 'tenantId')) {
      throw serviceError('TENANT_SCOPE_VIOLATION', 'Invalid tenant scope');
    }
    const { tenantId } = scope;
    assertTenantId(tenantId);
    assertNotDraining();

    const { models } = await loadActiveTenant(tenantId);
    assertNotDraining();
    let storage;
    try {
      // autoSeed=false: ordinary resolution and evaluation never perform
      // seeding transactions. Seeding is explicit through initialize().
      storage = mappedStorage(createRbacStorage({
        tenantId,
        models: selectStorageModels(models),
        masterConnection,
        autoSeed: false,
      }));
    } catch (error) {
      throw mapError(error);
    }

    // ---- Role repository ----

    const roleRepo = {
      async findById(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        const roleId = toObjectId(cleanArgs.roleId, mongoose);
        return storage.read({ tenantId }, async ({ roles }) => {
          const row = await roles.findOne({ _id: roleId });
          return { ok: true, data: row ? ensureTenantId(toStringId(row), tenantId) : null };
        });
      },
      async findByKey(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        return storage.read({ tenantId }, async ({ roles }) => {
          const row = await roles.findOne({ key: cleanArgs.key });
          return { ok: true, data: row ? ensureTenantId(toStringId(row), tenantId) : null };
        });
      },
      async findAll(args) {
        validateAndSanitizeInput(args, tenantId);
        return storage.read({ tenantId }, async ({ roles }) => {
          const rows = await roles.find({ deletedAt: null }).sort({ key: 1 }).toArray();
          return { ok: true, data: ensureTenantId(rows.map(toStringId), tenantId) };
        });
      },
      async create(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        if (SYSTEM_ROLE_KEYS.includes(cleanArgs.key)) {
          throw serviceError('ROLE_PROTECTED', 'Role protected');
        }
        return storage.write({ tenantId }, async ({ roles, session }) => {
          const now = new Date();
          const _id = new mongoose.Types.ObjectId();
          const document = {
            _id,
            key: cleanArgs.key,
            name: cleanArgs.name,
            description: cleanArgs.description ?? '',
            isSystem: false,
            isActive: true,
            revision: 0,
            deletedAt: null,
            createdAt: now,
            updatedAt: now,
          };
          await roles.insertOne(document, { session });
          return { ok: true, data: ensureTenantId(toStringId(document), tenantId) };
        });
      },
      async update(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        const revision = cleanArgs.expectedRevision;
        validateRevision(revision);
        return storage.write({ tenantId }, async ({ roles, session }) => {
          const id = toObjectId(cleanArgs.roleId, mongoose);
          const current = await roles.findOne({ _id: id });
          if (!current || !current.isActive || current.deletedAt != null || current.isSystem) {
            const code = current && current.isSystem ? 'ROLE_PROTECTED' : 'ROLE_NOT_FOUND';
            throw serviceError(code);
          }
          if (current.revision !== revision) {
            throw serviceError('ROLE_REVISION_CONFLICT', 'Revision conflict');
          }
          const values = {
            name: cleanArgs.name,
            description: cleanArgs.description === undefined
              ? current.description : cleanArgs.description,
          };
          const row = await roles.findOneAndUpdate(
            { _id: id, isSystem: false, isActive: true, deletedAt: null, revision },
            { $set: { ...values, updatedAt: new Date() }, $inc: { revision: 1 } },
            { session, returnDocument: 'after' }
          );
          if (!row) {
            throw serviceError('ROLE_REVISION_CONFLICT', 'Revision conflict');
          }
          return { ok: true, data: ensureTenantId(toStringId(row), tenantId) };
        });
      },
      async delete(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        const revision = cleanArgs.expectedRevision;
        validateRevision(revision);
        return storage.write({ tenantId }, async ({ roles, memberships, session }) => {
          const id = toObjectId(cleanArgs.roleId, mongoose);
          const current = await roles.findOne({ _id: id });
          if (!current || !current.isActive || current.deletedAt != null || current.isSystem) {
            const code = current && current.isSystem ? 'ROLE_PROTECTED' : 'ROLE_NOT_FOUND';
            throw serviceError(code);
          }
          if (current.revision !== revision) {
            throw serviceError('ROLE_REVISION_CONFLICT', 'Revision conflict');
          }
          const assigned = await memberships.findOne({ role: current.key }, { session });
          if (assigned) {
            throw serviceError('ROLE_IN_USE', 'Role in use');
          }
          const now = new Date();
          const row = await roles.findOneAndUpdate(
            { _id: id, isSystem: false, isActive: true, deletedAt: null, revision },
            { $set: { isActive: false, deletedAt: now, updatedAt: now }, $inc: { revision: 1 } },
            { session, returnDocument: 'after' }
          );
          if (!row) {
            throw serviceError('ROLE_REVISION_CONFLICT', 'Revision conflict');
          }
          return { ok: true, data: ensureTenantId(toStringId(row), tenantId) };
        });
      },
    };

    // ---- Permission repository ----

    const permissionRepo = {
      async findByKey(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        return storage.read({ tenantId }, async ({ permissions }) => {
          const row = await permissions.findOne({ key: cleanArgs.key });
          return { ok: true, data: row ? ensureTenantId(toStringId(row), tenantId) : null };
        });
      },
      async findByResourceAndAction(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        return storage.read({ tenantId }, async ({ permissions }) => {
          const row = await permissions.findOne({
            resource: cleanArgs.resource,
            action: cleanArgs.action,
          });
          return { ok: true, data: row ? ensureTenantId(toStringId(row), tenantId) : null };
        });
      },
      async findAll(args) {
        validateAndSanitizeInput(args, tenantId);
        return storage.read({ tenantId }, async ({ permissions }) => {
          const records = await permissions.find({}).sort({ key: 1 }).toArray();
          return { ok: true, data: ensureTenantId(records.map(toStringId), tenantId) };
        });
      },
      async findByIds(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        validatePermissionIds(cleanArgs.permissionIds);
        return storage.read({ tenantId }, async ({ permissions }) => {
          const ids = cleanArgs.permissionIds.map(id => toObjectId(id, mongoose));
          const records = await permissions.find({ _id: { $in: ids } }).toArray();
          return { ok: true, data: ensureTenantId(records.map(toStringId), tenantId) };
        });
      },
    };

    // ---- Role-Permission repository ----

    const rolePermissionRepo = {
      async findPermissionsByRoleId(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        return storage.read({ tenantId }, async ({ roles, grants }) => {
          const id = toObjectId(cleanArgs.roleId, mongoose);
          const row = await roles.findOne({ _id: id });
          if (!row || !row.isActive) {
            throw serviceError('ROLE_NOT_FOUND', 'Role not found');
          }
          const records = await grants.find({ roleId: id }).sort({ permissionId: 1 }).toArray();
          return { ok: true, data: ensureTenantId(records.map(toStringId), tenantId) };
        });
      },
      async assignPermissions(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        const revision = cleanArgs.expectedRevision;
        validateRevision(revision);
        validatePermissionIds(cleanArgs.permissionIds);
        return storage.write({ tenantId }, async ({ roles, permissions, grants, session }) => {
          const id = toObjectId(cleanArgs.roleId, mongoose);
          const current = await roles.findOne({ _id: id });
          if (!current || !current.isActive || current.deletedAt != null || current.isSystem) {
            const code = current && current.isSystem ? 'ROLE_PROTECTED' : 'ROLE_NOT_FOUND';
            throw serviceError(code);
          }
          if (current.revision !== revision) {
            throw serviceError('ROLE_REVISION_CONFLICT', 'Revision conflict');
          }
          const ids = cleanArgs.permissionIds.map(pid => toObjectId(pid, mongoose));
          const records = await permissions.find({ _id: { $in: ids } }, { session }).toArray();
          if (records.length !== ids.length) {
            throw serviceError('PERMISSION_NOT_FOUND', 'Permission not found');
          }
          const existing = await grants.find({
            roleId: id,
            permissionId: { $in: ids },
          }, { session }).toArray();
          const existingIds = new Set(existing.map(r => String(r.permissionId)));
          const missing = ids.filter(pid => !existingIds.has(String(pid)));
          if (missing.length === 0) {
            return { ok: true, data: ensureTenantId(toStringId(current), tenantId) };
          }
          const now = new Date();
          await grants.insertMany(
            missing.map(pid => ({ roleId: id, permissionId: pid, createdAt: now, updatedAt: now })),
            { session }
          );
          const updated = await roles.findOneAndUpdate(
            { _id: id, isSystem: false, isActive: true, deletedAt: null, revision },
            { $inc: { revision: 1 }, $set: { updatedAt: new Date() } },
            { session, returnDocument: 'after' }
          );
          if (!updated) {
            throw serviceError('ROLE_REVISION_CONFLICT', 'Revision conflict');
          }
          return { ok: true, data: ensureTenantId(toStringId(updated), tenantId) };
        });
      },
      async removePermission(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        const revision = cleanArgs.expectedRevision;
        validateRevision(revision);
        return storage.write({ tenantId }, async ({ roles, permissions, grants, session }) => {
          const id = toObjectId(cleanArgs.roleId, mongoose);
          const permissionId = toObjectId(cleanArgs.permissionId, mongoose);
          const current = await roles.findOne({ _id: id });
          if (!current || !current.isActive || current.deletedAt != null || current.isSystem) {
            const code = current && current.isSystem ? 'ROLE_PROTECTED' : 'ROLE_NOT_FOUND';
            throw serviceError(code);
          }
          if (current.revision !== revision) {
            throw serviceError('ROLE_REVISION_CONFLICT', 'Revision conflict');
          }
          const permission = await permissions.findOne({ _id: permissionId }, { session });
          if (!permission) {
            throw serviceError('PERMISSION_NOT_FOUND', 'Permission not found');
          }
          const result = await grants.deleteOne({ roleId: id, permissionId }, { session });
          if (result.deletedCount === 0) {
            return { ok: true, data: ensureTenantId(toStringId(current), tenantId) };
          }
          const updated = await roles.findOneAndUpdate(
            { _id: id, isSystem: false, isActive: true, deletedAt: null, revision },
            { $inc: { revision: 1 }, $set: { updatedAt: new Date() } },
            { session, returnDocument: 'after' }
          );
          if (!updated) {
            throw serviceError('ROLE_REVISION_CONFLICT', 'Revision conflict');
          }
          return { ok: true, data: ensureTenantId(toStringId(updated), tenantId) };
        });
      },
    };

    // ---- Membership repository ----

    const membershipRepo = {
      async findByUserAndTenant(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        return storage.read({ tenantId }, async ({ memberships }) => {
          const row = await memberships.findOne({ userId: cleanArgs.userId });
          return { ok: true, data: row ? ensureTenantId(toStringId(row), tenantId) : null };
        });
      },
      async findMembersByTenant(args) {
        validateAndSanitizeInput(args, tenantId);
        return storage.read({ tenantId }, async ({ memberships }) => {
          const rows = await memberships.find({}).sort({ userId: 1 }).toArray();
          return { ok: true, data: ensureTenantId(rows.map(toStringId), tenantId) };
        });
      },
      async findActiveMembersByTenant(args) {
        validateAndSanitizeInput(args, tenantId);
        return storage.read({ tenantId }, async ({ memberships }) => {
          const rows = await memberships.find({ status: 'active' }).sort({ userId: 1 }).toArray();
          return { ok: true, data: ensureTenantId(rows.map(toStringId), tenantId) };
        });
      },
      async updateRole(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        const targetKey = cleanArgs.roleKey;
        if (typeof targetKey !== 'string' || !targetKey.trim() || targetKey.trim().length > 64) {
          throw serviceError('INVALID_RBAC_INPUT', 'Invalid role key');
        }
        const expected = cleanArgs.expectedRole;
        if (typeof expected !== 'string' || expected.length < 1 || expected.length > 64 ||
            expected.trim() !== expected) {
          throw serviceError('INVALID_RBAC_INPUT', 'Invalid expected role');
        }
        if (targetKey === 'owner') {
          throw serviceError('ROLE_PROTECTED', 'Owner role protected');
        }
        requireSessionModel(models);
        return storage.write({ tenantId }, async ({ memberships, roles, sessions, session }) => {
          const userId = cleanArgs.userId;
          const row = await memberships.findOne({ userId }, { session });
          if (!row) {
            throw serviceError('MEMBERSHIP_NOT_FOUND', 'Membership not found');
          }
          if (row.role === 'owner') {
            throw serviceError('ROLE_PROTECTED', 'Owner role protected');
          }
          if (row.status !== 'active' || row.role !== expected) {
            throw serviceError('MEMBERSHIP_ROLE_CONFLICT', 'Membership role conflict');
          }
          const target = await roles.findOne({ key: targetKey }, { session });
          if (!target || !target.isActive) {
            throw serviceError('ROLE_NOT_FOUND', 'Role not found');
          }
          const now = new Date();
          await revokeMembershipSessions(sessions, session, userId, now);
          const updated = await memberships.findOneAndUpdate(
            { userId, role: expected, status: 'active' },
            { $set: { role: targetKey, updatedAt: now } },
            { session, returnDocument: 'after' }
          );
          if (!updated) {
            throw serviceError('MEMBERSHIP_ROLE_CONFLICT', 'Membership role conflict');
          }
          return { ok: true, data: ensureTenantId(toStringId(updated), tenantId) };
        });
      },
      async updateStatus(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        if (!validUserId(cleanArgs.userId)) {
          throw serviceError('INVALID_RBAC_INPUT', 'Invalid user ID');
        }
        const status = cleanArgs.status;
        if (!['active', 'suspended'].includes(status)) {
          throw serviceError('INVALID_RBAC_INPUT', 'Invalid membership status');
        }
        if (status === 'suspended') {
          requireSessionModel(models);
        }
        return storage.write({ tenantId }, async ({ memberships, sessions, session }) => {
          const userId = cleanArgs.userId;
          const row = await memberships.findOne({ userId }, { session });
          if (!row) {
            throw serviceError('MEMBERSHIP_NOT_FOUND', 'Membership not found');
          }
          const now = new Date();
          if (status === 'suspended') {
            if (row.role === 'owner' && row.status === 'active') {
              const activeOwners = await memberships.countDocuments(
                { role: 'owner', status: 'active' },
                { session }
              );
              if (activeOwners <= 1) {
                throw serviceError('LAST_OWNER_PROTECTED', 'Last active owner is protected');
              }
            }
            await revokeMembershipSessions(sessions, session, userId, now);
            if (row.status === status) {
              return { ok: true, data: ensureTenantId(toStringId(row), tenantId) };
            }
          }
          if (row.status === status) {
            return { ok: true, data: ensureTenantId(toStringId(row), tenantId) };
          }
          const updated = await memberships.findOneAndUpdate(
            { userId },
            { $set: { status, updatedAt: now } },
            { session, returnDocument: 'after' }
          );
          if (!updated) {
            throw serviceError('MEMBERSHIP_NOT_FOUND', 'Membership not found');
          }
          return { ok: true, data: ensureTenantId(toStringId(updated), tenantId) };
        });
      },
      async remove(args) {
        const cleanArgs = validateAndSanitizeInput(args, tenantId);
        if (!validUserId(cleanArgs.userId)) {
          throw serviceError('INVALID_RBAC_INPUT', 'Invalid user ID');
        }
        requireSessionModel(models);
        return storage.write({ tenantId }, async ({ memberships, sessions, session }) => {
          const userId = cleanArgs.userId;
          const row = await memberships.findOne({ userId }, { session });
          if (!row) {
            throw serviceError('MEMBERSHIP_NOT_FOUND', 'Membership not found');
          }
          if (row.role === 'owner' && row.status === 'active') {
            const activeOwners = await memberships.countDocuments(
              { role: 'owner', status: 'active' },
              { session }
            );
            if (activeOwners <= 1) {
              throw serviceError('LAST_OWNER_PROTECTED', 'Last active owner is protected');
            }
          }
          const now = new Date();
          await revokeMembershipSessions(sessions, session, userId, now);
          const deleted = await memberships.deleteOne({ userId }, { session });
          if (!deleted || deleted.deletedCount !== 1) {
            throw serviceError('MEMBERSHIP_NOT_FOUND', 'Membership not found');
          }
          return { ok: true, data: { ok: true } };
        });
      },
    };

    return Object.freeze({
      tenantId,
      roleRepository: Object.freeze(roleRepo),
      permissionRepository: Object.freeze(permissionRepo),
      rolePermissionRepository: Object.freeze(rolePermissionRepo),
      membershipRepository: Object.freeze(membershipRepo),
    });
  }

  provider.initialize = initialize;
  provider.initializeForProvisioning = initializeForProvisioning;
  return provider;
}

module.exports = {
  createRojinRbacProvider,
  mapError,
  toStringId,
  toObjectId,
};
