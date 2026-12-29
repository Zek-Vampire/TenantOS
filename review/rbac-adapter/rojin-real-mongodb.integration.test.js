'use strict';

// Real replica-set integration test for the production RBAC adapter.
// Uses the actual database package providers and connection lifecycle.
// Run with TENANTOS_TEST_MONGODB_RS_URI pointing at a replica set.

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const mongoose = require('../../database/node_modules/mongoose');
const { MongoClient } = require('../../database/node_modules/mongodb');
const database = require('../../database/src/index.js');
const { createRojinRbacProvider } = require('./rojin-storage-adapter.js');

const URI = process.env.TENANTOS_TEST_MONGODB_RS_URI ||
  'mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true';

const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
const masterName = `tos_p2_m_${suffix}`;
const acmeName = `tos_p2_a_${suffix}`;
const globexName = `tos_p2_g_${suffix}`;
const provisioningName = `tos_p2_p_${suffix}`;
const drainingName = `tos_p2_d_${suffix}`;
const createdDatabases = [masterName, acmeName, globexName, provisioningName, drainingName];

const acmeId = new mongoose.Types.ObjectId();
const globexId = new mongoose.Types.ObjectId();
const provisioningId = new mongoose.Types.ObjectId();
const drainingId = new mongoose.Types.ObjectId();
const acme = String(acmeId);
const globex = String(globexId);
const provisioning = String(provisioningId);
const draining = String(drainingId);

