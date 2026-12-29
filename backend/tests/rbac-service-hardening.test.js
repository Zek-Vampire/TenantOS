'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoleService } = require('../src/modules/rbac/role.service');
const { ServiceError } = require('../src/utils/service-error');
const { catalogue, defaultRoles, systemKeys } = require('../src/modules/rbac/policy');

const TENANT_ID = 'tenant-acme-001';

function makeRole(key, name, permissionKeys = [], isSystem = false, revision = 0) {
  return {
    _id: `role-${TENANT_ID}-${key}`,
    key, name, description: '', revision,
    isActive: true, isSystem, deletedAt: null, tenantId: TENANT_ID,
  };
}

function makeMembership(userId, role, status = 'active', revision = 0) {
  return {
    userId, role, status, revision, tenantId: TENANT_ID,
  };
}

function createFaithfulProvider(overrides = {}) {
  const roles = new Map();
  const roleById = new Map();
  const memberships = new Map();
  const grantsMap = new Map(); // roleId -> Set of permission keys

  // Seed system roles
  for (const { key, name, permissionKeys } of defaultRoles) {
    const role = makeRole(key, name, permissionKeys, true);
    roles.set(key, role);
    roleById.set(role._id, role);
    grantsMap.set(role._id, new Set(permissionKeys));
  }

  // Seed memberships
  memberships.set('user-1', makeMembership('user-1', 'owner', 'active', 0));
  memberships.set('user-2', makeMembership('user-2', 'admin', 'active', 0));
  memberships.set('user-3', makeMembership('user-3', 'manager', 'active', 0));
  memberships.set('user-4', makeMembership('user-4', 'viewer', 'active', 0));
  memberships.set('user-5', makeMembership('user-5', 'member', 'active', 0));
  memberships.set('user-6', makeMembership('user-6', 'member', 'suspended', 0));

  const svc = {
    roleRepository: {
      findById: async (args) => {
        const role = roleById.get(args.roleId);
        return { ok: true, data: (role && role.tenantId === args.tenantId) ? role : null };
      },
      findByKey: async (args) => {
        const role = roles.get(args.key);
        return { ok: true, data: (role && role.tenantId === args.tenantId) ? role : null };
      },
      findAll: async (args) => {
        const result = [...roles.values()].filter(r => r.tenantId === args.tenantId && !r.deletedAt);
        return { ok: true, data: result };
      },
      create: async (args) => {
        if (roles.has(args.key)) return { ok: true, data: null };
        const role = makeRole(args.key, args.name, [], false);
        role.tenantId = args.tenantId;
        roles.set(args.key, role);
        roleById.set(role._id, role);
        grantsMap.set(role._id, new Set());
        return { ok: true, data: role };
      },
      update: async (args) => {
        const role = roles.get(args.key);
        if (!role || role.tenantId !== args.tenantId) return { ok: true, data: null };
        if (role.revision !== args.expectedRevision) return { ok: true, data: null };
        role.name = args.name;
        role.description = args.description ?? role.description;
        role.revision++;
        return { ok: true, data: role };
      },
      delete: async (args) => {
        const role = roles.get(args.key);
        if (!role || role.tenantId !== args.tenantId) return { ok: true, data: null };
        if (role.revision !== args.expectedRevision) return { ok: true, data: null };
        role.isActive = false;
        role.deletedAt = new Date();
        role.revision++;
        return { ok: true, data: role };
      },
    },
    permissionRepository: {
      findByKey: async (args) => {
        const perm = catalogue.find(p => p.key === args.key && p.resource === args.resource && p.action === args.action);
        return { ok: true, data: perm ? { _id: perm.key, key: perm.key, resource: perm.resource, action: perm.action, isActive: true, status: 'active', tenantId: TENANT_ID } : null };
      },
      findByResourceAndAction: async () => ({ ok: true, data: null }),
      findAll: async () => ({ ok: true, data: catalogue.map(p => ({ _id: p.key, key: p.key, resource: p.resource, action: p.action, isActive: true, status: 'active', tenantId: TENANT_ID })) }),
      findByIds: async (args) => {
        const result = [];
        for (const id of args.permissionIds) {
          const match = catalogue.find(p => p.key === id);
          if (match) result.push({ _id: id, key: match.key, resource: match.resource, action: match.action, isActive: true, status: 'active', tenantId: TENANT_ID });
        }
        return { ok: true, data: result };
      },
    },
    rolePermissionRepository: {
      findPermissionsByRoleId: async (args) => {
        const keys = grantsMap.get(args.roleId);
        if (!keys) return { ok: true, data: [] };
        const rows = [...keys].map(k => ({
          roleId: args.roleId, permissionId: k, key: k, tenantId: TENANT_ID,
        }));
        return { ok: true, data: rows };
      },
      assignPermissions: async (args) => {
        const keys = grantsMap.get(args.roleId);
        if (!keys) return { ok: true, data: null };
        for (const pid of args.permissionIds) {
          const key = pid.replace(`perm-${TENANT_ID}-`, '');
          keys.add(key);
        }
        const role = roleById.get(args.roleId);
        if (!role) return { ok: true, data: null };
        role.revision++;
        return { ok: true, data: role };
      },
      removePermission: async (args) => {
        const keys = grantsMap.get(args.roleId);
        if (!keys) return { ok: true, data: null };
        const key = args.permissionId.replace(`perm-${TENANT_ID}-`, '');
        keys.delete(key);
        const role = roleById.get(args.roleId);
        if (!role) return { ok: true, data: null };
        role.revision++;
        return { ok: true, data: role };
      },
    },
    membershipRepository: {
      findByUserAndTenant: async (args) => {
        const m = memberships.get(args.userId);
        return { ok: true, data: (m && m.tenantId === args.tenantId) ? m : null };
      },
      findMembersByTenant: async (args) => {
        const result = [...memberships.values()].filter(m => m.tenantId === args.tenantId);
        return { ok: true, data: result };
      },
      updateRole: async (args) => {
        const m = memberships.get(args.userId);
        if (!m || m.tenantId !== args.tenantId) return { ok: true, data: null };
        if (m.revision !== args.expectedRevision) return { ok: true, data: null };
        m.role = args.roleKey;
        m.revision++;
        return { ok: true, data: m };
      },
    },
    ...overrides,
  };

  return Object.freeze({
    roleService: createRoleService(
      async ({ tenantId }) => {
        if (tenantId !== TENANT_ID) {
          throw new ServiceError({ code: 'TENANT_SCOPE_VIOLATION', statusCode: 403, message: 'Tenant scope violation', publicMessage: 'Tenant scope violation' });
        }
        return svc;
      }
    ),
    repositories: svc,
  });
}

