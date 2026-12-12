/**
 * Every backend route in one place. Paths are relative to VITE_API_BASE_URL.
 *
 * The backend contract files were not in this workspace when the frontend was
 * built, so these paths assume tenant-from-Host routing (no :tenantId segment).
 * If the backend differs, change THIS file only.
 */
export const endpoints = {
  auth: {
    login: '/auth/login',
    me: '/auth/me',
    logout: '/auth/logout',
  },
  tenant: {
    current: '/tenant',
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
