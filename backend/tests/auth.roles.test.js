'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const roles = require('../src/modules/auth/roles');

test('roles: exports all three proposed roles', () => {
  assert.equal(roles.OWNER, 'owner');
  assert.equal(roles.ADMIN, 'admin');
  assert.equal(roles.MEMBER, 'member');
});

test('roles: values are lowercase strings', () => {
  for (const role of [roles.OWNER, roles.ADMIN, roles.MEMBER]) {
    assert.equal(typeof role, 'string');
    assert.equal(role, role.toLowerCase());
    assert.equal(role.trim(), role);
    assert.ok(role.length > 0);
  }
});

test('roles: exported object is frozen', () => {
  assert.equal(Object.isFrozen(roles), true);
});

test('roles: ROLES collection is frozen', () => {
  assert.equal(Object.isFrozen(roles.ROLES), true);
});

test('roles: ROLES contains exactly the three roles', () => {
  assert.deepEqual([...roles.ROLES].sort(), ['admin', 'member', 'owner']);
});

test('roles: ROLES cannot be mutated', () => {
  const originalLength = roles.ROLES.length;
  assert.throws(() => {
    roles.ROLES.push('superadmin');
  }, TypeError);
  assert.equal(roles.ROLES.length, originalLength);
});

test('roles: isKnownRole returns true for known roles', () => {
  assert.equal(roles.isKnownRole('owner'), true);
  assert.equal(roles.isKnownRole('admin'), true);
  assert.equal(roles.isKnownRole('member'), true);
});

test('roles: isKnownRole returns false for unknown strings', () => {
  assert.equal(roles.isKnownRole('superadmin'), false);
  assert.equal(roles.isKnownRole('guest'), false);
  assert.equal(roles.isKnownRole('OWNER'), false);
  assert.equal(roles.isKnownRole('Admin'), false);
});

test('roles: isKnownRole returns false for blank roles', () => {
  for (const role of ['', '   ', '\t\n']) {
    assert.equal(roles.isKnownRole(role), false);
  }
});

test('roles: isKnownRole returns false for non-string values', () => {
  for (const role of [null, undefined, 42, true, {}, [], Symbol('owner')]) {
    assert.equal(roles.isKnownRole(role), false);
  }
});
