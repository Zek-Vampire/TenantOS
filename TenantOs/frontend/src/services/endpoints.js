/**
 * Single place for backend routes. Paths are relative to VITE_API_BASE_URL
 * (default: http://api.tenantos.local:5000/api/v1).
 *
 * NOTE: the backend service contract files were not present in this workspace
 * when the frontend was scaffolded. These paths follow the tenant-host-based
 * routing used by tenant-resolution.middleware.js (tenant comes from the
 * Host header, so no :tenantId segment). If the backend differs, edit THIS
 * file only — every feature service imports from here.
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
    usage: '/billing/usage',
    invoices: '/billing/invoices',
    plan: '/billing/plan',
  },
};
