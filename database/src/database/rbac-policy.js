'use strict';

// Approved persistence seed snapshot of M2's RBAC policy.
// This is seed data only, not a permission evaluation engine.

const PERMISSION_KEYS = Object.freeze([
  'users.read',
  'users.invite',
  'users.update',
  'users.remove',
  'roles.read',
  'roles.create',
  'roles.update',
  'roles.delete',
  'roles.assign',
  'projects.read',
  'projects.create',
  'projects.update',
  'projects.delete',
  'branding.read',
  'branding.update',
  'billing.read',
  'billing.update',
  'audit_logs.read',
  'tenant_settings.read',
  'tenant_settings.update',
]);

const PERMISSION_CATALOGUE = Object.freeze(
  PERMISSION_KEYS.map(key => {
    const [resource, action] = key.split('.');

    return Object.freeze({
      key,
      resource,
      action,
    });
  })
);

const SYSTEM_ROLE_SEEDS = Object.freeze([
  ['owner', PERMISSION_KEYS],
  ['admin', PERMISSION_KEYS],
  [
    'manager',
    [
      'users.read',
      'roles.read',
      'projects.read',
      'projects.create',
      'projects.update',
      'tenant_settings.read',
    ],
  ],
  [
    'viewer',
    [
      'users.read',
      'roles.read',
      'projects.read',
      'tenant_settings.read',
    ],
  ],
  ['member', []],
].map(([key, permissions]) =>
  Object.freeze({
    key,
    name: key[0].toUpperCase() + key.slice(1),
    permissionKeys: Object.freeze([...permissions]),
  })
));

module.exports = {
  PERMISSION_KEYS,
  PERMISSION_CATALOGUE,
  SYSTEM_ROLE_SEEDS,
};
