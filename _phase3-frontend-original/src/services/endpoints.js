export const endpoints = {
  auth: {
    login: '/auth/login',
    me: '/auth/me',
    logout: '/auth/logout',
    refresh: '/auth/refresh',
  },
  tenant: {
    identity: '/tenant',
  },
  rbac: {
    roles: '/rbac/roles',
    roleById: (id) => `/rbac/roles/${encodeURIComponent(id)}`,
    rolePermissions: (id) => `/rbac/roles/${encodeURIComponent(id)}/permissions`,
    assignPermissions: (id) => `/rbac/roles/${encodeURIComponent(id)}/permissions`,
    removePermission: (id, pid) => `/rbac/roles/${encodeURIComponent(id)}/permissions/${encodeURIComponent(pid)}`,
    memberships: '/rbac/memberships',
    memberById: (id) => `/rbac/memberships/${encodeURIComponent(id)}`,
    changeMemberRole: (id) => `/rbac/memberships/${encodeURIComponent(id)}/role`,
  },
  billing: {
    subscription: '/billing/subscription',
    usage: '/billing/usage',
  },
};