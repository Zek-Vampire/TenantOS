'use strict';

const PERMISSIONS = Object.freeze([
  'users.read', 'users.invite', 'users.update', 'users.remove',
  'roles.read', 'roles.create', 'roles.update', 'roles.delete', 'roles.assign',
  'projects.read', 'projects.create', 'projects.update', 'projects.delete',
  'branding.read', 'branding.update', 'billing.read', 'billing.update',
  'audit_logs.read', 'tenant_settings.read', 'tenant_settings.update',
]);

const catalogue = Object.freeze(PERMISSIONS.map(key => {
  const [resource, action] = key.split('.');
  if (!resource || !action || key !== resource + '.' + action) throw Error('Invalid permission');
  return Object.freeze({ key, resource, action });
}));

// Seed input only. Never substitute this matrix for tenant-local associations.
const defaults = [
  ['owner', [...PERMISSIONS]],
  ['admin', [...PERMISSIONS]],
  ['manager', ['users.read', 'roles.read', 'projects.read', 'projects.create', 'projects.update', 'tenant_settings.read']],
  ['viewer', ['users.read', 'roles.read', 'projects.read', 'tenant_settings.read']],
  ['member', []],
];

const systemKeys = Object.freeze(defaults.map(([key]) => key));
if (new Set(systemKeys).size !== 5 || defaults.length !== 5 ||
    new Set(PERMISSIONS).size !== 20 || PERMISSIONS.length !== 20) throw Error('Invalid RBAC catalogue');

const defaultRoles = Object.freeze(defaults.map(([key, grants]) => {
  if (new Set(grants).size !== grants.length || grants.some(k => !PERMISSIONS.includes(k))) {
    throw Error('Invalid default grants');
  }
  return Object.freeze({ key, name: key[0].toUpperCase() + key.slice(1), isSystem: true,
    permissionKeys: Object.freeze(grants) });
}));

module.exports = Object.freeze({ PERMISSIONS, catalogue, defaultRoles, systemKeys });
