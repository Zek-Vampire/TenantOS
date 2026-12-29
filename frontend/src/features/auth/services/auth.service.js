import { loginResponse, profileResponse, logoutResponse } from './authContract.js';
import { api, USE_MOCKS } from '../../../services/apiClient.js';
import { ApiError } from '../../../services/apiError.js';
import { endpoints, isLiveEndpoint } from '../../../services/endpoints.js';
import { resolveDemoUser } from '../../../services/mock/mockHandlers.js';

export const AUTH_UNAVAILABLE_MESSAGE = 'Authentication is not available for this environment yet.';

const AUTH_OPERATIONS = Object.freeze({
  login: { method: 'POST', path: endpoints.auth.login },
  me: { method: 'GET', path: endpoints.auth.me },
  logout: { method: 'POST', path: endpoints.auth.logout },
  refresh: { method: 'POST', path: endpoints.auth.refresh },
});

/** True only when the backend contract for this operation is confirmed live. */
export function isAuthOperationLive(operation) {
  const definition = AUTH_OPERATIONS[operation];
  if (!Object.hasOwn(AUTH_OPERATIONS, operation)) return false;
  return isLiveEndpoint(definition.method, definition.path);
}

export function authUnavailableError() {
  return new ApiError({
    status: 501,
    code: 'AUTH_UNAVAILABLE',
    message: AUTH_UNAVAILABLE_MESSAGE,
    retryable: false,
    source: 'live',
  });
}

function tenantRequiredError() {
  return new ApiError({
    status: 400,
    code: 'TENANT_NOT_RESOLVED',
    message: 'Open a workspace address to sign in.',
  });
}

/**
 * Authentication service boundary.
 *
 * Demo mode (`useMocks: true`):
 *  - Uses explicit local mock handlers only (mockOnly), never the live API.
 *  - Restores a demo session from the current tenant's synthetic mock database.
 *
 * Live mode (`useMocks: false`):
 *  - Opt-in only. Browser cookies rotate independently of access tokens.
 *
 * The service is independent of React. AuthContext owns session state and
 * in-memory token storage; the service owns networking and capability checks.
 */
export function createAuthService({
  client = api,
  useMocks = USE_MOCKS,
  resolveDemoAccount = resolveDemoUser,
} = {}) {
  function available(operation, slug) {
    return !useMocks && isAuthOperationLive(operation) && Boolean(client.canUseLiveAuth?.(slug));
  }

  function ensureLive(operation, slug) {
    if (!available(operation, slug)) throw authUnavailableError();
  }

  return {
    isOperationLive: available,
    isDemoMode: Boolean(useMocks),

    async login({ email, password, tenantSlug, signal } = {}) {
      if (!tenantSlug) throw tenantRequiredError();
      if (useMocks) {
        // Demo only. Body contains only credentials; tenant comes from Host/slug
        // context, never from form data. The synthetic demo token is discarded.
        const data = await client.post(
          endpoints.auth.login,
          { email, password },
          { tenantSlug, mockOnly: true, signal }
        );
        return { user: data?.user || null };
      }
      ensureLive('login', tenantSlug);
      return loginResponse(await client.post(endpoints.auth.login, { email, password },
        { tenantSlug, signal, raw: true }));
    },

    async me(tenantSlug, options = {}) {
      if (!tenantSlug) throw tenantRequiredError();
      if (useMocks) {
        // There is no confirmed mock GET /auth/me handler; demo uses restoreDemoSession.
        throw authUnavailableError();
      }
      ensureLive('me', tenantSlug);
      return profileResponse(await client.get(endpoints.auth.me,
        { tenantSlug, signal: options?.signal, raw: true, allowRefresh: !options.restoring }));
    },

    async refresh(tenantSlug, { restoring = false } = {}) {
      ensureLive('refresh', tenantSlug);
      return client.refreshSession(tenantSlug, restoring);
    },

    cancelRefresh(tenantSlug) {
      if (!useMocks) client.cancelRefresh?.(tenantSlug);
    },

    async logout(tenantSlug, options = {}) {
      if (!tenantSlug) throw tenantRequiredError();
      if (useMocks) {
        return client.post(
          endpoints.auth.logout,
          undefined,
          { tenantSlug, mockOnly: true, signal: options?.signal }
        );
      }
      ensureLive('logout', tenantSlug);
      return logoutResponse(await client.post(endpoints.auth.logout, undefined,
        { tenantSlug, raw: true, signal: options.signal }));
    },

    restoreDemoSession(tenantSlug, accountReference) {
      if (!useMocks) return null;
      return resolveDemoAccount({ tenantSlug, email: accountReference });
    },
  };
}

export const authService = createAuthService();
