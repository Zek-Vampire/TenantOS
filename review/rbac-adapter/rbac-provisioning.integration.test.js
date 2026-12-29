'use strict';

// Real MongoDB replica-set integration for initialize_rbac -> activate_tenant.
// Uses the actual registration service, database providers, repositories and
// production RBAC adapter. No mocked registration sequence.

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const { MongoClient } = require('../../database/node_modules/mongodb');
const database = require('../../database/src/index.js');
const { createRegistrationService } = require('../../database/src/database/registration');
const { createMembershipRepository } = require('../../database/src/repositories/membership.repository');
const { createRojinRbacProvider } = require('./rojin-storage-adapter.js');

const URI = process.env.TENANTOS_TEST_MONGODB_RS_URI ||
  'mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true';

const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
const masterName = `tos_p21_m_${suffix}`;
const createdDatabases = new Set([masterName]);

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

async function databaseExists(name) {
  const client = new MongoClient(URI, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  try {
    const list = await client.db('admin').admin().listDatabases();
    return list.databases.some(item => item.name === name);
  } finally {
    await client.close();
  }
}

test('Phase 2.1 real provisioning: initialize_rbac precedes activate_tenant with failure recovery', {
  timeout: 180000,
}, async () => {
  let masterConnection;
  let master;
  let manager;
  let tenantProvider;
  let closed = false;

  try {
    masterConnection = await database.connectMasterDatabase({ uri: URI, dbName: masterName });
    assert.equal(masterConnection.readyState, 1);
    master = database.createMasterDatabaseProvider({ masterConnection });
    await Promise.all([
      master.Tenant?.init?.(),
      master.TenantBranding?.init?.(),
      master.Identity?.init?.(),
      master.ProvisioningOperation?.init?.(),
    ]);

    manager = database.createTenantConnectionManager({ uri: URI });
    const modelRegistry = database.createTenantModelRegistry({
      modelDefinitions: database.authModelDefinitions,
    });
    tenantProvider = database.createTenantDatabaseProvider({ connectionManager: manager, modelRegistry });

    let failNextProvisioningSeed = false;
    const createRbacStorage = args => {
      const storage = database.createRbacStorage(args);
      if (!failNextProvisioningSeed || !args.allowProvisioning) {
        return storage;
      }
      failNextProvisioningSeed = false;
      return {
        ...storage,
        async initialize() {
          const error = new Error('Simulated RBAC seed failure');
          error.code = 'DATABASE_OPERATION_FAILED';
          throw error;
        },
      };
    };

    const createAdapter = () => createRojinRbacProvider({
      master,
      masterName,
      masterConnection,
      provider: tenantProvider,
      createRbacStorage,
    });

    const createService = adapter => {
      let initializeRbacCalls = 0;
      const service = createRegistrationService({
        provisioningOperationRepository: master.provisioningOperationRepository,
        identityRepository: master.identityRepository,
        tenantRepository: master.tenantRepository,
        getTenantModels: tenantProvider.getTenantModels,
        getProvisioningTenantModels: tenantProvider.getProvisioningTenantModels,
        createMembershipRepository,
        workerId: `p21-worker-${randomUUID()}`,
        leaseDurationMs: 60000,
        initializeRbac: async scope => {
          initializeRbacCalls += 1;
          return adapter.initializeForProvisioning(scope);
        },
      });
      return { service, calls: () => initializeRbacCalls };
    };

    const countSeeds = async tenantId => {
      const tenant = await master.tenantRepository.findById({ tenantId });
      const db = masterConnection.getClient().db(tenant._internal.database);
      const [roles, permissions, grants, memberships] = await Promise.all([
        db.collection('roles').countDocuments(),
        db.collection('permissions').countDocuments(),
        db.collection('rolepermissions').countDocuments(),
        db.collection('memberships').countDocuments(),
      ]);
      return { tenant, roles, permissions, grants, memberships };
    };

    // ---------------------------------------------------------------
    // 1. Successful initialization and activation
    // ---------------------------------------------------------------
    const firstAdapter = createAdapter();
    const first = createService(firstAdapter);
    const firstRequest = {
      idempotencyKey: 'p21-success-registration',
      requestFingerprint: '1'.repeat(64),
      email: 'p21-success@example.test',
      name: 'P21 Success Owner',
      passwordHash: 'test-password-hash-success',
      role: 'owner',
      slug: `p21-success-${suffix}`,
      tenantName: 'P21 Success Tenant',
    };
    const firstResult = await first.service.registerNewTenant(firstRequest);
    createdDatabases.add(firstResult.tenant._internal.database);
    assert.equal(firstResult.completed, true);
    assert.equal(firstResult.operation.status, 'completed');
    assert.equal(firstResult.tenant.status, 'active');
    assert.deepEqual(firstResult.operation.steps.map(step => step.name), [
      'create_identity', 'create_tenant', 'assign_database',
      'create_membership', 'initialize_rbac', 'activate_tenant',
    ]);
    assert.ok(firstResult.operation.steps.every(step => step.status === 'completed'));
    assert.equal(first.calls(), 1);
    const firstSeeds = await countSeeds(firstResult.tenant.id);
    assert.equal(firstSeeds.roles, 5);
    assert.equal(firstSeeds.permissions, 20);
    assert.equal(firstSeeds.grants, 50);
    assert.equal(firstSeeds.memberships, 1);

    // Duplicate initialization protection: repeated completed registration
    // returns the completed operation without rerunning initialize_rbac.
    const repeated = await first.service.registerNewTenant(firstRequest);
    assert.equal(repeated.completed, true);
    assert.equal(repeated.operation.operationId, firstResult.operation.operationId);
    assert.equal(repeated.tenant.id, firstResult.tenant.id);
    assert.equal(first.calls(), 1);
    assert.deepEqual(await countSeeds(firstResult.tenant.id), firstSeeds);

    // A fresh adapter (process restart) initializes the active tenant without
    // duplicating any seed rows.
    const restartAdapter = createAdapter();
    const restartedInit = await restartAdapter.initialize({ tenantId: firstResult.tenant.id });
    assert.equal(restartedInit.ok, true);
    assert.deepEqual(await countSeeds(firstResult.tenant.id), firstSeeds);

    // ---------------------------------------------------------------
    // 2. RBAC initialization failure keeps tenant non-active
    // ---------------------------------------------------------------
    failNextProvisioningSeed = true;
    const failedAdapter = createAdapter();
    const failedService = createService(failedAdapter);
    const failedRequest = {
      idempotencyKey: 'p21-failure-registration',
      requestFingerprint: '2'.repeat(64),
      email: 'p21-failure@example.test',
      name: 'P21 Failure Owner',
      passwordHash: 'test-password-hash-failure',
      role: 'owner',
      slug: `p21-failure-${suffix}`,
      tenantName: 'P21 Failure Tenant',
    };
    await assert.rejects(failedService.service.registerNewTenant(failedRequest),
      { code: 'DATABASE_OPERATION_FAILED', statusCode: 503 });
    assert.equal(failedService.calls(), 1);
    const failedOperation = await master.provisioningOperationRepository
      .findByIdempotencyKey({ idempotencyKey: failedRequest.idempotencyKey });
    assert.ok(failedOperation);
    assert.equal(failedOperation.status, 'failed');
    assert.equal(failedOperation.steps.find(step => step.name === 'initialize_rbac').status, 'failed');
    assert.equal(failedOperation.steps.find(step => step.name === 'activate_tenant').status, 'pending');
    const failedTenant = await master.tenantRepository.findById({ tenantId: failedOperation.tenantId });
    assert.equal(failedTenant.status, 'provisioning');
    assert.notEqual(failedTenant.status, 'active');
    createdDatabases.add(failedTenant._internal.database);
    const failedDb = masterConnection.getClient().db(failedTenant._internal.database);
    assert.equal(await failedDb.collection('roles').countDocuments(), 0);
    assert.equal(await failedDb.collection('permissions').countDocuments(), 0);

    // ---------------------------------------------------------------
    // 3. Retry after failure through explicit recovery and new worker
    // ---------------------------------------------------------------
    const recoveryAdapter = createAdapter();
    const recoveryService = createService(recoveryAdapter);
    const recovered = await recoveryService.service.recoverPendingRegistrations({
      resolveRequest: async operation => {
        assert.equal(operation.operationId, failedOperation.operationId);
        return failedRequest;
      },
      limit: 50,
    });
    const recoveredResult = recovered.find(item => item.operationId === failedOperation.operationId);
    assert.ok(recoveredResult);
    assert.equal(recoveredResult.recovered, true);
    assert.equal(recoveredResult.status, 'completed');
    assert.equal(recoveryService.calls(), 1);
    const recoveredOperation = await master.provisioningOperationRepository
      .findByOperationId({ operationId: failedOperation.operationId });
    assert.equal(recoveredOperation.status, 'completed');
    assert.ok(recoveredOperation.steps.every(step => step.status === 'completed'));
    const recoveredSeeds = await countSeeds(failedTenant.id);
    assert.equal(recoveredSeeds.tenant.status, 'active');
    assert.equal(recoveredSeeds.roles, 5);
    assert.equal(recoveredSeeds.permissions, 20);
    assert.equal(recoveredSeeds.grants, 50);
    assert.equal(recoveredSeeds.memberships, 1);
    assert.equal(await master.Identity.countDocuments({
      registrationOperationId: failedOperation.operationId,
    }), 1);
    assert.equal(await master.Tenant.countDocuments({
      provisioningOperationId: failedOperation.operationId,
    }), 1);

    // ---------------------------------------------------------------
    // 4. Tenant isolation
    // ---------------------------------------------------------------
    const isolationAdapter = createAdapter();
    await Promise.all([
      isolationAdapter.initialize({ tenantId: firstResult.tenant.id }),
      isolationAdapter.initialize({ tenantId: failedTenant.id }),
    ]);
    const reposFirst = await isolationAdapter({ tenantId: firstResult.tenant.id });
    const reposRecovered = await isolationAdapter({ tenantId: failedTenant.id });
    const customRole = await reposFirst.roleRepository.create({
      tenantId: firstResult.tenant.id, key: 'only-first-tenant', name: 'Only First Tenant',
    });
    assert.ok(customRole.data._id);
    const firstRoles = await reposFirst.roleRepository.findAll({ tenantId: firstResult.tenant.id });
    const recoveredRoles = await reposRecovered.roleRepository.findAll({ tenantId: failedTenant.id });
    assert.equal(firstRoles.data.length, 6);
    assert.equal(recoveredRoles.data.length, 5);
    assert.ok(!recoveredRoles.data.some(role => role.key === 'only-first-tenant'));
    assert.ok(recoveredRoles.data.every(role => role.tenantId === failedTenant.id));
    assert.match(customRole.data._id, /^[a-f0-9]{24}$/);
    assert.equal(await masterConnection.getClient().db(failedTenant._internal.database)
      .collection('roles').countDocuments({ key: 'only-first-tenant' }), 0);

    // ---------------------------------------------------------------
    // 5. Shutdown and cleanup
    // ---------------------------------------------------------------
    await tenantProvider.closeAll();
    await database.closeMasterDatabase();
    assert.equal(masterConnection.readyState, 0);
    closed = true;
  } finally {
    if (!closed) {
      try { await tenantProvider?.closeAll(); } catch {}
      try { await database.closeMasterDatabase(); } catch {}
    }
    if (masterConnection && masterConnection.readyState === 1) {
      try {
        const tenants = await masterConnection.db.collection('tenants').find({}).toArray();
        for (const tenant of tenants) {
          if (tenant._internal?.database) createdDatabases.add(tenant._internal.database);
        }
      } catch {}
    }
    await dropCreatedDatabases();
  }

  for (const name of createdDatabases) {
    assert.equal(await databaseExists(name), false, `database cleanup failed: ${name}`);
  }
});
