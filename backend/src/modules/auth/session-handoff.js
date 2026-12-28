'use strict';

const { hasFields, normalizeEmail } = require('./validation');
const { failure, validId } = require('./errors');

// The HTTP owner supplies the approved cookie writer after tenant and CSRF checks.
// No raw refresh credential enters the return value.
function createSessionHandoff(authService, writeRefresh, clearRefresh) {
  if (typeof writeRefresh !== 'function' || typeof clearRefresh !== 'function') {
    throw failure('CONFIGURATION_ERROR');
  }

  async function deliver(grant, includeUser) {
    if (!hasFields(grant, ['accessToken', 'tokenType', 'expiresIn', 'refreshToken', 'refreshExpiresAt',
      ...(includeUser ? ['user'] : [])])) throw failure('SESSION_INVALID');
    const { accessToken, tokenType, expiresIn, refreshToken, refreshExpiresAt } = grant;
    if (typeof accessToken !== 'string' || !accessToken.trim() || tokenType !== 'Bearer' ||
        !Number.isSafeInteger(expiresIn) || expiresIn <= 0 || typeof refreshToken !== 'string' ||
        !refreshToken.trim() || refreshExpiresAt > 8640000000000000 || !Number.isSafeInteger(refreshExpiresAt) || refreshExpiresAt <= Date.now()) {
      throw failure('SESSION_INVALID');
    }
    const data = { accessToken, tokenType, expiresIn };
    if (includeUser) {
      if (!hasFields(grant.user, ['id', 'email', 'role']) || !validId(grant.user.id) ||
          !normalizeEmail(grant.user.email) || !validId(grant.user.role)) throw failure('SESSION_INVALID');
      const { id, email, role } = grant.user;
      data.user = { id, email, role };
    }
    try {
      await writeRefresh(refreshToken, new Date(refreshExpiresAt));
    } catch {
      // The grant is already committed. Never retry rotation or propagate writer details.
      throw failure('DELIVERY_FAILED');
    }
    return data;
  }

  async function endSession(tenantId, principal, operation) {
    if (!hasFields(principal, ['tenantId', 'userId', 'sessionId'], ['role', 'tokenId'], true) ||
        !validId(tenantId) || principal.tenantId !== tenantId) throw failure('TENANT_MISMATCH');
    const { userId, sessionId } = principal;
    if (!validId(userId) || !validId(sessionId)) throw failure('SESSION_INVALID');
    const result = await authService[operation]({ tenantId, userId, sessionId });
    const bulk = operation === 'logoutAllSessions';
    const fields = bulk ? ['loggedOut', 'revokedCount'] : ['loggedOut'];
    if (!hasFields(result, fields, ['auditRecorded'], true) || result.loggedOut !== true ||
        (bulk && (!Number.isSafeInteger(result.revokedCount) || result.revokedCount < 0)) ||
        (Object.hasOwn(result, 'auditRecorded') && typeof result.auditRecorded !== 'boolean')) {
      throw failure('REPOSITORY_FAILURE');
    }
    try {
      await clearRefresh();
    } catch {
      return { loggedOut: true, cookieCleared: false };
    }
    return { loggedOut: true };
  }

  return Object.freeze({
    async login(credentials) {
      return deliver(await authService.login(credentials), true);
    },
    async refresh(tenantId, refreshToken) {
      return deliver(await authService.refreshSession({ tenantId, refreshToken }), false);
    },
    logout: (tenantId, principal) => endSession(tenantId, principal, 'logoutSession'),
    logoutAll: (tenantId, principal) => endSession(tenantId, principal, 'logoutAllSessions'),
  });
}

module.exports = { createSessionHandoff };