function assertServiceError(fn, expectedCode) {
  return assert.rejects(fn, (error) => {
    assert.equal(error.code, expectedCode);
    return true;
  });
}

// ============================================================================
// Actor authority evaluation tests
// ============================================================================

test('RBAC hardening: member cannot assign admin', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-2', roleKey: 'admin',
      expectedRole: 'admin', expectedRevision: 0, actingUserId: 'user-5',
    }),
    'INSUFFICIENT_AUTHORITY'
  );
});

test('RBAC hardening: manager cannot assign admin', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-2', roleKey: 'admin',
      expectedRole: 'admin', expectedRevision: 0, actingUserId: 'user-3',
    }),
    'INSUFFICIENT_AUTHORITY'
  );
});

test('RBAC hardening: unauthorized actor cannot assign manager', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-4', roleKey: 'manager',
      expectedRole: 'viewer', expectedRevision: 0, actingUserId: 'user-5',
    }),
    'INSUFFICIENT_AUTHORITY'
  );
});

test('RBAC hardening: actor cannot promote themselves', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-5', roleKey: 'admin',
      expectedRole: 'member', expectedRevision: 0, actingUserId: 'user-5',
    }),
    'INSUFFICIENT_AUTHORITY'
  );
});

test('RBAC hardening: suspended actor cannot change memberships', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-2', roleKey: 'member',
      expectedRole: 'admin', expectedRevision: 0, actingUserId: 'user-6',
    }),
    'MEMBERSHIP_INACTIVE'
  );
});

