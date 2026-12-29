/**
 * Every backend operation in one place. Paths are relative to VITE_API_BASE_URL.
 *
 * - Confirmed live routes in the backend snapshot (origin/Godson):
 *     GET /health            - liveness, no tenant needed
 *     GET /tenant            - verified tenant identity for the Host header
 *     GET /health/ready      - readiness (defined, no UI caller yet)
 * - GET /tenant/context is a legacy hostname echo route. The frontend never
 *   calls it and it is not proof that a tenant exists.
 * - Login, me, refresh and logout use opt-in transport. Registration stays disabled.
 * - All other routes have no confirmed live contract. They are demo-only mocks.
 *
 * Availability is tracked per HTTP method + path. A GET route being live does
 * not make POST/PATCH/PUT/DELETE on the same path live.
 *
 * Moving an operation from pending/demo to live:
 *   1. Get backend confirmation and a contract test for the exact method/path.
 *   2. Set `live: true` on its OPERATIONS entry below (keep `mock` while demo
 *      data is still useful for offline screenshots).
 *   3. Add or update the feature service contract tests.
 *   4. Update the endpoint matrix in docs/FRONTEND_INTEGRATION.md.
 */

const encodeSegment = (value) => encodeURIComponent(String(value ?? ''));

export const endpoints = {
  auth: {
    login: '/auth/login',
    me: '/auth/me',
    logout: '/auth/logout',
    refresh: '/auth/refresh',
  },
  health: '/health',
  healthReady: '/health/ready',
  tenant: {
    identity: '/tenant',
    branding: '/tenant/branding',
    featureFlags: '/tenant/feature-flags',
    featureFlag: (key) => `/tenant/feature-flags/${encodeSegment(key)}`,
  },
  dashboard: {
    stats: '/dashboard/stats',
    activity: '/dashboard/activity',
  },
  users: {
    list: '/rbac/memberships',
    invite: '/rbac/users/invitations',
    detail: (id) => `/rbac/memberships/${encodeSegment(id)}`,
    changeRole: (id) => `/rbac/memberships/${encodeSegment(id)}/role`,
  },
  roles: {
    list: '/rbac/roles',
    detail: (id) => `/rbac/roles/${encodeSegment(id)}`,
    assignPermissions: (id) => `/rbac/roles/${encodeSegment(id)}/permissions`,
    removePermission: (id, pid) => `/rbac/roles/${encodeSegment(id)}/permissions/${encodeSegment(pid)}`,
  },
  permissions: {
    list: '/rbac/permissions',
  },
  billing: {
    subscription: '/billing/subscription',
    usage: '/billing/usage',
  },
};

/**
 * Operation registry. `live` means a backend route is confirmed in the supplied
 * snapshot. `mock` means a local mock handler exists for offline demo mode.
 * `authRequired`: false = confirmed public, true = confirmed/expected auth,
 * null = not confirmed yet. `sensitive` operations never use mock fallback.
 */
