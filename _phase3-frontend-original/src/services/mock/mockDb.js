const MOCK_DB = {
  users: [],
  roles: [],
  permissions: [],
  memberships: [],
  tenants: {},
  branding: {},
  featureFlags: {},
};

export const mockDb = MOCK_DB;

export function seedMockDb(tenantId) {
  if (MOCK_DB.tenants[tenantId]) return MOCK_DB.tenants[tenantId];
  MOCK_DB.tenants[tenantId] = {
    users: [],
    roles: [
      { id: 'role-owner', key: 'owner', name: 'Owner', isSystem: true, isActive: true, revision: 0 },
      { id: 'role-admin', key: 'admin', name: 'Admin', isSystem: true, isActive: true, revision: 0 },
      { id: 'role-manager', key: 'manager', name: 'Manager', isSystem: true, isActive: true, revision: 0 },
      { id: 'role-viewer', key: 'viewer', name: 'Viewer', isSystem: true, isActive: true, revision: 0 },
    ],
    permissions: [
      { id: 'perm-users-read', key: 'users.read', resource: 'users', action: 'read' },
      { id: 'perm-users-invite', key: 'users.invite', resource: 'users', action: 'invite' },
      { id: 'perm-users-update', key: 'users.update', resource: 'users', action: 'update' },
      { id: 'perm-users-remove', key: 'users.remove', resource: 'users', action: 'remove' },
      { id: 'perm-roles-read', key: 'roles.read', resource: 'roles', action: 'read' },
      { id: 'perm-roles-create', key: 'roles.create', resource: 'roles', action: 'create' },
      { id: 'perm-roles-update', key: 'roles.update', resource: 'roles', action: 'update' },
      { id: 'perm-roles-delete', key: 'roles.delete', resource: 'roles', action: 'delete' },
      { id: 'perm-roles-assign', key: 'roles.assign', resource: 'roles', action: 'assign' },
      { id: 'perm-branding-update', key: 'branding.update', resource: 'branding', action: 'update' },
      { id: 'perm-billing-read', key: 'billing.read', resource: 'billing', action: 'read' },
    ],
    memberships: [],
  };
  return MOCK_DB.tenants[tenantId];
}

export function getDemoTenantConfig(slug) {
  const tenant = MOCK_DB.tenants[slug] || seedMockDb(slug);
  return {
    branding: tenant.branding || null,
    featureFlags: tenant.featureFlags || {},
    plan: tenant.plan || null,
  };
}