test('RBAC hardening: actor cannot grant permissions beyond their authority', async () => {
  const { roleService } = createFaithfulProvider();
  // Create a custom role first, then user-5 (member, no permissions) tries to assign users.read to it
  await roleService.create({
    tenantId: TENANT_ID, key: 'custom-role', name: 'Custom Role',
  });
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-custom-role', permissionIds: ['users.read'],
      expectedRevision: 0, actingUserId: 'user-5',
    }),
    'INSUFFICIENT_AUTHORITY'
  );
});

test('RBAC hardening: cross-tenant membership targeting is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: 'tenant-other-999', userId: 'user-2', roleKey: 'member',
      expectedRole: 'admin', expectedRevision: 0, actingUserId: 'user-1',
    }),
    'TENANT_SCOPE_VIOLATION'
  );
});

test('RBAC hardening: protected system roles cannot be modified', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.update({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-owner', name: 'Changed',
      expectedRevision: 0,
    }),
    'ROLE_PROTECTED'
  );
});

test('RBAC hardening: protected system roles cannot be deleted', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.delete({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-owner', expectedRevision: 0,
    }),
    'ROLE_PROTECTED'
  );
});

test('RBAC hardening: role deletion with active assignments is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  // Create a custom role and assign it to user-5, then try to delete the custom role
  await roleService.create({
    tenantId: TENANT_ID, key: 'deletable-role', name: 'Deletable Role',
  });
  await roleService.assignRole({
    tenantId: TENANT_ID, userId: 'user-5', roleKey: 'deletable-role',
    expectedRole: 'member', expectedRevision: 0, actingUserId: 'user-1',
  });
  // Now try to delete the role that's in use
  await assertServiceError(
    () => roleService.delete({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-deletable-role', expectedRevision: 0,
    }),
    'ROLE_IN_USE'
  );
});

test('RBAC hardening: stale membership revision is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  // user-2 membership revision is 0, use wrong revision 999
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-2', roleKey: 'member',
      expectedRole: 'admin', expectedRevision: 999, actingUserId: 'user-1',
    }),
    'MEMBERSHIP_REVISION_CONFLICT'
  );
});

test('RBAC hardening: concurrent membership updates do not silently overwrite', async () => {
  const { roleService } = createFaithfulProvider();
  // First update succeeds (revision 0 -> 1)
  const first = await roleService.assignRole({
    tenantId: TENANT_ID, userId: 'user-2', roleKey: 'member',
    expectedRole: 'admin', expectedRevision: 0, actingUserId: 'user-1',
  });
  assert.equal(first.data.role, 'member');
  assert.equal(first.data.revision, 1);

  // Second update with stale revision (0) should fail
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-2', roleKey: 'manager',
      expectedRole: 'member', expectedRevision: 0, actingUserId: 'user-1',
    }),
    'MEMBERSHIP_REVISION_CONFLICT'
  );
});

test('RBAC hardening: stale role revision is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  // Create a custom role at revision 0
  await roleService.create({
    tenantId: TENANT_ID, key: 'test-role', name: 'Test Role',
  });
  // Try to update with wrong revision (custom role is not system, so ROLE_REVISION_CONFLICT)
  await assertServiceError(
    () => roleService.update({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-test-role', name: 'Changed',
      expectedRevision: 999,
    }),
    'ROLE_REVISION_CONFLICT'
  );
});

