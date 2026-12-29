'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateInput } = require('../src/validators/validation');
const { createMembershipRepository } = require('../../database/src/repositories/membership.repository');
const { createRbacRepositoryProvider } = require('../src/modules/rbac/repositories');
const { tenant } = require('./fixtures/rbac');

// ---- Validation schema tests ----

test('updateRoleBodySchema accepts expectedRevision', () => {
  const schema = {
    expectedRevision: { type: 'string', required: true },
    name: { type: 'string', required: true, minLength: 1, maxLength: 128 },
    description: { type: 'string', required: false, maxLength: 512 },
  };
  const valid = validateInput({ expectedRevision: '3', name: 'Ops' }, schema);
  assert.equal(valid.valid, true);
  assert.equal(valid.value.expectedRevision, '3');
});

test('updateRoleBodySchema rejects missing expectedRevision', () => {
  const schema = {
    expectedRevision: { type: 'string', required: true },
    name: { type: 'string', required: true, minLength: 1, maxLength: 128 },
  };
  const invalid = validateInput({ name: 'Ops' }, schema);
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.some(e => e.includes('expectedRevision')));
});

test('assignPermissionsBodySchema accepts expectedRevision', () => {
  const schema = {
    expectedRevision: { type: 'string', required: true },
    permissionIds: { type: 'string', required: true },
  };
  const valid = validateInput({ expectedRevision: '3', permissionIds: 'acme-users.read' }, schema);
  assert.equal(valid.valid, true);
});

test('assignPermissionsBodySchema rejects missing expectedRevision', () => {
  const schema = {
    expectedRevision: { type: 'string', required: true },
    permissionIds: { type: 'string', required: true },
  };
  const invalid = validateInput({ permissionIds: 'acme-users.read' }, schema);
  assert.equal(invalid.valid, false);
});

test('changeRoleBodySchema accepts expectedRole', () => {
  const schema = {
    roleKey: { type: 'string', required: true, minLength: 1, maxLength: 64 },
    expectedRole: { type: 'string', required: false, minLength: 1, maxLength: 64 },
  };
  const valid = validateInput({ roleKey: 'manager', expectedRole: 'viewer' }, schema);
  assert.equal(valid.valid, true);
  assert.equal(valid.value.expectedRole, 'viewer');
});

test('changeRoleBodySchema accepts missing expectedRole (optional)', () => {
  const schema = {
    roleKey: { type: 'string', required: true, minLength: 1, maxLength: 64 },
    expectedRole: { type: 'string', required: false, minLength: 1, maxLength: 64 },
  };
  const valid = validateInput({ roleKey: 'manager' }, schema);
  assert.equal(valid.valid, true);
});

// ---- Membership repository: findByUserId and create (use Membership directly) ----

function makeFakeMembershipModel(rows = []) {
  return {
    findOne: filter => ({
      lean: async () => rows.find(r => r.userId === filter.userId) || null,
    }),
    create: async doc => { rows.push(doc); return { ...doc }; },
    db: { models: {} },
  };
}

test('membership create stores active membership', async () => {
  const rows = [];
  const Membership = makeFakeMembershipModel(rows);
  const repos = createMembershipRepository({ Membership, tenantId: 'tenant-a' });

  const result = await repos.create({
    tenantId: 'tenant-a', userId: 'u1', role: 'member',
  });

  assert.equal(result.userId, 'u1');
  assert.equal(result.role, 'member');
  assert.equal(result.status, 'active');
  assert.equal(rows.length, 1);
});

test('membership findByUserId returns tenant-scoped record', async () => {
  const rows = [{ userId: 'u1', role: 'member', status: 'active' }];
  const Membership = makeFakeMembershipModel(rows);
  const repos = createMembershipRepository({ Membership, tenantId: 'tenant-a' });

  const result = await repos.findByUserId({ tenantId: 'tenant-a', userId: 'u1' });
  assert.equal(result.userId, 'u1');
  assert.equal(result.role, 'member');
  assert.equal(result.status, 'active');
});

test('direct membership repository has no supported lifecycle mutation methods', () => {
  const rows = [];
  const Membership = makeFakeMembershipModel(rows);
  const repos = createMembershipRepository({ Membership, tenantId: 'tenant-a' });
  for (const method of ['updateRole', 'updateStatus', 'remove']) {
    assert.equal(Object.hasOwn(repos, method), false);
  }
  for (const method of ['create', 'createForProvisioning', 'findByUserId', 'findByUserAndTenant']) {
    assert.equal(typeof repos[method], 'function');
  }
});

test('legacy RBAC fallback does not expose membership lifecycle mutation methods', async () => {
  const fixture = tenant('acme');
  const record = { id: 'acme', status: 'active', _internal: { database: 'tenant_acme' } };
  const models = {
    Membership: { modelName: 'Membership' },
    Role: { modelName: 'Role' },
    RolePermission: { modelName: 'RolePermission' },
    Permission: { modelName: 'Permission' },
    Session: { modelName: 'Session' },
  };
  const database = {};
  for (const name of ['Membership', 'Role', 'RolePermission', 'Permission']) {
    database['create' + name + 'Repository'] = args => {
      assert.equal(args[name], models[name]);
      return fixture.repositories[name[0].toLowerCase() + name.slice(1) + 'Repository'];
    };
  }
  const provider = createRbacRepositoryProvider({
    masterName: 'registry',
    database,
    master: { tenantRepository: { findById: () => record } },
    provider: { getTenantModels: () => models },
  });
  const repos = await provider({ tenantId: 'acme' });
  for (const method of ['updateRole', 'updateStatus', 'remove']) {
    assert.equal(Object.hasOwn(repos.membershipRepository, method), false);
  }
  for (const method of ['findByUserAndTenant', 'findMembersByTenant', 'findActiveMembersByTenant']) {
    assert.equal(typeof repos.membershipRepository[method], 'function');
  }
});

test('production source cannot call membership lifecycle methods outside the fenced scoped path', () => {
  const roots = [
    path.join(__dirname, '..', 'src'),
    path.join(__dirname, '..', '..', 'database', 'src'),
  ];
  const files = [];
  const walk = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) files.push(full);
    }
  };
  for (const root of roots) walk(root);

  const directCall = /\bmembershipRepository\s*\.\s*(?:updateRole|updateStatus|remove)\s*\(/u;
  const directCreateCall = /\bcreateMembershipRepository\s*\([^)]*\)\s*\.\s*(?:updateRole|updateStatus|remove)\s*\(/u;
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, directCall, `Direct membership lifecycle call in ${file}`);
    assert.doesNotMatch(source, directCreateCall, `Direct membership lifecycle call in ${file}`);
  }
});