export const OPERATIONS = Object.freeze([
  {
    id: 'health.liveness',
    module: 'health',
    method: 'GET',
    path: endpoints.health,
    match: /^\/health\/?$/,
    live: true,
    mock: false,
    authRequired: false,
    sensitive: false,
    owner: 'Godson',
  },
  {
    id: 'health.readiness',
    module: 'health',
    method: 'GET',
    path: endpoints.healthReady,
    match: /^\/health\/ready\/?$/,
    live: true,
    mock: false,
    authRequired: false,
    sensitive: false,
    owner: 'Godson',
  },
  {
    id: 'tenant.identity',
    module: 'tenant',
    method: 'GET',
    path: endpoints.tenant.identity,
    match: /^\/tenant\/?$/,
    live: true,
    mock: true,
    authRequired: false,
    sensitive: true,
    owner: 'Godson',
  },
  {
    id: 'auth.login',
    module: 'auth',
    method: 'POST',
    path: endpoints.auth.login,
    match: /^\/auth\/login\/?$/,
    live: true,
    mock: true,
    authRequired: false,
    sensitive: true,
    owner: 'Godson, Siddharth',
  },
  {
    id: 'auth.me',
    module: 'auth',
    method: 'GET',
    path: endpoints.auth.me,
    match: /^\/auth\/me\/?$/,
    live: true,
    mock: false,
    authRequired: true,
    sensitive: true,
    owner: 'Godson, Siddharth',
  },
  {
    id: 'auth.logout',
    module: 'auth',
    method: 'POST',
    path: endpoints.auth.logout,
    match: /^\/auth\/logout\/?$/,
    live: true,
    mock: true,
    authRequired: true,
    sensitive: true,
    owner: 'Godson, Siddharth',
  },
  {
    id: 'auth.refresh',
    module: 'auth',
    method: 'POST',
    path: endpoints.auth.refresh,
    match: /^\/auth\/refresh\/?$/,
    live: true,
    mock: false,
    authRequired: false,
    sensitive: true,
    owner: 'Godson, Siddharth',
  },
  {
    id: 'tenant.branding.update',
    module: 'branding',
    method: 'PATCH',
    path: endpoints.tenant.branding,
    match: /^\/tenant\/branding\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: true,
    owner: 'Godson',
  },
  {
    id: 'tenant.featureFlags.list',
    module: 'branding',
    method: 'GET',
    path: endpoints.tenant.featureFlags,
    match: /^\/tenant\/feature-flags\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: false,
    owner: 'Godson',
  },
  {
    id: 'tenant.featureFlags.toggle',
    module: 'branding',
    method: 'PATCH',
    path: '/tenant/feature-flags/:key',
    match: /^\/tenant\/feature-flags\/[^/]+\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: true,
    owner: 'Godson',
  },
  {
    id: 'dashboard.stats',
    module: 'dashboard',
    method: 'GET',
    path: endpoints.dashboard.stats,
    match: /^\/dashboard\/stats\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: false,
    owner: 'Godson',
  },
  {
    id: 'dashboard.activity',
    module: 'dashboard',
    method: 'GET',
    path: endpoints.dashboard.activity,
    match: /^\/dashboard\/activity\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: false,
    owner: 'Godson',
  },
  {
    id: 'users.list',
    module: 'users',
    method: 'GET',
    path: endpoints.users.list,
    match: /^\/rbac\/memberships\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: false,
    owner: 'Godson',
  },
  {
    id: 'users.invite',
    module: 'users',
    method: 'POST',
    path: endpoints.users.invite,
    match: /^\/users\/invitations\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: true,
    owner: 'Godson',
  },
  {
    id: 'users.update',
    module: 'users',
    method: 'PATCH',
    path: endpoints.users.changeRole,
    match: /^\/rbac\/memberships\/[^/]+\/role\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: true,
    owner: 'Godson',
  },
  {
    id: 'users.remove',
    module: 'users',
    method: 'DELETE',
    path: endpoints.users.detail,
    match: /^\/rbac\/memberships\/[^/]+\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: true,
    owner: 'Godson',
  },
  {
    id: 'roles.list',
    module: 'roles',
    method: 'GET',
    path: endpoints.roles.list,
    match: /^\/rbac\/roles\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: false,
    owner: 'Godson',
  },
  {
    id: 'roles.create',
    module: 'roles',
    method: 'POST',
    path: endpoints.roles.list,
    match: /^\/rbac\/roles\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: true,
    owner: 'Godson',
  },
  {
    id: 'roles.update',
    module: 'roles',
    method: 'PATCH',
    path: endpoints.roles.detail,
    match: /^\/rbac\/roles\/[^/]+\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: true,
    owner: 'Godson',
  },
  {
    id: 'roles.remove',
    module: 'roles',
    method: 'DELETE',
    path: endpoints.roles.detail,
    match: /^\/rbac\/roles\/[^/]+\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: true,
    owner: 'Godson',
  },
  {
    id: 'permissions.list',
    module: 'permissions',
    method: 'GET',
    path: endpoints.permissions.list,
    match: /^\/rbac\/permissions\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: false,
    owner: 'Godson',
  },
  {
    id: 'billing.subscription',
    module: 'billing',
    method: 'GET',
    path: endpoints.billing.subscription,
    match: /^\/billing\/subscription\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: false,
    owner: 'Godson',
  },
  {
    id: 'billing.usage',
    module: 'billing',
    method: 'GET',
    path: endpoints.billing.usage,
    match: /^\/billing\/usage\/?$/,
    live: false,
    mock: true,
    authRequired: null,
    sensitive: false,
    owner: 'Godson',
  },
]);

function cleanPath(path) {
  return String(path || '').split('?')[0];
}

/** Finds the registry entry for a method + path, or null for an unknown route. */
export function getOperation(method, path) {
  const target = cleanPath(path);
  return (
    OPERATIONS.find((op) => op.method === String(method || '').toUpperCase() && op.match.test(target)) ||
    null
  );
}

/** 'live' = confirmed backend, 'demo' = mock supported only, 'pending' = neither. */
export function getOperationStatus(method, path) {
  const op = getOperation(method, path);
  if (!op) return 'pending';
  if (op.live) return 'live';
  if (op.mock) return 'demo';
  return 'pending';
}

export function isLiveEndpoint(method, path) {
  return getOperation(method, path)?.live === true;
}

export function isMockSupported(method, path) {
  return getOperation(method, path)?.mock === true;
}

export function isAuthPath(path) {
  return /^\/auth(?:\/|$)/.test(cleanPath(path));
}

export function isAuthLoginPath(path) {
  return /^\/auth\/login\/?$/.test(cleanPath(path));
}

/** Operations that must never become mock success after a live failure. */
export function isSensitiveOperation(method, path) {
  const op = getOperation(method, path);
  const upper = String(method || '').toUpperCase();
  if (upper !== 'GET') return true;
  if (isAuthPath(path)) return true;
  if (op?.sensitive) return true;
  // Tenant verification is always protected, including unknown tenant paths.
  if (/^\/tenant\/?$/.test(cleanPath(path))) return true;
  return false;
}

/**
 * Development-only fallback rule. A live request may use a local mock only
 * when all of these hold:
 *  - mocks are explicitly enabled (already checked by the caller),
 *  - the method is GET and the operation is not sensitive,
 *  - the live route answered a generic missing-route response (404 NOT_FOUND
 *    or 501), not a domain/auth/business/timeout/network error.
 */
export function isMockFallbackEligible({ method, path, status, code }) {
  const upper = String(method || '').toUpperCase();
  if (upper !== 'GET') return false;
  if (isSensitiveOperation(upper, path)) return false;
  if (status === 501) return true;
  return status === 404 && code === 'NOT_FOUND';
}