test('RBAC hardening: permission assignment with stale revision is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  // Create a custom role first, then try stale revision on it
  await roleService.create({
    tenantId: TENANT_ID, key: 'custom-role', name: 'Custom Role',
  });
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-custom-role', permissionIds: ['users.read'],
      expectedRevision: 999, actingUserId: 'user-1',
    }),
    'ROLE_REVISION_CONFLICT'
  );
});

test('RBAC hardening: missing acting principal is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-2', roleKey: 'member',
      expectedRole: 'admin', expectedRevision: 0,
    }),
    'INVALID_RBAC_INPUT'
  );
});

test('RBAC hardening: malformed acting userId is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-2', roleKey: 'member',
      expectedRole: 'admin', expectedRevision: 0, actingUserId: '',
    }),
    'INVALID_RBAC_INPUT'
  );
});

test('RBAC hardening: owner can assign admin to another user', async () => {
  const { roleService } = createFaithfulProvider();
  const result = await roleService.assignRole({
    tenantId: TENANT_ID, userId: 'user-5', roleKey: 'admin',
    expectedRole: 'member', expectedRevision: 0, actingUserId: 'user-1',
  });
  assert.equal(result.data.role, 'admin');
  assert.equal(result.data.revision, 1);
});

test('RBAC hardening: admin can assign manager to another user', async () => {
  const { roleService } = createFaithfulProvider();
  const result = await roleService.assignRole({
    tenantId: TENANT_ID, userId: 'user-5', roleKey: 'manager',
    expectedRole: 'member', expectedRevision: 0, actingUserId: 'user-2',
  });
  assert.equal(result.data.role, 'manager');
  assert.equal(result.data.revision, 1);
});

test('RBAC hardening: manager can assign viewer to another user', async () => {
  const { roleService } = createFaithfulProvider();
  const result = await roleService.assignRole({
    tenantId: TENANT_ID, userId: 'user-5', roleKey: 'viewer',
    expectedRole: 'member', expectedRevision: 0, actingUserId: 'user-3',
  });
  assert.equal(result.data.role, 'viewer');
  assert.equal(result.data.revision, 1);
});

test('RBAC hardening: actor cannot assign owner role', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-2', roleKey: 'owner',
      expectedRole: 'admin', expectedRevision: 0, actingUserId: 'user-1',
    }),
    'ROLE_PROTECTED'
  );
});

test('RBAC hardening: actor cannot assign role to owner membership', async () => {
  const { roleService } = createFaithfulProvider();
  await assertServiceError(
    () => roleService.assignRole({
      tenantId: TENANT_ID, userId: 'user-1', roleKey: 'admin',
      expectedRole: 'owner', expectedRevision: 0, actingUserId: 'user-2',
    }),
    'ROLE_PROTECTED'
  );
});

test('RBAC hardening: actor can only grant permissions they hold', async () => {
  const { roleService } = createFaithfulProvider();
  // Create a custom role, then user-2 (admin, all permissions) assigns users.read to it
  await roleService.create({
    tenantId: TENANT_ID, key: 'grantable-role', name: 'Grantable Role',
  });
  const result = await roleService.assignPermissions({
    tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-grantable-role', permissionIds: ['users.read'],
    expectedRevision: 0, actingUserId: 'user-2',
  });
  assert.equal(result.data.revision, 1);
});

test('RBAC hardening: actor cannot grant permissions they do not hold', async () => {
  const { roleService } = createFaithfulProvider();
  // Create a custom role, then user-5 (member, no permissions) tries to assign users.read to it
  await roleService.create({
    tenantId: TENANT_ID, key: 'restricted-role', name: 'Restricted Role',
  });
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-restricted-role', permissionIds: ['users.read'],
      expectedRevision: 0, actingUserId: 'user-5',
    }),
    'INSUFFICIENT_AUTHORITY'
  );
});

