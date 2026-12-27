'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../src/modules/rbac/policy');

test('seed policy is deeply immutable, unique and exact', () => {
  const { PERMISSIONS, catalogue, defaultRoles, systemKeys } = policy;
  assert.deepEqual(systemKeys, ['owner', 'admin', 'manager', 'viewer', 'member']);
  assert.equal(new Set(PERMISSIONS).size, 20);
  assert.deepEqual(catalogue.map(p => p.resource + '.' + p.action), PERMISSIONS);
  assert.deepEqual(catalogue.map(p => p.key), PERMISSIONS);
  const read = ['users.read', 'roles.read', 'projects.read', 'tenant_settings.read'];
  assert.deepEqual(defaultRoles.map(r => r.permissionKeys), [PERMISSIONS, PERMISSIONS,
    [...read.slice(0, 3), 'projects.create', 'projects.update', read[3]], read, []]);
  for (const item of [policy, systemKeys, PERMISSIONS, catalogue, ...catalogue, defaultRoles, ...defaultRoles,
    ...defaultRoles.map(r => r.permissionKeys)]) assert.ok(Object.isFrozen(item));
});
