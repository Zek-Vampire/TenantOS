'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApplicationContainer } = require('../src/integration/tenant-registry.adapter');
const { appRuntime } = require('../src/runtime/app-runtime');

const tenantId = 'tenant-acme-001';
const record = { id: tenantId, slug: 'acme', name: 'Acme', status: 'active', _internal: { database: 'db_acme' } };

function makeDatabasePackage({ tenantRecord = record, tenantIdOverride = tenantId } = {}) {
  const master = {
    tenantRepository: {
      findBySlug: ({ slug }) => slug === 'acme' ? tenantRecord : null,
      findById: ({ tenantId: tid }) => tid === tenantIdOverride ? tenantRecord : null,
    },
    tenantBrandingRepository: { findByTenantId: assert.fail },
  };
  const models = { Membership: {}, Role: {}, Permission: {}, RolePermission: {} };
  const database = {
    authModelDefinitions: [
      { name: 'Membership', schema: {} },
      { name: 'Session', schema: {} },
      { name: 'Role', schema: {} },
      { name: 'Permission', schema: {} },
      { name: 'RolePermission', schema: {} },
    ],
    createMasterDatabaseProvider: () => master,
    createTenantAuthModelRegistry: () => ({ getModels: () => Object.entries(models).map(([name]) => ({ name })) }),
    createBillingTenantModelRegistry: ({ existingRegistry }) => existingRegistry,
    createTenantConnectionManager: () => ({}),
    createTenantDatabaseProvider: ({ modelRegistry }) => ({
      getTenantModels(rec) {
        assert.equal(rec, tenantRecord);
        const modelList = modelRegistry.getModels(rec);
        return Object.fromEntries(modelList.map(({ name }) => [name, models[name]]));
      },
      stopAcceptingNewConnections() {},
      closeAll() {},
    }),
    createRoleRepository: args => {
      assert.equal(args.tenantId, tenantIdOverride);
      assert.equal(args.Role, models.Role);
      return { findById: assert.fail, findByKey: assert.fail, findAll: assert.fail,
        create: assert.fail, update: assert.fail, delete: assert.fail };
    },
    createPermissionRepository: args => {
      assert.equal(args.tenantId, tenantIdOverride);
      assert.equal(args.Permission, models.Permission);
      return { findByKey: assert.fail, findByResourceAndAction: assert.fail,
        findAll: assert.fail, findByIds: assert.fail };
    },
    createRolePermissionRepository: args => {
      assert.equal(args.tenantId, tenantIdOverride);
      assert.equal(args.RolePermission, models.RolePermission);
      assert.equal(args.Role, models.Role);
      assert.equal(args.Permission, models.Permission);
      return { findPermissionsByRoleId: assert.fail, assignPermissions: assert.fail,
        removePermission: assert.fail };
    },
    createMembershipRepository: args => {
      assert.equal(args.tenantId, tenantIdOverride);
      assert.equal(args.Membership, models.Membership);
      return { findByUserAndTenant: assert.fail, findMembersByTenant: assert.fail,
        updateRole: assert.fail };
    },
  };
  return { database, master, models };
}

test.beforeEach(() => {
  appRuntime.reset();
});

test.after(() => {
  appRuntime.reset();
});

test('createApplicationContainer exposes frozen permissionService and roleService', async () => {
  const { database } = makeDatabasePackage();
  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017/db',
    databasePackage: database,
    servicesModule: {
      createServices(repositories) {
        assert.ok(repositories.rbacRepositoryProvider);
        return {
          tenantService: { async getActiveTenant() { return record; } },
          permissionService: { evaluate: async () => ({ allowed: true }) },
          roleService: { list: async () => ({ ok: true, data: [] }) },
        };
      },
    },
    authConfig: undefined,
  });

  assert.equal(Object.isFrozen(container), true);
  assert.deepEqual(Object.keys(container).sort(), ['getTenantModels', 'initializeTenantRbac', 'permissionService', 'roleService', 'tenantService']);
  assert.equal(typeof container.permissionService.evaluate, 'function');
  assert.equal(typeof container.roleService.list, 'function');

  const result = await container.permissionService.evaluate({
    principal: { userId: 'u', tenantId, role: 'manager' },
    resource: 'projects', action: 'create',
  });
  assert.deepEqual(result, { allowed: true });
});

test('createApplicationContainer rejects database package missing RBAC factories', async () => {
  const { database } = makeDatabasePackage();
  delete database.createRoleRepository;

  await assert.rejects(async () => await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017/db',
    databasePackage: database,
    servicesModule: {
      createServices() { return { tenantService: {} }; },
    },
    authConfig: undefined,
  }), (error) => {
    assert.equal(error.code, 'SERVICE_CONFIGURATION_ERROR');
    assert.equal(error.statusCode, 500);
    return true;
  });
});

