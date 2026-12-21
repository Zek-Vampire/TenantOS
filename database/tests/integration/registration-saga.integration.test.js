
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  createMasterDatabaseProvider,
} = require('../../src/database/master-database-provider');

const {
  createTenantConnectionManager,
} = require('../../src/database/tenant-connection-manager');

const {
  createTenantDatabaseProvider,
} = require('../../src/database/tenant-database-provider');

const {
  createTenantAuthModelRegistry,
} = require('../../src/models/tenant-auth-model-registry');

const {
  createRegistrationService,
  withRegistration,
} = require('../../src/database/registration');

const {
  createMembershipRepository,
} = require('../../src/repositories/membership.repository');

const TEST_URI = process.env.TENANTOS_TEST_MONGODB_URI;
const TEST_ENABLED = TEST_URI === 'mongodb://127.0.0.1:27018';

const TEST_DB = 'tenantos_it_registration_saga';

test(
  'real MongoDB integration: registration Saga supports new tenants, existing tenants, idempotency and explicit recovery',
  {
    skip: TEST_ENABLED
      ? false
      : 'Set TENANTOS_TEST_MONGODB_URI to the dedicated local test MongoDB URI',
  },
  async () => {
    let masterConnection;
    let tenantProvider;
    const tenantDatabaseNames = new Set();

    try {
      masterConnection = await mongoose.createConnection(
        TEST_URI,
        {
          dbName: TEST_DB,
          autoIndex: false,
        }
      ).asPromise();

      await masterConnection.dropDatabase();

      const master = createMasterDatabaseProvider({
        masterConnection,
      });

      await Promise.all([
        master.Tenant.init(),
        master.TenantBranding.init(),
        master.Identity.init(),
        master.ProvisioningOperation.init(),
      ]);

      const connectionManager = createTenantConnectionManager({
        uri: TEST_URI,
        maxCachedConnections: 10,
        maxPoolSize: 5,
      });

      tenantProvider = createTenantDatabaseProvider({
        connectionManager,
        modelRegistry: createTenantAuthModelRegistry(),
      });

      let clockValue = Date.parse('2026-12-22T00:00:00.000Z');

      function clock() {
        clockValue += 10;

        return new Date(clockValue);
      }

      let failIdentityCreationAfterPersist = false;

      const identityRepository = {
        findByRegistrationOperationId:
          master.identityRepository.findByRegistrationOperationId,

        findById:
          master.identityRepository.findById,

        createForRegistration: async (input) => {
          const identity =
            await master.identityRepository.createForRegistration(input);

          if (failIdentityCreationAfterPersist) {
            failIdentityCreationAfterPersist = false;

            throw new Error(
              'Simulated process failure after identity persistence'
            );
          }

          return identity;
        },
      };

      const registrationService = createRegistrationService({
        provisioningOperationRepository:
          master.provisioningOperationRepository,

        identityRepository,

        tenantRepository:
          master.tenantRepository,

        getTenantModels:
          tenantProvider.getTenantModels,

        getProvisioningTenantModels:
          tenantProvider.getProvisioningTenantModels,

        createMembershipRepository,

        workerId: 'registration-integration-worker',

        leaseDurationMs: 60000,

        clock,
      });

      // -------------------------------------------------------
      // 1. New-tenant registration
      // -------------------------------------------------------

      const newTenantRequest = {
        idempotencyKey: 'integration-new-tenant-registration',
        requestFingerprint: 'a'.repeat(64),
        email: 'new-owner@example.test',
        name: 'New Tenant Owner',
        passwordHash: 'test-password-hash-new',
        role: 'owner',
        slug: 'integration-new-tenant',
        tenantName: 'Integration New Tenant',
      };

      const newTenantResult =
        await registrationService.registerNewTenant(
          newTenantRequest
        );

      assert.equal(newTenantResult.completed, true);
      assert.equal(newTenantResult.operation.status, 'completed');
      assert.equal(newTenantResult.tenant.status, 'active');
      assert.ok(newTenantResult.identity.id);
      assert.ok(newTenantResult.tenant._internal.database);

      tenantDatabaseNames.add(
        newTenantResult.tenant._internal.database
      );

      assert.deepEqual(
        newTenantResult.operation.steps.map((step) => step.name),
        [
          'create_identity',
          'create_tenant',
          'assign_database',
          'create_membership',
          'activate_tenant',
        ]
      );

      assert.ok(
        newTenantResult.operation.steps.every(
          (step) => step.status === 'completed'
        )
      );

      const newTenantModels =
        await tenantProvider.getTenantModels(
          newTenantResult.tenant
        );

      const newTenantMembership =
        await createMembershipRepository({
          Membership: newTenantModels.Membership,
          tenantId: newTenantResult.tenant.id,
        }).findByUserId({
          tenantId: newTenantResult.tenant.id,
          userId: newTenantResult.identity.id,
        });

      assert.ok(newTenantMembership);
      assert.equal(newTenantMembership.role, 'owner');
      assert.equal(newTenantMembership.status, 'active');

      // -------------------------------------------------------
      // 2. Idempotent retry of completed registration
      // -------------------------------------------------------

      const repeatedNewTenantResult =
        await registrationService.registerNewTenant(
          newTenantRequest
        );

      assert.equal(repeatedNewTenantResult.completed, true);

      assert.equal(
        repeatedNewTenantResult.operation.operationId,
        newTenantResult.operation.operationId
      );

      assert.equal(
        repeatedNewTenantResult.identity.id,
        newTenantResult.identity.id
      );

      assert.equal(
        repeatedNewTenantResult.tenant.id,
        newTenantResult.tenant.id
      );

      assert.equal(
        await master.Identity.countDocuments({
          registrationOperationId:
            newTenantResult.operation.operationId,
        }),
        1
      );

      assert.equal(
        await master.Tenant.countDocuments({
          provisioningOperationId:
            newTenantResult.operation.operationId,
        }),
        1
      );

      assert.equal(
        await newTenantModels.Membership.countDocuments({
          userId: newTenantResult.identity.id,
        }),
        1
      );

      // -------------------------------------------------------
      // 3. Existing-tenant registration
      // -------------------------------------------------------

      const existingTenantSeed =
        await master.tenantRepository.createForProvisioning({
          operationId: 'integration-existing-tenant-seed',
          slug: 'integration-existing-tenant',
          name: 'Integration Existing Tenant',
        });

      const existingTenantAssigned =
        await master.tenantRepository.assignDatabaseForProvisioning({
          operationId: 'integration-existing-tenant-seed',
          tenantId: existingTenantSeed.id,
        });

      const existingTenant =
        await master.tenantRepository.activateForProvisioning({
          operationId: 'integration-existing-tenant-seed',
          tenantId: existingTenantSeed.id,
        });

      assert.equal(existingTenant.status, 'active');

      tenantDatabaseNames.add(
        existingTenantAssigned._internal.database
      );

      const existingTenantRequest = {
        idempotencyKey: 'integration-existing-tenant-registration',
        requestFingerprint: 'b'.repeat(64),
        email: 'existing-owner@example.test',
        name: 'Existing Tenant Owner',
        passwordHash: 'test-password-hash-existing',
        role: 'member',
        tenantId: existingTenant.id,
      };

      const existingTenantResult =
        await registrationService.registerExistingTenant(
          existingTenantRequest
        );

      assert.equal(existingTenantResult.completed, true);
      assert.equal(existingTenantResult.operation.status, 'completed');
      assert.equal(existingTenantResult.tenant.id, existingTenant.id);

      assert.equal(
        existingTenantResult.operation.type,
        'existing_tenant'
      );

      const existingTenantModels =
        await tenantProvider.getTenantModels(existingTenant);

      const existingMembership =
        await createMembershipRepository({
          Membership: existingTenantModels.Membership,
          tenantId: existingTenant.id,
        }).findByUserId({
          tenantId: existingTenant.id,
          userId: existingTenantResult.identity.id,
        });

      assert.ok(existingMembership);
      assert.equal(existingMembership.role, 'member');
      assert.equal(existingMembership.status, 'active');

      // -------------------------------------------------------
      // 4. Crash after identity creation but before ID save
      // -------------------------------------------------------

      const recoveryRequest = {
        idempotencyKey: 'integration-registration-recovery',
        requestFingerprint: 'c'.repeat(64),
        email: 'recovery-owner@example.test',
        name: 'Recovery Owner',
        passwordHash: 'test-password-hash-recovery',
        role: 'owner',
        slug: 'integration-recovery-tenant',
        tenantName: 'Integration Recovery Tenant',
      };

      failIdentityCreationAfterPersist = true;

      await assert.rejects(
        registrationService.registerNewTenant(recoveryRequest),
        /Simulated process failure after identity persistence/
      );

      const failedOperation =
        await master.provisioningOperationRepository.findByIdempotencyKey({
          idempotencyKey: recoveryRequest.idempotencyKey,
        });

      assert.ok(failedOperation);
      assert.equal(failedOperation.status, 'failed');
      assert.equal(failedOperation.identityId, undefined);

      const persistedIdentity =
        await master.identityRepository.findByRegistrationOperationId({
          operationId: failedOperation.operationId,
        });

      assert.ok(persistedIdentity);

      // The operation contains no password or password hash.
      const rawFailedOperation =
        await master.ProvisioningOperation.findOne({
          operationId: failedOperation.operationId,
        }).lean();

      assert.ok(rawFailedOperation);
      assert.equal(rawFailedOperation.passwordHash, undefined);
      assert.equal(rawFailedOperation.password, undefined);

      // -------------------------------------------------------
      // 5. Explicit recovery
      // -------------------------------------------------------

      const recoveryResults =
        await registrationService.recoverPendingRegistrations({
          resolveRequest: async (operation) => {
            assert.equal(
              operation.operationId,
              failedOperation.operationId
            );

            return recoveryRequest;
          },
          limit: 50,
        });

      const recoveredResult = recoveryResults.find(
        (result) =>
          result.operationId === failedOperation.operationId
      );

      assert.ok(recoveredResult);
      assert.equal(recoveredResult.recovered, true);
      assert.equal(recoveredResult.status, 'completed');

      const recoveredOperation =
        await master.provisioningOperationRepository.findByOperationId({
          operationId: failedOperation.operationId,
        });

      assert.equal(recoveredOperation.status, 'completed');
      assert.ok(recoveredOperation.identityId);
      assert.ok(recoveredOperation.tenantId);

      assert.equal(
        await master.Identity.countDocuments({
          registrationOperationId:
            failedOperation.operationId,
        }),
        1,
        'Recovery must reuse the previously persisted identity'
      );

      assert.equal(
        await master.Tenant.countDocuments({
          provisioningOperationId:
            failedOperation.operationId,
        }),
        1,
        'Recovery must create only one tenant'
      );

      const recoveredTenant =
        await master.tenantRepository.findById({
          tenantId: recoveredOperation.tenantId,
        });

      assert.equal(recoveredTenant.status, 'active');

      tenantDatabaseNames.add(
        recoveredTenant._internal.database
      );

      const recoveredModels =
        await tenantProvider.getTenantModels(recoveredTenant);

      assert.equal(
        await recoveredModels.Membership.countDocuments({
          userId: recoveredOperation.identityId,
        }),
        1
      );

      // -------------------------------------------------------
      // 6. Registration remains disabled through public gate
      // -------------------------------------------------------

      await assert.rejects(
        withRegistration(),
        (error) => {
          assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
          return true;
        }
      );

    } finally {
      if (tenantProvider) {
        try {
          await tenantProvider.closeAll();
        } catch (error) {
          // Preserve cleanup progress while reporting real failures.
          process.emitWarning(
            `Tenant connection cleanup failed: ${error.message}`
          );
        }
      }

      for (const databaseName of tenantDatabaseNames) {
        let cleanupConnection;

        try {
          cleanupConnection = await mongoose.createConnection(
            TEST_URI,
            {
              dbName: databaseName,
              autoIndex: false,
            }
          ).asPromise();

          await cleanupConnection.dropDatabase();
        } finally {
          if (cleanupConnection) {
            await cleanupConnection.close();
          }
        }
      }

      if (masterConnection) {
        try {
          await masterConnection.dropDatabase();
        } finally {
          await masterConnection.close();
        }
      }
    }
  }
);
