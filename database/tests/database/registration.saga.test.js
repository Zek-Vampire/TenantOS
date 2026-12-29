'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createRegistrationService,
  NEW_TENANT_STEPS,
  NEW_TENANT_RBAC_STEPS,
} = require('../../src/database/registration');

function createRegistrationFixture({
  failIdentityIdSaveOnce = false,
  failTenantIdSaveOnce = false,
  failAssignmentOnce = true,
  initializeRbac,
} = {}) {
  const events = [];

  const operation = {
    operationId: 'operation-1',
    idempotencyKey: 'registration-key-1',
    requestFingerprint: 'a'.repeat(64),
    type: 'new_tenant',
    status: 'pending',
    identityId: null,
    tenantId: null,
    leaseOwner: null,
    leaseToken: null,
    steps: (initializeRbac ? NEW_TENANT_RBAC_STEPS : NEW_TENANT_STEPS).map((name) => ({
      name,
      status: 'pending',
      attempts: 0,
    })),
  };

  let leaseNumber = 0;
  let leaseAcquisitionAttempts = 0;
  let identityCreateCount = 0;
  let identityFindCount = 0;
  let identityOperationLookupCount = 0;
  let tenantCreateCount = 0;
  let tenantFindCount = 0;
  let tenantOperationLookupCount = 0;
  let assignmentCount = 0;
  let shouldFailAssignment = failAssignmentOnce;

  let shouldFailIdentityIdSave = failIdentityIdSaveOnce;
  let shouldFailTenantIdSave = failTenantIdSaveOnce;

  const identity = {
    id: 'identity-1',
    email: 'user@example.com',
    name: 'Test User',
  };

  let tenant = null;

  function findStep(stepName) {
    return operation.steps.find((step) => step.name === stepName);
  }

  const provisioningOperationRepository = {
    async createOrGet() {
      return {
        operation,
        created: false,
      };
    },

    async findRecoverable({ limit }) {
      assert.ok(Number.isSafeInteger(limit));
      assert.ok(limit > 0);

      if (
        operation.status === 'completed' ||
        operation.status === 'terminal_failed' ||
        operation.leaseToken
      ) {
        return [];
      }

      return [operation];
    },

    async acquireLease({ leaseOwner }) {
      leaseAcquisitionAttempts += 1;
      if (
        operation.status === 'completed' ||
        operation.status === 'terminal_failed' ||
        operation.leaseToken
      ) {
        return null;
      }

      leaseNumber += 1;
      operation.leaseOwner = leaseOwner;
      operation.leaseToken = `lease-${leaseNumber}`;
      operation.status = 'in_progress';

      return operation;
    },

    async renewLease({ leaseToken }) {
      if (operation.leaseToken !== leaseToken) {
        return null;
      }

      return operation;
    },

    async releaseLease({ leaseToken }) {
      if (operation.leaseToken !== leaseToken) {
        return null;
      }

      operation.leaseOwner = null;
      operation.leaseToken = null;

      return operation;
    },

    async markStepInProgress({ stepName, leaseToken }) {
      if (operation.leaseToken !== leaseToken) {
        return null;
      }

      const step = findStep(stepName);

      if (!step || step.status === 'completed') {
        return null;
      }

      step.status = 'in_progress';
      step.attempts += 1;
      step.lastError = null;

      events.push(`step_started:${stepName}`);

      return operation;
    },

    async markStepCompleted({ stepName, leaseToken }) {
      if (operation.leaseToken !== leaseToken) {
        return null;
      }

      const step = findStep(stepName);

      if (!step) {
        return null;
      }

      step.status = 'completed';
      events.push(`step_completed:${stepName}`);

      return operation;
    },

    async markStepFailed({ stepName, leaseToken, error }) {
      if (operation.leaseToken !== leaseToken) {
        return null;
      }

      const step = findStep(stepName);

      if (!step) {
        return null;
      }

      step.status = 'failed';
      step.lastError = error;
      operation.status = 'failed';

      events.push(`step_failed:${stepName}`);

      return operation;
    },

    async saveResourceIds({
      identityId,
      tenantId,
      leaseToken,
    }) {
      if (operation.leaseToken !== leaseToken) {
        return null;
      }

      // Simulate a crash after Identity creation but before
      // its ID is saved in the master operation record.
      if (identityId && shouldFailIdentityIdSave) {
        shouldFailIdentityIdSave = false;

        throw Object.assign(
          new Error('Simulated identity ID save failure'),
          {
            code: 'TEST_IDENTITY_ID_SAVE_FAILURE',
          }
        );
      }

      // Simulate a crash after Tenant creation but before
      // its ID is saved in the master operation record.
      if (tenantId && shouldFailTenantIdSave) {
        shouldFailTenantIdSave = false;

        throw Object.assign(
          new Error('Simulated tenant ID save failure'),
          {
            code: 'TEST_TENANT_ID_SAVE_FAILURE',
          }
        );
      }

      if (identityId) {
        operation.identityId = identityId;
      }

      if (tenantId) {
        operation.tenantId = tenantId;
      }

      return operation;
    },

    async markCompleted({ leaseToken }) {
      if (operation.leaseToken !== leaseToken) {
        return null;
      }

      if (
        operation.steps.some((step) => step.status !== 'completed')
      ) {
        return null;
      }

      operation.status = 'completed';
      operation.leaseOwner = null;
      operation.leaseToken = null;

      return operation;
    },
  };

  const identityRepository = {
    async findByRegistrationOperationId({ operationId }) {
      identityOperationLookupCount += 1;

      assert.equal(operationId, operation.operationId);

      events.push('identity_operation_lookup');

      return identityCreateCount > 0 ? identity : null;
    },

    async createForRegistration() {
      identityCreateCount += 1;
      events.push('identity_created');

      return identity;
    },

    async findById({ userId }) {
      identityFindCount += 1;

      assert.equal(userId, identity.id);

      events.push('identity_loaded');

      return identity;
    },
  };

  const tenantRepository = {
    async findByProvisioningOperationId({ operationId }) {
      tenantOperationLookupCount += 1;

      assert.equal(operationId, operation.operationId);

      events.push('tenant_operation_lookup');

      return tenantCreateCount > 0 ? tenant : null;
    },

    async createForProvisioning({ frontendOrigin }) {
      tenantCreateCount += 1;

      tenant = {
        id: 'tenant-1',
        slug: 'test-tenant',
        name: 'Test Tenant',
        status: 'provisioning',
        ...(frontendOrigin !== undefined
          ? { frontendOrigin }
          : {}),
      };

      events.push('tenant_created');

      return tenant;
    },

    async findById({ tenantId }) {
      tenantFindCount += 1;

      assert.equal(tenantId, 'tenant-1');

      events.push('tenant_loaded');

      return tenant;
    },

    async assignDatabaseForProvisioning() {
      assignmentCount += 1;

      events.push('database_assignment_attempted');

      if (shouldFailAssignment) {
        shouldFailAssignment = false;

        throw Object.assign(
          new Error('Simulated database assignment failure'),
          {
            code: 'TEST_ASSIGNMENT_FAILURE',
          }
        );
      }

      tenant = {
        ...tenant,
        _internal: {
          database: 'tenant_database_1',
        },
      };

      events.push('database_assigned');

      return tenant;
    },

    async activateForProvisioning() {
      events.push('tenant_activated');

      tenant = {
        ...tenant,
        status: 'active',
      };

      return tenant;
    },
  };

  const membershipRepository = {
    async createForProvisioning({ tenantId, userId, role }) {
      events.push('membership_created');

      assert.equal(tenantId, 'tenant-1');
      assert.equal(userId, 'identity-1');
      assert.equal(role, 'owner');

      return {
        tenantId,
        userId,
        role,
        status: 'active',
      };
    },
  };

  const service = createRegistrationService({
    provisioningOperationRepository,
    identityRepository,
    tenantRepository,

    async getTenantModels() {
      throw new Error(
        'New-tenant provisioning must not use the normal tenant provider'
      );
    },

    async getProvisioningTenantModels() {
      return {
        Membership: {},
      };
    },

    createMembershipRepository() {
      return membershipRepository;
    },

    ...(initializeRbac ? { initializeRbac } : {}),

    workerId: 'registration-worker-1',
    leaseDurationMs: 120000,
    clock: () => new Date('2026-12-22T10:00:00.000Z'),
  });

  return {
    service,
    operation,
    events,

    getLeaseAcquisitionAttempts() {
      return leaseAcquisitionAttempts;
    },

    getCounts() {
      return {
        identityCreateCount,
        identityFindCount,
        identityOperationLookupCount,
        tenantCreateCount,
        tenantFindCount,
        tenantOperationLookupCount,
        assignmentCount,
      };
    },
  };
}

