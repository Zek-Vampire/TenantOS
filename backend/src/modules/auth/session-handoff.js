'use strict';

const { failure } = require('./errors');

// The HTTP owner supplies the approved cookie writer after tenant and CSRF checks.
// No raw refresh credential enters the return value.
function createSessionHandoff(authService, writeRefresh, clearRefresh) {
  if (typeof writeRefresh !== 'function' || typeof clearRefresh !== 'function') {
    throw failure('CONFIGURATION_ERROR');
  }

  async function deliver(grant, includeUser) {
    const { accessToken, tokenType, expiresIn, refreshToken, refreshExpiresAt } = grant;
    if (!refreshToken || !Number.isSafeInteger(refreshExpiresAt) || refreshExpiresAt <= Date.now()) {
      throw failure('SESSION_INVALID');
    }
    await writeRefresh(refreshToken, new Date(refreshExpiresAt));
    const data = { accessToken, tokenType, expiresIn };
    if (includeUser) {
      const { id, email, role } = grant.user;
      data.user = { id, email, role };
    }
    return data;
  }

  return Object.freeze({
    async login(credentials) {
      return deliver(await authService.login(credentials), true);
    },
    async refresh(tenantId, refreshToken) {
      return deliver(await authService.refreshSession({ tenantId, refreshToken }), false);
    },
    async logout(tenantId, principal) {
      if (!principal || principal.tenantId !== tenantId) throw failure('TENANT_MISMATCH');
      const { userId, sessionId } = principal;
      const result = await authService.logoutSession({ tenantId, userId, sessionId });
      await clearRefresh();
      return result;
    },
  });
}

module.exports = { createSessionHandoff };
