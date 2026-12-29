'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const database = require('../../src');

const uri = process.env.TENANTOS_TEST_MONGODB_RS_URI;

const TEST_URI =
  'mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true';

function unwrap(result) {
  assert.equal(result?.ok, true);
  return result.data;
}

test(
  'RBAC security, membership integrity and concurrent mutations',
  {
    skip: !uri,
    timeout: 120000,
  },
  async (t) => {
    assert.equal(
      uri,
      TEST_URI,
      'Only the dedicated local replica set is permitted'
    );

    const suffix = randomUUID()
      .replace(/-/g, '');

    const masterName = `tenantos_rbac_m_${suffix}`;
    const acmeName = `tenantos_rbac_a_${suffix}`;
    const globexName = `tenantos_rbac_b_${suffix}`;

    const names = [
      masterName,
      acmeName,
      globexName,
    ];

    const master = await database.connectMasterDatabase({
      uri,
      dbName: masterName,
    });

    const client = master.getClient();

    const registry =
      database.createTenantAuthModelRegistry();

    const tenants =
      client.db(masterName).collection('tenants');

    async function createTenant(name, slug) {
      const id = new mongoose.Types.ObjectId();
      const tenantId = String(id);
      const scope = { tenantId };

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

      await database.initializeTenantRbac({
        ...scope,
        ...models,
      });

      return {
        scope,
        tenantId,
        db: client.db(name),

        roles: database.createRoleRepository({
          ...scope,
          Role: models.Role,
        }),

        permissions:
          database.createPermissionRepository({
            ...scope,
            Permission: models.Permission,
          }),

        grants:
          database.createRolePermissionRepository({
            ...scope,
            Role: models.Role,
            Permission: models.Permission,
            RolePermission: models.RolePermission,
          }),

        memberships:
          database.createMembershipRepository({
            ...scope,
            Membership: models.Membership,
          }),
      };
    }

    async function createRole(tenant, key) {
      unwrap(await tenant.roles.create({
        ...tenant.scope,
        key,
        name: `Test ${key}`,
        description: 'Day 3 security regression',
      }));

      const row = await tenant.db
        .collection('roles')
        .findOne({ key });

      assert.ok(row);

      return String(row._id);
    }

    async function permissionId(tenant, key) {
      const row = await tenant.db
        .collection('permissions')
        .findOne({ key });

      assert.ok(row);

      return String(row._id);
    }

    async function readRole(tenant, key) {
      return unwrap(await tenant.roles.findByKey({
        ...tenant.scope,
        key,
      }));
    }

    try {
      const acme = await createTenant(
        acmeName,
        'acme-security'
      );

      const globex = await createTenant(
        globexName,
        'globex-security'
      );

      await t.test(
        'Concurrent permission assignments cannot overwrite a newer revision',
        async () => {
          const roleId = await createRole(
            acme,
            'concurrent'
          );

          const ids = [
            await permissionId(acme, 'users.read'),
            await permissionId(acme, 'projects.read'),
          ];

          const results = await Promise.allSettled(
            ids.map(id =>
              acme.grants.assignPermissions({
                ...acme.scope,
                roleId,
                permissionIds: [id],
                expectedRevision: 0,
              })
            )
          );

          assert.equal(
            results.filter(
              row => row.status === 'fulfilled'
            ).length,
            1
          );

          const rejected = results.find(
            row => row.status === 'rejected'
          );

          assert.equal(
            rejected.reason.code,
            'ROLE_REVISION_CONFLICT'
          );

          const winner = results.findIndex(
            row => row.status === 'fulfilled'
          );

          const associations = unwrap(
            await acme.grants.findPermissionsByRoleId({
              ...acme.scope,
              roleId,
            })
          );

          assert.deepEqual(
            associations.map(row => row.permissionId),
            [ids[winner]]
          );

          assert.equal(
            (await readRole(acme, 'concurrent')).revision,
            1
          );

          const unchanged = unwrap(
            await acme.grants.removePermission({
              ...acme.scope,
              roleId,
              permissionId: ids[1 - winner],
              expectedRevision: 1,
            })
          );

          assert.equal(unchanged.revision, 1);
        }
      );

      await t.test(
        'Concurrent membership creation and role deletion cannot leave dangling references',
        async () => {
          for (let i = 0; i < 3; i++) {
            const key = `race${i}`;
            const userId = `race-user-${i}`;

            const roleId = await createRole(acme, key);

            const [creation, deletion] =
              await Promise.allSettled([
                acme.memberships.create({
                  ...acme.scope,
                  userId,
                  role: key,
                }),

                acme.roles.delete({
                  ...acme.scope,
                  roleId,
                  expectedRevision: 0,
                }),
              ]);

            const role = await readRole(acme, key);

            const member =
              await acme.memberships.findByUserId({
                ...acme.scope,
                userId,
              });

            if (creation.status === 'fulfilled') {
              assert.equal(deletion.status, 'rejected');

              assert.equal(
                deletion.reason.code,
                'ROLE_IN_USE'
              );

              assert.equal(role.isActive, true);
              assert.equal(member.role, key);
            } else {
              assert.equal(deletion.status, 'fulfilled');

              assert.equal(
                creation.reason.code,
                'ROLE_NOT_FOUND'
              );

              assert.equal(role.isActive, false);
              assert.equal(member, null);
            }
          }
        }
      );

      await t.test(
        'Missing and deleted roles cannot receive new memberships',
        async () => {
          await assert.rejects(
            acme.memberships.create({
              ...acme.scope,
              userId: 'missing-role-user',
              role: 'nonexistent',
            }),
            { code: 'ROLE_NOT_FOUND' }
          );

          const roleId = await createRole(
            acme,
            'retired'
          );

          unwrap(await acme.roles.delete({
            ...acme.scope,
            roleId,
            expectedRevision: 0,
          }));

          await assert.rejects(
            acme.memberships.create({
              ...acme.scope,
              userId: 'deleted-role-user',
              role: 'retired',
            }),
            { code: 'ROLE_NOT_FOUND' }
          );

          for (const userId of [
            'missing-role-user',
            'deleted-role-user',
          ]) {
            assert.equal(
              await acme.memberships.findByUserId({
                ...acme.scope,
                userId,
              }),
              null
            );
          }
        }
      );

      await t.test(
        'Custom-role provisioning retries preserve exactly one membership',
        async () => {
          const roleId = await createRole(
            acme,
            'provisioned'
          );

          const request = {
            ...acme.scope,
            userId: 'provisioned-user',
            role: 'provisioned',
          };

          const first =
            await acme.memberships.createForProvisioning(
              request
            );

          const retry =
            await acme.memberships.createForProvisioning(
              request
            );

          assert.deepEqual(first, retry);

          assert.equal(
            await acme.db
              .collection('memberships')
              .countDocuments({
                userId: request.userId,
              }),
            1
          );

          await assert.rejects(
            acme.memberships.create(request),
            { code: 'DUPLICATE' }
          );

          await assert.rejects(
            acme.roles.delete({
              ...acme.scope,
              roleId,
              expectedRevision: 0,
            }),
            { code: 'ROLE_IN_USE' }
          );
        }
      );

      await t.test(
        'Identical custom role keys remain isolated between tenants',
        async () => {
          const acmeRoleId = await createRole(
            acme,
            'sharedrole'
          );

          const globexRoleId = await createRole(
            globex,
            'sharedrole'
          );

          assert.notEqual(acmeRoleId, globexRoleId);

          const acmePermissionId =
            await permissionId(acme, 'users.read');

          unwrap(await acme.grants.assignPermissions({
            ...acme.scope,
            roleId: acmeRoleId,
            permissionIds: [acmePermissionId],
            expectedRevision: 0,
          }));

          assert.deepEqual(
            unwrap(
              await globex.grants.findPermissionsByRoleId({
                ...globex.scope,
                roleId: globexRoleId,
              })
            ),
            []
          );

          assert.equal(
            (await readRole(globex, 'sharedrole')).revision,
            0
          );

          await acme.memberships.create({
            ...acme.scope,
            userId: 'shared-user',
            role: 'sharedrole',
          });

          unwrap(await globex.roles.delete({
            ...globex.scope,
            roleId: globexRoleId,
            expectedRevision: 0,
          }));

          assert.equal(
            (await readRole(acme, 'sharedrole')).isActive,
            true
          );

          assert.equal(
            (await acme.memberships.findByUserId({
              ...acme.scope,
              userId: 'shared-user',
            })).role,
            'sharedrole'
          );

          assert.equal(
            await globex.memberships.findByUserId({
              ...globex.scope,
              userId: 'shared-user',
            }),
            null
          );
        }
      );

      await t.test(
        'Mixed local and foreign permission IDs reject the entire assignment',
        async () => {
          const roleId = await createRole(
            acme,
            'atomicgrant'
          );

          const localId = await permissionId(
            acme,
            'users.read'
          );

          const foreignId = await permissionId(
            globex,
            'projects.read'
          );

          assert.notEqual(localId, foreignId);

          await assert.rejects(
            acme.grants.assignPermissions({
              ...acme.scope,
              roleId,
              permissionIds: [localId, foreignId],
              expectedRevision: 0,
            }),
            { code: 'PERMISSION_NOT_FOUND' }
          );

          assert.equal(
            (await readRole(acme, 'atomicgrant')).revision,
            0
          );

          assert.deepEqual(
            unwrap(
              await acme.grants.findPermissionsByRoleId({
                ...acme.scope,
                roleId,
              })
            ),
            []
          );
        }
      );

    } finally {
      try {
        // Delete only databases created for this test run.
        for (const name of names) {
          await client.db(name).dropDatabase();
        }
      } finally {
        await database.closeMasterDatabase();
      }
    }
  }
);
