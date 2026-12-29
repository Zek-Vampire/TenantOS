const demoUsers = [
  { id: 'user-admin', email: 'admin@acme.local', role: 'owner', roleId: 'role-owner' },
  { id: 'user-manager', email: 'manager@acme.local', role: 'manager', roleId: 'role-manager' },
  { id: 'user-viewer', email: 'viewer@acme.local', role: 'viewer', roleId: 'role-viewer' },
  { id: 'user-billing', email: 'billing@acme.local', role: 'billing', roleId: 'role-billing' },
];

export const demoRoles = [
  { id: 'role-owner', key: 'owner', name: 'Owner', isSystem: true, isActive: true, revision: 0 },
  { id: 'role-admin', key: 'admin', name: 'Admin', isSystem: true, isActive: true, revision: 0 },
  { id: 'role-manager', key: 'manager', name: 'Manager', isSystem: true, isActive: true, revision: 0 },
  { id: 'role-viewer', key: 'viewer', name: 'Viewer', isSystem: true, isActive: true, revision: 0 },
];

export const demoPermissions = [
  { key: 'users.read', resource: 'users', action: 'read' },
  { key: 'users.invite', resource: 'users', action: 'invite' },
  { key: 'users.update', resource: 'users', action: 'update' },
  { key: 'users.remove', resource: 'users', action: 'remove' },
  { key: 'roles.read', resource: 'roles', action: 'read' },
  { key: 'roles.create', resource: 'roles', action: 'create' },
  { key: 'roles.update', resource: 'roles', action: 'update' },
  { key: 'roles.delete', resource: 'roles', action: 'delete' },
  { key: 'roles.assign', resource: 'roles', action: 'assign' },
  { key: 'branding.update', resource: 'branding', action: 'update' },
  { key: 'billing.read', resource: 'billing', action: 'read' },
];

export function resolveDemoUser({ tenantId }) {
  return demoUsers.find(u => u.email.endsWith(`@${tenantId}.local`)) || demoUsers[0];
}

export const demoAccountStore = {
  store: new Map(),
  get(slug) { return this.store.get(slug); },
  set(slug, value) { this.store.set(slug, value); },
  clear(slug) { this.store.delete(slug); },
};