test('rbac repository provider resolves exclusively from verified tenant id', async () => {
  const { database, master } = makeDatabasePackage();
  const resolvedTenantIds = [];

  const provider = database.createTenantDatabaseProvider({
    connectionManager: {},
    modelRegistry: { getModels: () => ({ Membership: {}, Role: {}, Permission: {}, RolePermission: {} }) },
  });

  // Use createRbacRepositoryProvider directly
  const { createRbacRepositoryProvider } = require('../src/modules/rbac/repositories');
  const rbacProvider = createRbacRepositoryProvider({
    database,
    master: {
      tenantRepository: {
        findById: ({ tenantId: tid }) => {
          resolvedTenantIds.push(tid);
          return tid === tenantId ? record : null;
        },
      },
    },
    provider: {
      getTenantModels: (rec) => {
        assert.equal(rec, record);
        return { Membership: {}, Role: {}, Permission: {}, RolePermission: {} };
      },
    },
    masterName: 'registry',
  });

  await assert.rejects(rbacProvider({ tenantId: 'other-tenant' }), { code: 'TENANT_SCOPE_VIOLATION' });
  assert.deepEqual(resolvedTenantIds, ['other-tenant']);

  // Provide factory for the real tenant so it can proceed
  database.createRoleRepository = args => ({ findById: assert.fail, findByKey: assert.fail,
    findAll: assert.fail, create: assert.fail, update: assert.fail, delete: assert.fail });
  database.createPermissionRepository = args => ({ findByKey: assert.fail,
    findByResourceAndAction: assert.fail, findAll: assert.fail, findByIds: assert.fail });
  database.createRolePermissionRepository = args => ({ findPermissionsByRoleId: assert.fail,
    assignPermissions: assert.fail, removePermission: assert.fail });
  database.createMembershipRepository = args => ({ findByUserAndTenant: assert.fail,
    findMembersByTenant: assert.fail, updateRole: assert.fail });

  const repos = await rbacProvider({ tenantId });
  assert.deepEqual(resolvedTenantIds, ['other-tenant', tenantId]);
  assert.ok(repos.roleRepository);
  assert.ok(repos.permissionRepository);
  assert.ok(repos.rolePermissionRepository);
  assert.ok(repos.membershipRepository);
});

test('rbac repository provider rejects cross-tenant scope on bound calls', async () => {
  const { database } = makeDatabasePackage();
  const { createRbacRepositoryProvider } = require('../src/modules/rbac/repositories');

  database.createRoleRepository = args => ({ findById: assert.fail, findByKey: assert.fail,
    findAll: assert.fail, create: assert.fail, update: assert.fail, delete: assert.fail });
  database.createPermissionRepository = args => ({ findByKey: assert.fail,
    findByResourceAndAction: assert.fail, findAll: assert.fail, findByIds: assert.fail });
  database.createRolePermissionRepository = args => ({ findPermissionsByRoleId: assert.fail,
    assignPermissions: assert.fail, removePermission: assert.fail });
  database.createMembershipRepository = args => ({ findByUserAndTenant: assert.fail,
    findMembersByTenant: assert.fail, updateRole: assert.fail });

  const rbacProvider = createRbacRepositoryProvider({
    database,
    master: {
      tenantRepository: {
        findById: ({ tenantId: tid }) => tid === tenantId ? record : null,
      },
    },
    provider: {
      getTenantModels: (rec) => {
        assert.equal(rec, record);
        return { Membership: {}, Role: {}, Permission: {}, RolePermission: {} };
      },
    },
    masterName: 'registry',
  });

  const repos = await rbacProvider({ tenantId });
  await assert.rejects(repos.roleRepository.findAll({ tenantId: 'globex' }), { code: 'TENANT_SCOPE_VIOLATION' });
  await assert.rejects(repos.membershipRepository.findByUserAndTenant({ tenantId: 'globex', userId: 'u' }),
    { code: 'TENANT_SCOPE_VIOLATION' });
});

// --- initializeTenantRbac ---

test('initializeTenantRbac is exposed on the provider function', async () => {
  const { database, models } = makeDatabasePackage();
  const { createRbacRepositoryProvider } = require('../src/modules/rbac/repositories');

  const rbacProvider = createRbacRepositoryProvider({
    database,
    master: {
      tenantRepository: {
        findById: ({ tenantId: tid }) => tid === tenantId ? record : null,
      },
    },
    provider: {
      getTenantModels: () => ({ Membership: models.Membership, Role: models.Role, Permission: models.Permission, RolePermission: models.RolePermission }),
    },
    masterName: 'registry',
  });

  assert.equal(typeof rbacProvider.initializeTenantRbac, 'function');
  const repos = await rbacProvider({ tenantId });
  assert.equal(typeof repos, 'object');
  assert.ok(repos.roleRepository);
  assert.ok(repos.permissionRepository);
  assert.ok(repos.rolePermissionRepository);
  assert.ok(repos.membershipRepository);
});

