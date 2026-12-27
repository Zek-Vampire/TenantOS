import { expect, it } from 'vitest';
import { hasPermission, routePermissions } from '../src/utils/authorization.js';
import { OPERATIONS } from '../src/services/endpoints.js';
import { PERMISSIONS } from '../src/services/mock/mockDb.js';
import { resolveDemoUser } from '../src/services/mock/mockHandlers.js';

// Test-only seed reference from M2 policy.js at e5820ee. Never a live grant source.
const catalogue = [
  'users.read', 'users.invite', 'users.update', 'users.remove',
  'roles.read', 'roles.create', 'roles.update', 'roles.delete', 'roles.assign',
  'projects.read', 'projects.create', 'projects.update', 'projects.delete',
  'branding.read', 'branding.update', 'billing.read', 'billing.update',
  'audit_logs.read', 'tenant_settings.read', 'tenant_settings.update',
];
const seed = {
  owner: [...catalogue],
  admin: [...catalogue],
  manager: ['users.read', 'roles.read', 'projects.read', 'projects.create', 'projects.update', 'tenant_settings.read'],
  viewer: ['users.read', 'roles.read', 'projects.read', 'tenant_settings.read'],
  member: [], // provisional
};

it('keeps the nine demo keys distinct from the twenty-key seed policy', () => {
  expect(catalogue).toHaveLength(20);
  expect(new Set(catalogue).size).toBe(20);
  const demo = PERMISSIONS.map(({ key }) => key);
  expect(demo.filter(key => !catalogue.includes(key))).toEqual(['roles.manage']);
  expect(demo.filter(key => catalogue.includes(key)).sort()).toEqual([
    'billing.read', 'branding.update', 'roles.assign', 'roles.read',
    'users.invite', 'users.read', 'users.remove', 'users.update',
  ]);
});

it('rejects every seed grant and injected grant in live presentation, including custom role labels', () => {
  for (const role of [...Object.keys(seed), 'editor', 'unknown']) {
    for (const permissions of [seed[role], [...catalogue, 'roles.manage', '*']]) {
      for (const key of [...catalogue, 'roles.manage']) {
        expect(hasPermission({ role, permissions }, key, false)).toBe(false);
      }
    }
  }
  expect(hasPermission({ role: 'member' }, undefined, false)).toBe(true);
});

it('does not expand demo management or read access into granular writes', () => {
  for (const permissions of [['roles.manage'], ['roles.read'], seed.viewer]) {
    for (const action of ['create', 'update', 'delete', 'assign']) {
      expect(hasPermission({ permissions }, 'roles.' + action, true)).toBe(false);
    }
  }
  const manager = resolveDemoUser({ tenantSlug: 'acme', email: 'manager@acme.tenantos.local' });
  expect(hasPermission(manager, routePermissions['/roles'], true)).toBe(true);
  expect(hasPermission(manager, 'roles.assign', true)).toBe(true);
  expect(hasPermission(manager, 'roles.manage', true)).toBe(false);
  expect(hasPermission({ permissions: seed.manager }, 'roles.assign', true)).toBe(false);
});

it('keeps the existing role, member and permission operations outside live transport', () => {
  const operations = OPERATIONS.filter(op => /^(users|roles|permissions)\./.test(op.id));
  expect(operations.map(op => op.id).sort()).toEqual([
    'permissions.list', 'roles.create', 'roles.list', 'roles.remove', 'roles.update',
    'users.invite', 'users.list', 'users.remove', 'users.update',
  ]);
  for (const operation of operations) expect(operation.live).toBe(false);
});
