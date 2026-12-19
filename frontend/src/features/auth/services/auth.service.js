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
  if (!definition) return false;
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
 *  - Login, me and logout require a confirmed live route. Until then they throw
 *    a safe AUTH_UNAVAILABLE state before any network request.
 *  - Refresh is not implemented. Token transport, cookie and CSRF details stay
 *    pending backend agreement.
 *
 * The service is independent of React. AuthContext owns session state and
 * in-memory token storage; the service owns networking and capability checks.
 */
export function createAuthService({
  client = api,
  useMocks = USE_MOCKS,
  resolveDemoAccount = resolveDemoUser,
} = {}) {
  function ensureLive(operation) {
    if (!isAuthOperationLive(operation)) throw authUnavailableError();
  }

  return {
    isOperationLive: isAuthOperationLive,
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
      ensureLive('login');
      // Live adapter returns the approved contract once routes are confirmed.
      return client.post(endpoints.auth.login, { email, password }, { tenantSlug, signal });
    },

    async me(tenantSlug, options = {}) {
      if (!tenantSlug) throw tenantRequiredError();
      if (useMocks) {
        // There is no confirmed mock GET /auth/me handler; demo uses restoreDemoSession.
        throw authUnavailableError();
      }
      ensureLive('me');
      return client.get(endpoints.auth.me, { tenantSlug, signal: options?.signal });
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
      ensureLive('logout');
      return client.post(endpoints.auth.logout, undefined, {
        tenantSlug,
        signal: options?.signal,
      });
    },

    restoreDemoSession(tenantSlug, accountReference) {
      if (!useMocks) return null;
      return resolveDemoAccount({ tenantSlug, email: accountReference });
    },
  };
}

export const authService = createAuthService();