test('initializeTenantRbac rejects invalid tenant ID', async () => {
  const { database } = makeDatabasePackage();
  const { createRbacRepositoryProvider } = require('../src/modules/rbac/repositories');

  database.initializeTenantRbac = assert.fail;

  const rbacProvider = createRbacRepositoryProvider({
    database,
    master: {
      tenantRepository: { findById: ({ tenantId: tid }) => tid === tenantId ? record : null },
    },
    provider: { getTenantModels: assert.fail },
    masterName: 'registry',
  });

  await assert.rejects(rbacProvider.initializeTenantRbac({ tenantId: 'not-a-hex-id' }), { code: 'TENANT_SCOPE_VIOLATION' });
  await assert.rejects(rbacProvider.initializeTenantRbac({}), { code: 'TENANT_SCOPE_VIOLATION' });
});

test('initializeTenantRbac rejects inactive or nonexistent tenant', async () => {
  const { database } = makeDatabasePackage();
  const { createRbacRepositoryProvider } = require('../src/modules/rbac/repositories');

  database.initializeTenantRbac = assert.fail;

  const rbacProvider = createRbacRepositoryProvider({
    database,
    master: {
      tenantRepository: {
        findById: ({ tenantId: tid }) => tid === 'tenant-inactive-001' ? { ...record, status: 'suspended' } : null,
      },
    },
    provider: { getTenantModels: assert.fail },
    masterName: 'registry',
  });

  await assert.rejects(rbacProvider.initializeTenantRbac({ tenantId: 'tenant-inactive-001' }), { code: 'TENANT_SCOPE_VIOLATION' });
  await assert.rejects(rbacProvider.initializeTenantRbac({ tenantId: 'tenant-missing-001' }), { code: 'TENANT_SCOPE_VIOLATION' });
});

test('initializeTenantRbac calls database seed with resolved tenant and models', async () => {
  const { database } = makeDatabasePackage();
  let seedInput = null;

  database.initializeTenantRbac = async (input) => {
    seedInput = input;
    return { ok: true, data: { permissions: 20, roles: 5, associations: 20, createdPermissions: 20, createdRoles: 5, createdAssociations: 20 } };
  };

  const { createRbacRepositoryProvider } = require('../src/modules/rbac/repositories');
  const rbacProvider = createRbacRepositoryProvider({
    database,
    master: {
      tenantRepository: {
        findById: ({ tenantId: tid }) => tid === tenantId ? record : null,
      },
    },
    provider: {
      getTenantModels: (rec) => {
        assert.equal(rec, record);
        return { Membership: {}, Role: {}, Permission: {}, RolePermission: {} };
      },
    },
    masterName: 'registry',
  });

  const result = await rbacProvider.initializeTenantRbac({ tenantId });
  assert.equal(result.ok, true);
  assert.equal(seedInput.tenantId, tenantId);
  const modelKeys = Object.keys(seedInput).filter(k => k !== 'tenantId').sort().join(',');
  assert.equal(modelKeys, 'Membership,Permission,Role,RolePermission');
});

// --- container exposes initializeTenantRbac ---

test('createApplicationContainer exposes initializeTenantRbac when RBAC factories are present', async () => {
  const { database } = makeDatabasePackage();
  let initializeCalled = false;

  database.initializeTenantRbac = async () => {
    initializeCalled = true;
    return { ok: true, data: { permissions: 20, roles: 5, associations: 20, createdPermissions: 0, createdRoles: 0, createdAssociations: 0 } };
  };

  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017/db',
    databasePackage: database,
    servicesModule: {
      createServices(repositories) {
        assert.ok(repositories.rbacRepositoryProvider);
        assert.equal(typeof repositories.rbacRepositoryProvider.initializeTenantRbac, 'function');
        return {
          tenantService: { async getActiveTenant() { return record; } },
          permissionService: { evaluate: async () => ({ allowed: true }) },
          roleService: { list: async () => ({ ok: true, data: [] }) },
          initializeTenantRbac: repositories.rbacRepositoryProvider.initializeTenantRbac,
        };
      },
    },
    authConfig: undefined,
  });

  assert.equal(Object.keys(container).sort().includes('initializeTenantRbac'), true);
  assert.equal(typeof container.initializeTenantRbac, 'function');

  await container.initializeTenantRbac({ tenantId });
  assert.equal(initializeCalled, true);
});

