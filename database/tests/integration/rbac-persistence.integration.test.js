'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const database = require('../../src');
const { createRojinRbacProvider } = require('../../../backend/src/modules/rbac/rojin-storage-adapter');

const uri = process.env.TENANTOS_TEST_MONGODB_RS_URI;

const expectedUri =
  'mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true';

const expectedPolicy = {
  owner: [
    'users.read', 'users.invite', 'users.update', 'users.remove',
    'roles.read', 'roles.create', 'roles.update', 'roles.delete',
    'roles.assign',
    'projects.read', 'projects.create', 'projects.update',
    'projects.delete',
    'branding.read', 'branding.update',
    'billing.read', 'billing.update',
    'audit_logs.read',
    'tenant_settings.read', 'tenant_settings.update',
  ],
  manager: [
    'users.read',
    'roles.read',
    'projects.read',
    'projects.create',
    'projects.update',
    'tenant_settings.read',
  ],
  viewer: [
    'users.read',
    'roles.read',
    'projects.read',
    'tenant_settings.read',
  ],
  member: [],
};

expectedPolicy.admin = [...expectedPolicy.owner];

function unwrap(result) {
  assert.equal(result.ok, true);
  assert.ok(Object.hasOwn(result, 'data'));

  return result.data;
}

test(
  'tenant-local RBAC persistence and concurrency protection',
  {
    skip: uri !== expectedUri,
    timeout: 120000,
  },
  async () => {
    const suffix = randomUUID().replace(/-/g, '');

    const masterName = 'tenantos_rbac_m_' + suffix;
    const acmeName = 'tenantos_rbac_a_' + suffix;
    const globexName = 'tenantos_rbac_g_' + suffix;

    const names = [masterName, acmeName, globexName];

    const master = await database.connectMasterDatabase({
      uri,
      dbName: masterName,
    });

    const client = master.getClient();

    const registry =
      database.createTenantAuthModelRegistry();

    const tenants = client.db(masterName).collection('tenants');
    const modelsByTenant = new Map();

    async function createFencedRepos(tenant) {
      const provider = createRojinRbacProvider({
        master: {
          tenantRepository: {
            async findById({ tenantId }) {
              const row = await tenants.findOne({ _id: new mongoose.Types.ObjectId(tenantId) });
              if (!row) return null;
              return { id: String(row._id), status: row.status, _internal: row._internal };
            },
          },
        },
        masterName,
        masterConnection: master,
        provider: {
          async getTenantModels(record) {
            return modelsByTenant.get(record.id);
          },
        },
        createRbacStorage: database.createRbacStorage,
      });
      return provider({ tenantId: tenant.tenantId });
    }

    async function makeTenant(name, slug) {
      const id = new mongoose.Types.ObjectId();
      const tenantId = String(id);

      await tenants.insertOne({
        _id: id,
        slug,
        name: slug,
        status: 'active',
        _internal: {
          database: name,
        },
      });

      const connection = master.useDb(name, {
        useCache: true,
      });

      const models = registry.getModels(connection);
      modelsByTenant.set(tenantId, models);

      const scope = { tenantId };

      const roles = database.createRoleRepository({
        ...scope,
        Role: models.Role,
      });

      const permissions = database.createPermissionRepository({
        ...scope,
        Permission: models.Permission,
      });

      const grants = database.createRolePermissionRepository({
        ...scope,
        Role: models.Role,
        Permission: models.Permission,
        RolePermission: models.RolePermission,
      });

      const memberships = database.createMembershipRepository({
        ...scope,
        Membership: models.Membership,
      });

      return {
        id,
        tenantId,
        models,
        db: client.db(name),
        scope,

        roles,
        permissions,
        grants,
        memberships,

        initialize: () => database.initializeTenantRbac({
          ...scope,
          ...models,
        }),
      };
    }

    async function createRole(tenant, key) {
      return unwrap(
        await tenant.roles.create({
          ...tenant.scope,
          key,
          name: 'Custom ' + key,
          description: 'Integration test role',
        })
      );
    }

    async function findRole(tenant, key) {
      return unwrap(
        await tenant.roles.findByKey({
          ...tenant.scope,
          key,
        })
      );
    }

    async function insertMember(
      tenant,
      userId,
      role = 'member',
      status = 'active'
    ) {
      await tenant.db.collection('memberships').insertOne({
        userId,
        role,
        status,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    async function verifyCatalogue(tenant) {
      const roles = unwrap(
        await tenant.roles.findAll(tenant.scope)
      );

      const permissions = unwrap(
        await tenant.permissions.findAll(tenant.scope)
      );

      assert.equal(roles.length, 5);
      assert.equal(permissions.length, 20);

      assert.deepEqual(
        permissions.map(row => row.key).sort(),
        [...expectedPolicy.owner].sort()
      );

      const keyById = new Map(
        permissions.map(row => [String(row._id), row.key])
      );

      for (const role of roles) {
        assert.equal(role.isSystem, true);
        assert.equal(role.isActive, true);

        const associations = unwrap(
          await tenant.grants.findPermissionsByRoleId({
            ...tenant.scope,
            roleId: String(role._id),
          })
        );

        const actual = associations.map(
          row => keyById.get(String(row.permissionId))
        );

        assert.deepEqual(
          actual.sort(),
          [...expectedPolicy[role.key]].sort()
        );
      }

      assert.equal(
        await tenant.db.collection('rolepermissions')
          .countDocuments(),
        50
      );
    }

    try {
      const acme = await makeTenant(acmeName, 'acme');
      const globex = await makeTenant(globexName, 'globex');

      // Preserve existing membership role strings.

      await insertMember(acme, 'owner-one', 'owner');
      await insertMember(acme, 'user-one');
      await insertMember(acme, 'legacy-user', 'legacy_editor');

      await insertMember(globex, 'user-one');

      await acme.initialize();

      await Promise.all([
        globex.initialize(),
        globex.initialize(),
      ]);

      const acmeFenced = await createFencedRepos(acme);

      await verifyCatalogue(acme);
      await verifyCatalogue(globex);

      console.log('PASS: exact approved role and permission matrix');
      console.log('PASS: concurrent tenant-local seeding');

      const originalRoles =
        await acme.db.collection('roles')
          .find().sort({ key: 1 }).toArray();

      const originalPermissions =
        await acme.db.collection('permissions')
          .find().sort({ key: 1 }).toArray();

      await acme.initialize();
      await acme.initialize();

      assert.deepEqual(
        await acme.db.collection('roles')
          .find().sort({ key: 1 }).toArray(),
        originalRoles
      );

      assert.deepEqual(
        await acme.db.collection('permissions')
          .find().sort({ key: 1 }).toArray(),
        originalPermissions
      );

      await verifyCatalogue(acme);

      console.log('PASS: repeated seeding preserves records and revisions');

      const legacy = await acme.memberships.findByUserId({
        ...acme.scope,
        userId: 'legacy-user',
      });

      assert.equal(legacy.role, 'legacy_editor');

      console.log('PASS: existing membership strings are preserved');

      // Real unique indexes.

      const roleIndexes =
        await acme.db.collection('roles')
          .listIndexes().toArray();

      const permissionIndexes =
        await acme.db.collection('permissions')
          .listIndexes().toArray();

      const grantIndexes =
        await acme.db.collection('rolepermissions')
          .listIndexes().toArray();

      assert.ok(roleIndexes.some(index =>
        index.name === 'rbac_role_key_unique' &&
        index.unique === true
      ));

      assert.ok(permissionIndexes.some(index =>
        index.name === 'rbac_permission_key_unique' &&
        index.unique === true
      ));

      assert.ok(permissionIndexes.some(index =>
        index.name === 'rbac_permission_resource_action_unique' &&
        index.unique === true
      ));

      assert.ok(grantIndexes.some(index =>
        index.name === 'rbac_role_permission_unique' &&
        index.unique === true
      ));

      const existingGrant =
        await acme.db.collection('rolepermissions').findOne();

      const { _id: ignoredId, ...duplicateGrant } = existingGrant;

      await assert.rejects(
        acme.db.collection('rolepermissions')
          .insertOne(duplicateGrant),
        { code: 11000 }
      );

      console.log('PASS: MongoDB enforces unique RBAC associations');

      // Custom roles and optimistic concurrency.

      const fenceBeforeCreate =
        (await tenants.findOne({ _id: acme.id }))._rbacWriteFence;

      assert.match(
        fenceBeforeCreate,
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
      );

      const editor = await createRole(acme, 'editor');
      const roleId = String(editor._id);

      const fenceAfterCreate =
        (await tenants.findOne({ _id: acme.id }))._rbacWriteFence;

      assert.match(
        fenceAfterCreate,
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
      );
      assert.notEqual(fenceAfterCreate, fenceBeforeCreate);

      assert.equal(editor.revision, 0);
      assert.equal(editor.isSystem, false);

      await assert.rejects(
        createRole(acme, 'editor'),
        { code: 'DUPLICATE_RECORD' }
      );

      const updates = await Promise.allSettled([
        acme.roles.update({
          ...acme.scope,
          roleId,
          expectedRevision: 0,
          name: 'Editor A',
        }),
        acme.roles.update({
          ...acme.scope,
          roleId,
          expectedRevision: 0,
          name: 'Editor B',
        }),
      ]);

      assert.equal(
        updates.filter(row => row.status === 'fulfilled').length,
        1
      );

      assert.equal(
        updates.filter(row =>
          row.status === 'rejected' &&
          row.reason.code === 'ROLE_REVISION_CONFLICT'
        ).length,
        1
      );

      assert.equal((await findRole(acme, 'editor')).revision, 1);

      const fenceAfterUpdate =
        (await tenants.findOne({ _id: acme.id }))._rbacWriteFence;

      assert.notEqual(fenceAfterUpdate, fenceAfterCreate);

      console.log('PASS: duplicate custom roles rejected');
      console.log('PASS: exactly one concurrent role update wins');
      console.log('PASS: write fence token advances on successful writes');

      const permission = unwrap(
        await acme.permissions.findByKey({
          ...acme.scope,
          key: 'projects.read',
        })
      );

      const secondPermission = unwrap(
        await acme.permissions.findByKey({
          ...acme.scope,
          key: 'projects.update',
        })
      );

      const permissionId = String(permission._id);
      const secondPermissionId = String(secondPermission._id);

      const firstAssignment = unwrap(
        await acme.grants.assignPermissions({
          ...acme.scope,
          roleId,
          permissionIds: [permissionId],
          expectedRevision: 1,
        })
      );

      assert.equal(firstAssignment.revision, 2);

      const repeatedAssignment = unwrap(
        await acme.grants.assignPermissions({
          ...acme.scope,
          roleId,
          permissionIds: [permissionId],
          expectedRevision: 2,
        })
      );

      assert.equal(repeatedAssignment.revision, 2);

      await assert.rejects(
        acme.grants.assignPermissions({
          ...acme.scope,
          roleId,
          permissionIds: [permissionId],
          expectedRevision: 1,
        }),
        { code: 'ROLE_REVISION_CONFLICT' }
      );

      const additive = unwrap(
        await acme.grants.assignPermissions({
          ...acme.scope,
          roleId,
          permissionIds: [secondPermissionId],
          expectedRevision: 2,
        })
      );

      assert.equal(additive.revision, 3);

      assert.equal(
        unwrap(await acme.grants.findPermissionsByRoleId({
          ...acme.scope,
          roleId,
        })).length,
        2
      );

      const removed = unwrap(
        await acme.grants.removePermission({
          ...acme.scope,
          roleId,
          permissionId: secondPermissionId,
          expectedRevision: 3,
        })
      );

      assert.equal(removed.revision, 4);

      console.log('PASS: additive permission assignment');
      console.log('PASS: duplicate assignment does not increment revision');
      console.log('PASS: stale permission mutation rejected');
      console.log('PASS: permission removal is atomic');

      // Tenant isolation.

      const foreignPermission = unwrap(
        await globex.permissions.findByKey({
          ...globex.scope,
          key: 'projects.read',
        })
      );

      assert.notEqual(
        String(foreignPermission._id),
        permissionId
      );

      await assert.rejects(
        acme.grants.assignPermissions({
          ...acme.scope,
          roleId,
          permissionIds: [String(foreignPermission._id)],
          expectedRevision: 4,
        }),
        { code: 'PERMISSION_NOT_FOUND' }
      );

      await assert.rejects(
        acme.roles.findAll(globex.scope),
        { code: 'TENANT_SCOPE_VIOLATION' }
      );

      assert.equal(
        unwrap(await globex.roles.findById({
          ...globex.scope,
          roleId,
        })),
        null
      );

      console.log('PASS: cross-tenant permission IDs rejected');
      console.log('PASS: cross-tenant role IDs isolated');
      console.log('PASS: mismatched tenant scope rejected');

      // Every system role is protected.

      for (const key of Object.keys(expectedPolicy)) {
        const systemRole = await findRole(acme, key);

        await assert.rejects(
          acme.roles.delete({
            ...acme.scope,
            roleId: String(systemRole._id),
            expectedRevision: systemRole.revision,
          }),
          { code: 'ROLE_PROTECTED' }
        );

        await assert.rejects(
          acme.roles.update({
            ...acme.scope,
            roleId: String(systemRole._id),
            expectedRevision: systemRole.revision,
            name: 'Changed system role',
          }),
          { code: 'ROLE_PROTECTED' }
        );
      }

      console.log('PASS: all five system role definitions protected');

      // Membership compatibility and role assignment.

      const assigned = unwrap(
        await acmeFenced.membershipRepository.updateRole({
          ...acme.scope,
          userId: 'user-one',
          roleKey: 'editor',
          expectedRole: 'member',
        })
      );

      assert.equal(assigned.role, 'editor');

      await assert.rejects(
        acmeFenced.membershipRepository.updateRole({
          ...acme.scope,
          userId: 'user-one',
          roleKey: 'viewer',
          expectedRole: 'member',
        }),
        { code: 'MEMBERSHIP_ROLE_CONFLICT' }
      );

      await assert.rejects(
        acmeFenced.membershipRepository.updateRole({
          ...acme.scope,
          userId: 'owner-one',
          roleKey: 'admin',
          expectedRole: 'owner',
        }),
        { code: 'ROLE_PROTECTED' }
      );

      await assert.rejects(
        acmeFenced.membershipRepository.updateRole({
          ...acme.scope,
          userId: 'user-one',
          roleKey: 'owner',
          expectedRole: 'editor',
        }),
        { code: 'ROLE_PROTECTED' }
      );

      await assert.rejects(
        acme.roles.delete({
          ...acme.scope,
          roleId,
          expectedRevision: 4,
        }),
        { code: 'ROLE_IN_USE' }
      );

      assert.equal(
        unwrap(await globex.memberships.findByUserAndTenant({
          ...globex.scope,
          userId: 'user-one',
        })).role,
        'member'
      );

      console.log('PASS: membership role assignment uses compare-and-set');
      console.log('PASS: ordinary operations cannot demote the Owner');
      console.log('PASS: ordinary operations cannot assign Owner');
      console.log('PASS: assigned custom role cannot be deleted');
      console.log('PASS: another tenant membership remains unchanged');

      await acmeFenced.membershipRepository.updateRole({
        ...acme.scope,
        userId: 'user-one',
        roleKey: 'member',
        expectedRole: 'editor',
      });

      // Suspended members also prevent role deletion.

      await insertMember(
        acme,
        'suspended-user',
        'editor',
        'suspended'
      );

      await assert.rejects(
        acme.roles.delete({
          ...acme.scope,
          roleId,
          expectedRevision: 4,
        }),
        { code: 'ROLE_IN_USE' }
      );

      console.log('PASS: suspended membership references protect roles');

      // Remove only the disposable fixture membership.

      await acme.db.collection('memberships').deleteOne({
        userId: 'suspended-user',
      });

      const deleted = unwrap(
        await acme.roles.delete({
          ...acme.scope,
          roleId,
          expectedRevision: 4,
        })
      );

      assert.equal(deleted.isActive, false);
      assert.ok(deleted.deletedAt);
      assert.equal(deleted.revision, 5);

      await assert.rejects(
        createRole(acme, 'editor'),
        { code: 'DUPLICATE_RECORD' }
      );

      await assert.rejects(
        acmeFenced.membershipRepository.updateRole({
          ...acme.scope,
          userId: 'user-one',
          roleKey: 'editor',
          expectedRole: 'member',
        }),
        { code: 'ROLE_NOT_FOUND' }
      );

      console.log('PASS: logical deletion retains reserved role key');
      console.log('PASS: deleted roles cannot be assigned');

      // Actual concurrent deletion and assignment.

      const raceRole = await createRole(acme, 'race_role');

      const race = await Promise.allSettled([
        acme.roles.delete({
          ...acme.scope,
          roleId: String(raceRole._id),
          expectedRevision: 0,
        }),
        acmeFenced.membershipRepository.updateRole({
          ...acme.scope,
          userId: 'user-one',
          roleKey: 'race_role',
          expectedRole: 'member',
        }),
      ]);

      assert.equal(
        race.filter(row => row.status === 'fulfilled').length,
        1
      );

      const finalRole = await acme.db.collection('roles').findOne({
        key: 'race_role',
      });

      const finalMember =
        await acme.db.collection('memberships').findOne({
          userId: 'user-one',
        });

      if (finalRole.isActive) {
        assert.equal(finalMember.role, 'race_role');
        assert.equal(race[0].reason.code, 'ROLE_IN_USE');
      } else {
        assert.equal(finalMember.role, 'member');
        assert.equal(race[1].reason.code, 'ROLE_NOT_FOUND');
      }

      console.log('PASS: concurrent deletion and assignment cannot create dangling role references');

      // A changed tenant binding must reject writes without advancing the fence.

      await tenants.updateOne(
        { _id: acme.id },
        { $set: { '_internal.database': globexName } }
      );

      const fenceBeforeBindingGuard =
        (await tenants.findOne({ _id: acme.id }))._rbacWriteFence;

      await assert.rejects(
        createRole(acme, 'blocked_binding_role'),
        { code: 'TENANT_SCOPE_VIOLATION' }
      );

      assert.equal(
        (await tenants.findOne({ _id: acme.id }))._rbacWriteFence,
        fenceBeforeBindingGuard
      );
      assert.equal(
        await acme.db.collection('roles').countDocuments({
          key: 'blocked_binding_role',
        }),
        0
      );
      assert.equal(
        await globex.db.collection('roles').countDocuments({
          key: 'blocked_binding_role',
        }),
        0
      );

      await tenants.updateOne(
        { _id: acme.id },
        { $set: { '_internal.database': acmeName } }
      );

      console.log('PASS: changed tenant binding cannot perform RBAC writes');

      // Suspension must prevent RBAC mutations and leave the fence unchanged.

      await tenants.updateOne(
        { _id: acme.id },
        { $set: { status: 'suspended' } }
      );

      const fenceBeforeSuspendedWrite =
        (await tenants.findOne({ _id: acme.id }))._rbacWriteFence;

      await assert.rejects(
        createRole(acme, 'blocked_role'),
        { code: 'TENANT_SCOPE_VIOLATION' }
      );

      assert.equal(
        (await tenants.findOne({ _id: acme.id }))._rbacWriteFence,
        fenceBeforeSuspendedWrite
      );

      assert.equal(
        await acme.db.collection('roles').countDocuments({
          key: 'blocked_role',
        }),
        0
      );

      await verifyCatalogue(globex);

      console.log('PASS: suspended tenant cannot perform RBAC writes');
      console.log('PASS: another active tenant remains independent');

      assert.equal(
        (await acme.db.collection('memberships').findOne({
          userId: 'owner-one',
        })).role,
        'owner'
      );

      console.log('PASS: original Owner membership is preserved');
      console.log('PASS: repository factories work through the canonical master connection');
    } finally {
      try {
        for (const name of names) {
          await client.db(name).dropDatabase();
        }
      } finally {
        await database.closeMasterDatabase();
      }
    }
  }
);