function createNewTenantRequest(overrides = {}) {
  return {
    idempotencyKey: 'registration-key-1',
    requestFingerprint: 'a'.repeat(64),
    email: 'user@example.com',
    name: 'Test User',
    passwordHash: 'already-hashed-password',
    role: 'owner',
    slug: 'test-tenant',
    tenantName: 'Test Tenant',
    ...overrides,
  };
}

test('rejects terminal failure replay without repeating provisioning work', async () => {
  const fixture = createRegistrationFixture();
  const request = createNewTenantRequest();

  await assert.rejects(
    fixture.service.registerNewTenant(request),
    { code: 'TEST_ASSIGNMENT_FAILURE' }
  );

  assert.equal(fixture.operation.status, 'failed');

  const failedAt = new Date('2026-12-22T10:00:00.000Z');

  const retentionUntil = new Date(
    failedAt.getTime() + 90 * 24 * 60 * 60 * 1000
  );

  Object.assign(fixture.operation, {
    status: 'terminal_failed',
    failedAt,
    retentionUntil,
    leaseOwner: null,
    leaseToken: null,
  });

  const previousOperation = structuredClone(fixture.operation);
  const previousCounts = fixture.getCounts();
  const previousEvents = [...fixture.events];
  const previousLeaseAttempts =
    fixture.getLeaseAcquisitionAttempts();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await assert.rejects(
      fixture.service.registerNewTenant(request),
      {
        code: 'PROVISIONING_TERMINAL_FAILURE',
        message: 'This registration operation has permanently failed',
      }
    );
  }

  assert.deepEqual(fixture.operation, previousOperation);
  assert.deepEqual(fixture.getCounts(), previousCounts);
  assert.deepEqual(fixture.events, previousEvents);

  assert.equal(
    fixture.getLeaseAcquisitionAttempts(),
    previousLeaseAttempts
  );

  assert.deepEqual(fixture.operation.failedAt, failedAt);
  assert.deepEqual(
    fixture.operation.retentionUntil,
    retentionUntil
  );
});