test('RBAC hardening: missing actingUserId in assignPermissions is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  await roleService.create({
    tenantId: TENANT_ID, key: 'missing-actor-role', name: 'Missing Actor Role',
  });
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-missing-actor-role', permissionIds: ['users.read'],
      expectedRevision: 0,
    }),
    'INVALID_RBAC_INPUT'
  );
});

test('RBAC hardening: empty actingUserId in assignPermissions is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  await roleService.create({
    tenantId: TENANT_ID, key: 'empty-actor-role', name: 'Empty Actor Role',
  });
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-empty-actor-role', permissionIds: ['users.read'],
      expectedRevision: 0, actingUserId: '',
    }),
    'INVALID_RBAC_INPUT'
  );
});

test('RBAC hardening: malformed actingUserId in assignPermissions is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  await roleService.create({
    tenantId: TENANT_ID, key: 'malformed-actor-role', name: 'Malformed Actor Role',
  });
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-malformed-actor-role', permissionIds: ['users.read'],
      expectedRevision: 0, actingUserId: 'invalid id!',
    }),
    'INVALID_RBAC_INPUT'
  );
});

test('RBAC hardening: null actingUserId in assignPermissions is rejected', async () => {
  const { roleService } = createFaithfulProvider();
  await roleService.create({
    tenantId: TENANT_ID, key: 'null-actor-role', name: 'Null Actor Role',
  });
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-null-actor-role', permissionIds: ['users.read'],
      expectedRevision: 0, actingUserId: null,
    }),
    'INVALID_RBAC_INPUT'
  );
});

test('RBAC hardening: suspended actor cannot assign permissions', async () => {
  const { roleService } = createFaithfulProvider();
  await roleService.create({
    tenantId: TENANT_ID, key: 'suspend-test-role', name: 'Suspend Test Role',
  });
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-suspend-test-role', permissionIds: ['users.read'],
      expectedRevision: 0, actingUserId: 'user-6',
    }),
    'MEMBERSHIP_INACTIVE'
  );
});

test('RBAC hardening: cross-tenant actor cannot assign permissions', async () => {
  const { roleService } = createFaithfulProvider();
  await roleService.create({
    tenantId: TENANT_ID, key: 'cross-tenant-role', name: 'Cross Tenant Role',
  });
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: 'tenant-other-999', roleId: 'role-tenant-acme-001-cross-tenant-role', permissionIds: ['users.read'],
      expectedRevision: 0, actingUserId: 'user-1',
    }),
    'TENANT_SCOPE_VIOLATION'
  );
});

test('RBAC hardening: authorized actor can grant permitted permissions', async () => {
  const { roleService } = createFaithfulProvider();
  // Create a custom role, then user-2 (admin, all permissions) assigns users.read to it
  await roleService.create({
    tenantId: TENANT_ID, key: 'grantable-role', name: 'Grantable Role',
  });
  const result = await roleService.assignPermissions({
    tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-grantable-role', permissionIds: ['users.read'],
    expectedRevision: 0, actingUserId: 'user-2',
  });
  assert.equal(result.data.revision, 1);
});

test('RBAC hardening: authorized actor grants permissions atomically with revision bump', async () => {
  const { roleService } = createFaithfulProvider();
  await roleService.create({
    tenantId: TENANT_ID, key: 'atomic-role', name: 'Atomic Role',
  });
  // First grant succeeds (revision 0 -> 1)
  const first = await roleService.assignPermissions({
    tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-atomic-role', permissionIds: ['users.read'],
    expectedRevision: 0, actingUserId: 'user-2',
  });
  assert.equal(first.data.revision, 1);
  // Stale revision rejected
  await assertServiceError(
    () => roleService.assignPermissions({
      tenantId: TENANT_ID, roleId: 'role-tenant-acme-001-atomic-role', permissionIds: ['users.write'],
      expectedRevision: 0, actingUserId: 'user-2',
    }),
    'ROLE_REVISION_CONFLICT'
  );
});
