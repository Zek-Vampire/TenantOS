'use strict';

const { ServiceError } = require('../../utils/service-error');
const { failure, requireMethods, validId } = require('./errors');
const { hasFields, normalizeEmail } = require('./validation');

const sessionMethods = ['create', 'findById', 'findByRefreshTokenHash', 'rotate', 'revoke'];
// Bulk support is optional so existing session operations remain available.
function supportedMethods(repository, methods) {
  requireMethods(repository, methods);
  return methods === sessionMethods && typeof repository.revokeAllForUser === 'function'
    ? [...methods, 'revokeAllForUser'] : methods;
}

const membershipMethods = ['findByUserId', 'create'];
const identityMethods = ['findById', 'findByEmail', 'create'];

async function readStorage(operation) {
  try {
    return await operation();
  } catch (cause) {
    if (cause instanceof ServiceError && cause.code.startsWith('AUTH_')) throw cause;
    throw failure('REPOSITORY_FAILURE', cause, 'Storage operation failed');
  }
}

function invalid(kind) {
  throw failure('REPOSITORY_FAILURE', undefined, 'Invalid ' + kind + ' projection');
}

// Repository projections stringify Mongo IDs. Never accept a missing owner as a literal ID.
const validOwner = id => validId(id) && id !== 'undefined' && id !== 'null';

function identity(row, query) {
  if (row === null) return null;
  const login = Object.hasOwn(query, 'email');
  if (!hasFields(row, ['id', 'email', 'status'], ['passwordHash']) || !validOwner(row.id) ||
      !row.email || normalizeEmail(row.email) !== row.email || !validId(row.status) ||
      (login ? row.email !== query.email || !Object.hasOwn(row, 'passwordHash') ||
        typeof row.passwordHash !== 'string' : row.id !== query.userId)) invalid('identity');
  return { id: row.id, email: row.email, status: row.status, ...(login && { passwordHash: row.passwordHash }) };
}

function scopedRecord(row, tenantId, membership) {
  if (row === null) return null;
  if (!hasFields(row, ['tenantId', 'userId']) || !validId(row.tenantId) || !validOwner(row.userId)) invalid('tenant');
  if (row.tenantId !== tenantId) throw failure('TENANT_MISMATCH');
  const { userId } = row;
  if (membership) {
    if (!hasFields(row, ['role', 'status']) || !validId(row.status) || !validId(row.role) ||
        row.role.length > 64 || /[\x00-\x1f\x7f]/u.test(row.role)) invalid('membership');
    return { tenantId, userId, role: row.role, status: row.status };
  }
  if (!hasFields(row, ['sessionId', 'expiresAt', 'revokedAt']) || !validId(row.sessionId)) invalid('session');
  const date = value => value instanceof Date && Number.isFinite(Date.prototype.getTime.call(value));
  if (!date(row.expiresAt) || (row.revokedAt !== null && !date(row.revokedAt))) invalid('session');
  return { tenantId, userId, sessionId: row.sessionId, expiresAt: new Date(row.expiresAt),
    revokedAt: row.revokedAt === null ? null : new Date(row.revokedAt) };
}

function createRepositories(deps) {
  requireMethods(deps, ['membershipRepositoryProvider', 'sessionRepositoryProvider']);
  const { identityRepository } = deps;
  requireMethods(identityRepository, identityMethods);

  async function scoped(tenantId, provider, methods) {
    if (!validId(tenantId)) throw failure('TENANT_MISMATCH');
    const repository = await readStorage(() => provider({ tenantId }));
    return Object.fromEntries(supportedMethods(repository, methods).map(method => [method, async args => {
      if (Object.hasOwn(args, 'tenantId') && args.tenantId !== tenantId) throw failure('TENANT_MISMATCH');
      if (method === 'revokeAllForUser') {
        if (!hasFields(args, ['userId'], ['tenantId'], true) || !validOwner(args.userId)) invalid('scope');
        const { userId } = args;
        const result = await readStorage(() => repository.revokeAllForUser({ tenantId, userId }));
        if (!hasFields(result, ['tenantId', 'userId', 'revokedCount'], [], true) ||
            result.tenantId !== tenantId || result.userId !== userId ||
            !Number.isSafeInteger(result.revokedCount) || result.revokedCount < 0) invalid('bulk revocation');
        return result.revokedCount;
      }
      const record = await readStorage(() => repository[method]({ ...args, tenantId }));
      return scopedRecord(record, tenantId, methods === membershipMethods);
    }]));
  }

  return {
    identity: async query => identity(await readStorage(() => Object.hasOwn(query, 'email')
      ? identityRepository.findByEmail(query) : identityRepository.findById(query)), query),
    memberships: tenantId => scoped(tenantId, deps.membershipRepositoryProvider, membershipMethods),
    sessions: tenantId => scoped(tenantId, deps.sessionRepositoryProvider, sessionMethods),
  };
}

module.exports = { createRepositories, supportedMethods, identityMethods, membershipMethods, sessionMethods };