async function dropCreatedDatabases() {
  const client = new MongoClient(URI, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  try {
    for (const name of createdDatabases) {
      await client.db(name).dropDatabase();
    }
  } finally {
    await client.close();
  }
}

test('Phase 2 adapter matches real master/tenant providers and lifecycle', { timeout: 180000 }, async (t) => {
  const probe = new MongoClient(URI, { serverSelectionTimeoutMS: 10000 });
  await probe.connect();
  const hello = await probe.db('admin').command({ hello: 1 });
  const buildInfo = await probe.db('admin').command({ buildInfo: 1 });
  await probe.close();
  assert.ok(hello.setName || hello.msg === 'isdbgrid', 'replica set required');
  assert.ok(hello.logicalSessionTimeoutMinutes != null, 'logical sessions required');
  console.log(`MongoDB ${buildInfo.version}, setName=${hello.setName}, primary=${hello.isWritablePrimary}`);

  let masterConnection;
  let master;
  let manager;
  let tenantProvider;
  let adapter;
  let secondAdapter;
  let closed = false;

  try {
    masterConnection = await database.connectMasterDatabase({ uri: URI, dbName: masterName });
    assert.equal(masterConnection.readyState, 1);
    master = database.createMasterDatabaseProvider({ masterConnection });
    assert.equal(master.connection, undefined, 'master provider has no connection property');

    manager = database.createTenantConnectionManager({ uri: URI });
    const modelRegistry = database.createTenantModelRegistry({
      modelDefinitions: database.authModelDefinitions,
    });
    tenantProvider = database.createTenantDatabaseProvider({
      connectionManager: manager,
      modelRegistry,
    });

    const now = new Date();
    await masterConnection.db.collection('tenants').insertMany([
      {
        _id: acmeId, slug: 'acme', name: 'Acme', status: 'active',
        _internal: { database: acmeName }, createdAt: now, updatedAt: now,
      },
      {
        _id: globexId, slug: 'globex', name: 'Globex', status: 'active',
        _internal: { database: globexName }, createdAt: now, updatedAt: now,
      },
      {
        _id: provisioningId, slug: 'provisioning', name: 'Provisioning', status: 'provisioning',
        provisioningOperationId: 'op-p2', _internal: { database: provisioningName },
        createdAt: now, updatedAt: now,
      },
      {
        _id: drainingId, slug: 'draining', name: 'Draining', status: 'active',
        _internal: { database: drainingName }, createdAt: now, updatedAt: now,
      },
    ]);

    const build = () => createRojinRbacProvider({
      master,
      masterName,
      masterConnection,
      provider: tenantProvider,
      createRbacStorage: database.createRbacStorage,
    });
    adapter = build();
    secondAdapter = build();

    await t.test('1. ordinary reads do not seed and concurrent initialization seeds once', async () => {
      const preInitRepos = await adapter({ tenantId: acme });
      const preInit = await preInitRepos.roleRepository.findAll({ tenantId: acme });
      assert.deepEqual(preInit.data, []);
      const beforeSeed = await masterConnection.getClient().db(acmeName)
        .collection('roles').countDocuments();
      assert.equal(beforeSeed, 0);
      const observedConnections = mongoose.connections.length;
      const seeded = await Promise.all([
        adapter.initialize({ tenantId: acme }),
        adapter.initialize({ tenantId: acme }),
        secondAdapter.initialize({ tenantId: acme }),
      ]);
      for (const result of seeded) {
        assert.equal(result.ok, true);
        assert.equal(result.data.roles, 5);
        assert.equal(result.data.permissions, 20);
        assert.equal(result.data.associations, 50);
      }
      const roles = await masterConnection.getClient().db(acmeName)
        .collection('roles').countDocuments();
      const permissions = await masterConnection.getClient().db(acmeName)
        .collection('permissions').countDocuments();
      const grants = await masterConnection.getClient().db(acmeName)
        .collection('rolepermissions').countDocuments();
      assert.equal(roles, 5);
      assert.equal(permissions, 20);
      assert.equal(grants, 50);
      // Only the application tenant manager opened the tenant connection.
      assert.ok(mongoose.connections.length <= observedConnections + 1);
    });

    await t.test('2. repeated evaluation uses shared connections and no seed call', async () => {
      const stable = mongoose.connections.length;
      const repos = await adapter({ tenantId: acme });
      assert.equal(repos.close, undefined);
      for (let i = 0; i < 3; i += 1) {
        const result = await repos.roleRepository.findByKey({
          tenantId: acme, key: 'owner',
        });
        assert.equal(result.ok, true);
        assert.equal(result.data.isSystem, true);
        assert.ok(result.data.createdAt instanceof Date);
      }
      assert.equal(mongoose.connections.length, stable);
      const roles = await masterConnection.getClient().db(acmeName)
        .collection('roles').countDocuments();
      assert.equal(roles, 5);
    });

    await t.test('3. role, grant, membership, Date and ObjectId round trips', async () => {
      const repos = await adapter({ tenantId: acme });
      const created = await repos.roleRepository.create({
        tenantId: acme, key: 'content-editor', name: 'Content Editor', description: 'P2',
      });
      assert.match(created.data._id, /^[a-f0-9]{24}$/);
      assert.ok(created.data.createdAt instanceof Date);
      const id = created.data._id;

      const byId = await repos.roleRepository.findById({ tenantId: acme, roleId: id });
      assert.equal(byId.data._id, id);

      const updated = await repos.roleRepository.update({
        tenantId: acme, roleId: id, expectedRevision: 0, name: 'Renamed',
      });
      assert.equal(updated.data.revision, 1);
      await assert.rejects(repos.roleRepository.update({
        tenantId: acme, roleId: id, expectedRevision: 0, name: 'Stale',
      }), { code: 'ROLE_REVISION_CONFLICT', statusCode: 409 });

      const usersRead = await repos.permissionRepository.findByKey({
        tenantId: acme, key: 'users.read',
      });
      const rolesRead = await repos.permissionRepository.findByKey({
        tenantId: acme, key: 'roles.read',
      });
      const assigned = await repos.rolePermissionRepository.assignPermissions({
        tenantId: acme, roleId: id, expectedRevision: 1,
        permissionIds: [usersRead.data._id, rolesRead.data._id],
      });
      assert.equal(assigned.data.revision, 2);
      const grants = await repos.rolePermissionRepository.findPermissionsByRoleId({
        tenantId: acme, roleId: id,
      });
      assert.equal(grants.data.length, 2);
      assert.equal(grants.data[0].roleId, id);

      const deleted = await repos.roleRepository.delete({
        tenantId: acme, roleId: id, expectedRevision: 2,
      });
      assert.equal(deleted.data.revision, 3);
      assert.equal(deleted.data.isActive, false);
      assert.ok(deleted.data.deletedAt instanceof Date);

      const memberships = masterConnection.getClient().db(acmeName).collection('memberships');
      await memberships.insertOne({
        userId: 'user-a', role: 'member', status: 'active',
        createdAt: new Date(), updatedAt: new Date(),
      });
      const changed = await repos.membershipRepository.updateRole({
        tenantId: acme, userId: 'user-a', roleKey: 'manager', expectedRole: 'member',
      });
      assert.equal(changed.data.role, 'manager');
    });

    await t.test('4. second tenant isolation and provider-owned models', async () => {
      await adapter.initialize({ tenantId: globex });
      const reposA = await adapter({ tenantId: acme });
      const reposB = await adapter({ tenantId: globex });
      const allB = await reposB.roleRepository.findAll({ tenantId: globex });
      assert.equal(allB.data.length, 5);
      assert.ok(allB.data.every(row => row.tenantId === globex));
      await assert.rejects(reposA.roleRepository.findAll({ tenantId: globex }),
        { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });
      const rolesB = await masterConnection.getClient().db(globexName)
        .collection('roles').countDocuments();
      assert.equal(rolesB, 5);
      const createdA = await reposA.roleRepository.create({
        tenantId: acme, key: 'only-a', name: 'Only A',
      });
      const rawB = await masterConnection.getClient().db(globexName)
        .collection('roles').findOne({ key: 'only-a' });
      assert.equal(rawB, null);
      assert.ok(createdA.data._id);
    });

    await t.test('5. provisioning initialization succeeds before activation', async () => {
      await assert.rejects(adapter.initialize({ tenantId: provisioning }),
        { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });
      const seeded = await adapter.initializeForProvisioning({ tenantId: provisioning });
      assert.equal(seeded.ok, true);
      const tenant = await master.tenantRepository.findById({ tenantId: provisioning });
      assert.equal(tenant.status, 'provisioning');
      const roles = await masterConnection.getClient().db(provisioningName)
        .collection('roles').countDocuments();
      assert.equal(roles, 5);
      await assert.rejects(adapter({ tenantId: provisioning }),
        { code: 'TENANT_SCOPE_VIOLATION', statusCode: 403 });

      await masterConnection.db.collection('tenants').updateOne(
        { _id: provisioningId }, { $set: { status: 'active' } }
      );
      const repos = await adapter({ tenantId: provisioning });
      const seededRoles = await repos.roleRepository.findAll({ tenantId: provisioning });
      assert.equal(seededRoles.data.length, 5);
    });

    await t.test('6. drain and shutdown close application-owned resources only', async () => {
      const acmeModels = await tenantProvider.getTenantModels(
        await master.tenantRepository.findById({ tenantId: acme })
      );
      const acmeConnection = acmeModels.Role.db;
      manager.stopAcceptingNewConnections();
      await assert.rejects(tenantProvider.getTenantModels({
        id: draining,
        status: 'active',
        _internal: { database: drainingName },
      }));
      const closeOnce = manager.closeAllTenantConnections();
      const closeTwice = manager.closeAllTenantConnections();
      assert.equal(closeOnce, closeTwice);
      await closeOnce;
      assert.equal(acmeConnection.readyState, 0);
      await database.closeMasterDatabase();
      assert.equal(masterConnection.readyState, 0);
      closed = true;
    });
  } finally {
    if (!closed) {
      try { await manager?.closeAllTenantConnections(); } catch {}
      try { await database.closeMasterDatabase(); } catch {}
    }
    await dropCreatedDatabases();
  }
});