test('explicit recovery does not process terminally failed registrations', async () => {
  const fixture = createRegistrationFixture();

  fixture.operation.status = 'terminal_failed';

  let resolverCalls = 0;

  const results =
    await fixture.service.recoverPendingRegistrations({
      async resolveRequest() {
        resolverCalls += 1;
        return createNewTenantRequest();
      },
    });

  assert.deepEqual(results, []);
  assert.equal(resolverCalls, 0);
  assert.equal(fixture.getLeaseAcquisitionAttempts(), 0);
  assert.equal(fixture.events.length, 0);
  assert.equal(fixture.operation.status, 'terminal_failed');

  assert.deepEqual(fixture.getCounts(), {
    identityCreateCount: 0,
    identityFindCount: 0,
    identityOperationLookupCount: 0,
    tenantCreateCount: 0,
    tenantFindCount: 0,
    tenantOperationLookupCount: 0,
    assignmentCount: 0,
  });
});

test('resumes after failure without repeating completed provisioning steps', async () => {
  const fixture = createRegistrationFixture();
  const request = createNewTenantRequest();

  await assert.rejects(
    fixture.service.registerNewTenant(request),
    {
      code: 'TEST_ASSIGNMENT_FAILURE',
    }
  );

  assert.equal(fixture.operation.status, 'failed');

  assert.equal(
    fixture.operation.steps.find(
      (step) => step.name === 'create_identity'
    ).status,
    'completed'
  );

  assert.equal(
    fixture.operation.steps.find(
      (step) => step.name === 'create_tenant'
    ).status,
    'completed'
  );

  assert.equal(
    fixture.operation.steps.find(
      (step) => step.name === 'assign_database'
    ).status,
    'failed'
  );

  const result = await fixture.service.registerNewTenant(request);

  assert.equal(result.completed, true);
  assert.equal(result.identity.id, 'identity-1');
  assert.equal(result.tenant.id, 'tenant-1');
  assert.equal(result.tenant.status, 'active');

  assert.equal(fixture.operation.status, 'completed');

  assert.deepEqual(fixture.getCounts(), {
    identityCreateCount: 1,
    identityFindCount: 1,
    identityOperationLookupCount: 1,
    tenantCreateCount: 1,
    tenantFindCount: 1,
    tenantOperationLookupCount: 1,
    assignmentCount: 2,
  });

  assert.ok(
    fixture.events.indexOf('membership_created') <
    fixture.events.indexOf('tenant_activated'),
    'Membership must be created before tenant activation'
  );

  for (const step of fixture.operation.steps) {
    assert.equal(
      step.status,
      'completed',
      `Expected ${step.name} to be completed`
    );
  }
});

