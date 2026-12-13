/**
 * Every backend route in one place. Paths are relative to VITE_API_BASE_URL.
 *
 * Live routes (implemented in the Express app on origin/Godson):
 *   GET /health            - liveness, no tenant needed
 *   GET /tenant/context    - hostname -> candidate tenant slug (no database)
 *
 * Routes marked pending have service code only (origin/Siddharth) or no code
 * yet, so they use local mocks when VITE_USE_MOCKS=true.
 */
export const endpoints = {
  auth: {
    login: '/auth/login',
    me: '/auth/me',
    logout: '/auth/logout',
  },
  health: '/health',
  tenant: {
    context: '/tenant/context',
    config: '/tenant',
    branding: '/tenant/branding',
    featureFlags: '/tenant/feature-flags',
    featureFlag: (key) => `/tenant/feature-flags/${encodeURIComponent(key)}`,
  },
  dashboard: {
    stats: '/dashboard/stats',
    activity: '/dashboard/activity',
  },
  users: {
    list: '/users',
    invite: '/users/invitations',
    detail: (id) => `/users/${id}`,
  },
  roles: {
    list: '/roles',
    detail: (id) => `/roles/${id}`,
  },
  permissions: {
    list: '/permissions',
  },
  billing: {
    subscription: '/billing/subscription',
    usage: '/billing/usage',
  },
};

/** Routes the Express backend answers today. Keep in sync with backend routes. */
const LIVE_ROUTES = [
  { method: 'GET', path: /^\/health\/?$/ },
  { method: 'GET', path: /^\/tenant\/context\/?$/ },
];

export function isLiveEndpoint(method, path) {
  const clean = String(path || '').split('?')[0];
  return LIVE_ROUTES.some((route) => route.method === method && route.path.test(clean));
}