test('recovers an existing identity when its ID was not saved before a crash', async () => {
  const fixture = createRegistrationFixture({
    failIdentityIdSaveOnce: true,
    failAssignmentOnce: false,
  });
  const request = createNewTenantRequest();

  await assert.rejects(
    fixture.service.registerNewTenant(request),
    {
      code: 'TEST_IDENTITY_ID_SAVE_FAILURE',
    }
  );

  assert.equal(fixture.operation.identityId, null);
  assert.equal(identityCreatedCount(fixture), 1);
  assert.equal(fixture.operation.status, 'failed');

  const result = await fixture.service.registerNewTenant(request);

  assert.equal(result.completed, true);
  assert.equal(result.identity.id, 'identity-1');
  assert.equal(fixture.operation.identityId, 'identity-1');
  assert.equal(fixture.operation.status, 'completed');

  assert.equal(fixture.getCounts().identityCreateCount, 1);
  assert.equal(fixture.getCounts().identityOperationLookupCount, 2);
});

test('recovers an existing tenant when its ID was not saved before a crash', async () => {
  const fixture = createRegistrationFixture({
    failTenantIdSaveOnce: true,
    failAssignmentOnce: false,
  });
  const request = createNewTenantRequest();

  await assert.rejects(
    fixture.service.registerNewTenant(request),
    {
      code: 'TEST_TENANT_ID_SAVE_FAILURE',
    }
  );

  assert.equal(fixture.operation.identityId, 'identity-1');
  assert.equal(fixture.operation.tenantId, null);
  assert.equal(fixture.getCounts().tenantCreateCount, 1);
  assert.equal(fixture.operation.status, 'failed');

  const result = await fixture.service.registerNewTenant(request);

  assert.equal(result.completed, true);
  assert.equal(result.identity.id, 'identity-1');
  assert.equal(result.tenant.id, 'tenant-1');
  assert.equal(fixture.operation.tenantId, 'tenant-1');
  assert.equal(fixture.operation.status, 'completed');

  assert.equal(fixture.getCounts().identityCreateCount, 1);
  assert.equal(fixture.getCounts().tenantCreateCount, 1);
  assert.equal(fixture.getCounts().tenantOperationLookupCount, 2);
});

test('passes the normalized frontend origin into tenant provisioning', async () => {
  const fixture = createRegistrationFixture({
    failAssignmentOnce: false,
  });

  const request = createNewTenantRequest({
    frontendOrigin: 'HTTPS://ACME.EXAMPLE.COM/',
  });

  const result = await fixture.service.registerNewTenant(request);

  assert.equal(result.completed, true);
  assert.equal(
    result.tenant.frontendOrigin,
    'https://acme.example.com'
  );

  assert.equal(fixture.getCounts().tenantCreateCount, 1);
});

test('recovers a tenant using the same normalized frontend origin', async () => {
  const fixture = createRegistrationFixture({
    failTenantIdSaveOnce: true,
    failAssignmentOnce: false,
  });

  const request = createNewTenantRequest({
    frontendOrigin: 'HTTPS://ACME.EXAMPLE.COM/',
  });

  await assert.rejects(
    fixture.service.registerNewTenant(request),
    {
      code: 'TEST_TENANT_ID_SAVE_FAILURE',
    }
  );

  assert.equal(
    fixture.events.includes('tenant_created'),
    true
  );

  const result = await fixture.service.registerNewTenant(request);

  assert.equal(result.completed, true);
  assert.equal(result.tenant.id, 'tenant-1');
  assert.equal(
    result.tenant.frontendOrigin,
    'https://acme.example.com'
  );

  assert.equal(fixture.getCounts().tenantCreateCount, 1);
  assert.equal(fixture.getCounts().tenantOperationLookupCount, 2);
});

test('rejects recovery when the existing tenant has a different frontend origin', async () => {
  const fixture = createRegistrationFixture({
    failTenantIdSaveOnce: true,
  });

  const originalRequest = createNewTenantRequest({
    frontendOrigin: 'https://acme.example.com',
  });

  await assert.rejects(
    fixture.service.registerNewTenant(originalRequest),
    {
      code: 'TEST_TENANT_ID_SAVE_FAILURE',
    }
  );

  const conflictingRequest = createNewTenantRequest({
    frontendOrigin: 'https://other.example.com',
  });

  await assert.rejects(
    fixture.service.registerNewTenant(conflictingRequest),
    {
      code: 'TENANT_PROVISIONING_CONFLICT',
    }
  );

  assert.equal(fixture.getCounts().tenantCreateCount, 1);
  assert.equal(fixture.operation.status, 'failed');
});

test('rejects an invalid frontend origin before provisioning', async () => {
  const fixture = createRegistrationFixture();

  const request = createNewTenantRequest({
    frontendOrigin: 'https://acme.example.com/untrusted-path',
  });

  await assert.rejects(
    fixture.service.registerNewTenant(request),
    {
      name: 'TypeError',
      message: 'A valid HTTP(S) frontend origin is required',
    }
  );

  assert.deepEqual(fixture.getCounts(), {
    identityCreateCount: 0,
    identityFindCount: 0,
    identityOperationLookupCount: 0,
    tenantCreateCount: 0,
    tenantFindCount: 0,
    tenantOperationLookupCount: 0,
    assignmentCount: 0,
  });
});

test('explicit recovery resumes an abandoned failed registration', async () => {
  const fixture = createRegistrationFixture();

  const request = createNewTenantRequest({
    frontendOrigin: 'https://acme.example.com',
  });

  await assert.rejects(
    fixture.service.registerNewTenant(request),
    {
      code: 'TEST_ASSIGNMENT_FAILURE',
    }
  );

  let resolverCalls = 0;

  const results =
    await fixture.service.recoverPendingRegistrations({
      async resolveRequest(operation) {
        resolverCalls += 1;

        assert.equal(
          operation.operationId,
          fixture.operation.operationId
        );

        return request;
      },
    });

  assert.equal(resolverCalls, 1);
  assert.equal(results.length, 1);
  assert.equal(results[0].operationId, 'operation-1');
  assert.equal(results[0].recovered, true);
  assert.equal(results[0].status, 'completed');
  assert.equal(fixture.operation.status, 'completed');

  assert.equal(
    fixture.events.includes('tenant_created'),
    true
  );

  assert.deepEqual(fixture.getCounts(), {
    identityCreateCount: 1,
    identityFindCount: 1,
    identityOperationLookupCount: 1,
    tenantCreateCount: 1,
    tenantFindCount: 1,
    tenantOperationLookupCount: 1,
    assignmentCount: 2,
  });

  assert.ok(
    fixture.events.indexOf('membership_created') <
    fixture.events.indexOf('tenant_activated'),
    'Membership must be created before tenant activation'
  );
});

test('explicit recovery rejects a mismatched request fingerprint', async () => {
  const fixture = createRegistrationFixture();
  const request = createNewTenantRequest();

  const mismatchedRequest = {
    ...request,
    requestFingerprint: 'b'.repeat(64),
  };

  const results =
    await fixture.service.recoverPendingRegistrations({
      async resolveRequest() {
        return mismatchedRequest;
      },
    });

  assert.equal(results.length, 1);
  assert.equal(results[0].recovered, false);
  assert.equal(
    results[0].error.code,
    'RECOVERY_FINGERPRINT_MISMATCH'
  );

  assert.equal(fixture.operation.status, 'pending');

  assert.deepEqual(fixture.getCounts(), {
    identityCreateCount: 0,
    identityFindCount: 0,
    identityOperationLookupCount: 0,
    tenantCreateCount: 0,
    tenantFindCount: 0,
    tenantOperationLookupCount: 0,
    assignmentCount: 0,
  });
});

test('explicit recovery reports an unavailable original request safely', async () => {
  const fixture = createRegistrationFixture();

  const results =
    await fixture.service.recoverPendingRegistrations({
      async resolveRequest() {
        return null;
      },
    });

  assert.equal(results.length, 1);
  assert.equal(results[0].recovered, false);
  assert.equal(
    results[0].error.code,
    'RECOVERY_REQUEST_UNAVAILABLE'
  );

  assert.equal(fixture.operation.status, 'pending');

  assert.deepEqual(fixture.getCounts(), {
    identityCreateCount: 0,
    identityFindCount: 0,
    identityOperationLookupCount: 0,
    tenantCreateCount: 0,
    tenantFindCount: 0,
    tenantOperationLookupCount: 0,
    assignmentCount: 0,
  });
});

test('explicit recovery requires a request resolver', async () => {
  const fixture = createRegistrationFixture();

  await assert.rejects(
    fixture.service.recoverPendingRegistrations(),
    {
      name: 'TypeError',
      message: 'A registration request resolver is required for recovery',
    }
  );
});

test('RBAC initialization runs after membership and before tenant activation', async () => {
  let fixture;
  fixture = createRegistrationFixture({
    failAssignmentOnce: false,
    initializeRbac: async ({ tenantId }) => {
      assert.equal(tenantId, 'tenant-1');
      fixture.events.push('rbac_initialized');
    },
  });
  const result = await fixture.service.registerNewTenant(createNewTenantRequest());
  assert.equal(result.completed, true);
  assert.deepEqual(result.operation.steps.map(step => step.name), [
    'create_identity', 'create_tenant', 'assign_database', 'create_membership',
    'initialize_rbac', 'activate_tenant',
  ]);
  assert.ok(fixture.events.indexOf('membership_created') <
    fixture.events.indexOf('rbac_initialized'));
  assert.ok(fixture.events.indexOf('rbac_initialized') <
    fixture.events.indexOf('tenant_activated'));
});

test('RBAC initialization failure keeps tenant provisioning and is retryable', async () => {
  let attempts = 0;
  let fixture;
  fixture = createRegistrationFixture({
    failAssignmentOnce: false,
    initializeRbac: async () => {
      attempts += 1;
      if (attempts === 1) {
        throw Object.assign(new Error('seed failed'), { code: 'TEST_RBAC_FAILURE' });
      }
      fixture.events.push('rbac_initialized');
    },
  });
  const request = createNewTenantRequest();
  await assert.rejects(fixture.service.registerNewTenant(request),
    { code: 'TEST_RBAC_FAILURE' });
  assert.equal(fixture.operation.status, 'failed');
  assert.equal(fixture.events.includes('tenant_activated'), false);
  assert.equal(fixture.operation.steps.find(step => step.name === 'initialize_rbac').status, 'failed');

  const result = await fixture.service.registerNewTenant(request);
  assert.equal(result.completed, true);
  assert.equal(result.tenant.status, 'active');
  assert.equal(attempts, 2);
  assert.ok(fixture.events.indexOf('rbac_initialized') <
    fixture.events.indexOf('tenant_activated'));
});

// Keeps the crash test assertion focused on the fixture's public counters.
function identityCreatedCount(fixture) {
  return fixture.getCounts().identityCreateCount;
}
