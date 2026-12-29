'use strict';

const {
  normalizeFrontendOrigin,
} = require('../models/tenant.model');

const REGISTRATION_DISABLED_CODE = 'AUTH_CONFIGURATION_ERROR';

const NEW_TENANT_STEPS = [
  'create_identity',
  'create_tenant',
  'assign_database',
  'create_membership',
  'activate_tenant',
];

// Used only when the caller supplies an explicit RBAC initializer. RBAC must
// be seeded and verified before the tenant becomes active.
const NEW_TENANT_RBAC_STEPS = [
  'create_identity',
  'create_tenant',
  'assign_database',
  'create_membership',
  'initialize_rbac',
  'activate_tenant',
];

const EXISTING_TENANT_STEPS = [
  'create_identity',
  'verify_tenant',
  'create_membership',
];

function createRegistrationError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function validateRequiredString(value, fieldName, maxLength = 256) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > maxLength
  ) {
    throw new TypeError(`A valid ${fieldName} is required`);
  }

  return value.trim();
}

function validateRegistrationInput(input, type) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('A valid registration request is required');
  }

  const idempotencyKey = validateRequiredString(
    input.idempotencyKey,
    'idempotency key'
  );

  const requestFingerprint = input.requestFingerprint;

  if (
    typeof requestFingerprint !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(requestFingerprint)
  ) {
    throw new TypeError('A valid request fingerprint is required');
  }

  const email = input.email;

  if (
    typeof email !== 'string' ||
    !email.trim() ||
    email.length > 320
  ) {
    throw new TypeError('A valid email is required');
  }

  const name = input.name;

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 256 ||
    /[\x00-\x1f\x7f]/u.test(name)
  ) {
    throw new TypeError('A valid name is required');
  }

  if (
    typeof input.passwordHash !== 'string' ||
    !input.passwordHash.trim()
  ) {
    throw new TypeError('A valid password hash is required');
  }

  const role = validateRequiredString(input.role, 'membership role', 64);

  if (type === 'new_tenant') {
    let frontendOrigin;

    if (input.frontendOrigin !== undefined) {
      frontendOrigin = normalizeFrontendOrigin(
        input.frontendOrigin
      );

      if (!frontendOrigin) {
        throw new TypeError(
          'A valid HTTP(S) frontend origin is required'
        );
      }
    }

    return {
      idempotencyKey,
      requestFingerprint,
      email: email.trim(),
      name: name.trim(),
      passwordHash: input.passwordHash,
      role,
      slug: validateRequiredString(input.slug, 'tenant slug', 64),
      tenantName: validateRequiredString(
        input.tenantName,
        'tenant name',
        256
      ),
      ...(frontendOrigin !== undefined
        ? { frontendOrigin }
        : {}),
    };
  }

  return {
    idempotencyKey,
    requestFingerprint,
    email: email.trim(),
    name: name.trim(),
    passwordHash: input.passwordHash,
    role,
    tenantId: validateRequiredString(input.tenantId, 'tenant ID'),
  };
}

function isStepCompleted(operation, stepName) {
  if (!Array.isArray(operation.steps)) {
    return false;
  }

  const step = operation.steps.find(
    (item) => item.name === stepName
  );

  return step?.status === 'completed';
}

function createRegistrationService({
  provisioningOperationRepository,
  identityRepository,
  tenantRepository,
  getTenantModels,
  getProvisioningTenantModels,
  createMembershipRepository,
  initializeRbac,
  workerId,
  leaseDurationMs = 120000,
  clock = () => new Date(),
} = {}) {
  if (
    !provisioningOperationRepository ||
    typeof provisioningOperationRepository.createOrGet !== 'function' ||
    typeof provisioningOperationRepository.acquireLease !== 'function' ||
    typeof provisioningOperationRepository.renewLease !== 'function' ||
    typeof provisioningOperationRepository.releaseLease !== 'function' ||
    typeof provisioningOperationRepository.markStepInProgress !== 'function' ||
    typeof provisioningOperationRepository.markStepCompleted !== 'function' ||
    typeof provisioningOperationRepository.markStepFailed !== 'function' ||
    typeof provisioningOperationRepository.saveResourceIds !== 'function' ||
    typeof provisioningOperationRepository.markCompleted !== 'function'
  ) {
    throw new TypeError('A valid provisioning operation repository is required');
  }

  if (
    !identityRepository ||
    typeof identityRepository.createForRegistration !== 'function' ||
    typeof identityRepository.findByRegistrationOperationId !== 'function' ||
    typeof identityRepository.findById !== 'function'
  ) {
    throw new TypeError('A valid identity repository is required');
  }

  if (
    !tenantRepository ||
    typeof tenantRepository.findById !== 'function' ||
    typeof tenantRepository.findByProvisioningOperationId !== 'function' ||
    typeof tenantRepository.createForProvisioning !== 'function' ||
    typeof tenantRepository.assignDatabaseForProvisioning !== 'function' ||
    typeof tenantRepository.activateForProvisioning !== 'function'
  ) {
    throw new TypeError('A valid tenant repository is required');
  }

  if (typeof getTenantModels !== 'function') {
    throw new TypeError('A tenant model provider is required');
  }

  if (typeof getProvisioningTenantModels !== 'function') {
    throw new TypeError('A provisioning tenant model provider is required');
  }

  if (typeof createMembershipRepository !== 'function') {
    throw new TypeError('A membership repository factory is required');
  }

  if (initializeRbac !== undefined && typeof initializeRbac !== 'function') {
    throw new TypeError('A valid RBAC initializer is required');
  }

  const validatedWorkerId = validateRequiredString(
    workerId,
    'registration worker ID',
    200
  );

  if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs <= 0) {
    throw new TypeError('A positive lease duration is required');
  }

  if (typeof clock !== 'function') {
    throw new TypeError('A valid clock function is required');
  }

  function now() {
    const value = clock();

    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      throw new TypeError('The registration clock returned an invalid date');
    }

    return value;
  }

  function assertLeaseResult(result, action) {
    if (!result) {
      throw createRegistrationError(
        'PROVISIONING_LEASE_LOST',
        `The provisioning lease was lost while attempting to ${action}`
      );
    }

    return result;
  }

  async function renewLease(operation) {
    const renewed = await provisioningOperationRepository.renewLease({
      operationId: operation.operationId,
      leaseOwner: validatedWorkerId,
      leaseToken: operation.leaseToken,
      now: now(),
      leaseDurationMs,
    });

    return assertLeaseResult(renewed, 'renew the lease');
  }

  async function runStep(operation, stepName, action) {
    if (isStepCompleted(operation, stepName)) {
      return undefined;
    }

    await renewLease(operation);

    const started = await provisioningOperationRepository.markStepInProgress({
      operationId: operation.operationId,
      stepName,
      leaseOwner: validatedWorkerId,
      leaseToken: operation.leaseToken,
      now: now(),
    });

    assertLeaseResult(started, `start step ${stepName}`);

    try {
      const result = await action();

      await renewLease(operation);

      const completed =
        await provisioningOperationRepository.markStepCompleted({
          operationId: operation.operationId,
          stepName,
          leaseOwner: validatedWorkerId,
          leaseToken: operation.leaseToken,
          now: now(),
        });

      assertLeaseResult(completed, `complete step ${stepName}`);

      return result;
    } catch (error) {
      try {
        await provisioningOperationRepository.markStepFailed({
          operationId: operation.operationId,
          stepName,
          leaseOwner: validatedWorkerId,
          leaseToken: operation.leaseToken,
          now: now(),
          error: {
            code:
              typeof error?.code === 'string'
                ? error.code
                : 'PROVISIONING_STEP_FAILED',
            message:
              typeof error?.message === 'string'
                ? error.message
                : 'Provisioning step failed',
          },
        });
      } catch {
        // A later explicit recovery attempt can retry the operation.
      }

      throw error;
    }
  }

  async function saveResourceIds(operation, resourceIds) {
    const saved = await provisioningOperationRepository.saveResourceIds({
      operationId: operation.operationId,
      ...resourceIds,
      leaseOwner: validatedWorkerId,
      leaseToken: operation.leaseToken,
      now: now(),
    });

    assertLeaseResult(saved, 'save provisioning resource IDs');
  }

  function assertIdentityMatchesRequest(identity, input) {
    if (
      !identity?.id ||
      typeof identity.email !== 'string' ||
      identity.email.trim().toLowerCase() !== input.email.trim().toLowerCase() ||
      identity.name !== input.name
    ) {
      throw createRegistrationError(
        'IDENTITY_PROVISIONING_CONFLICT',
        'The identity associated with this registration operation does not match the original request'
      );
    }

    return identity;
  }

  function assertTenantMatchesRequest(tenant, input) {
    if (
      !tenant?.id ||
      tenant.slug !== input.slug ||
      tenant.name !== input.tenantName ||
      (
        input.frontendOrigin !== undefined &&
        tenant.frontendOrigin !== input.frontendOrigin
      )
    ) {
      throw createRegistrationError(
        'TENANT_PROVISIONING_CONFLICT',
        'The tenant associated with this registration operation does not match the original request'
      );
    }

    return tenant;
  }

  async function createIdentity(operation, input) {
    // A resource may have been created immediately before a process crash,
    // leaving its ID unsaved in the provisioning operation.
    let identity =
      await identityRepository.findByRegistrationOperationId({
        operationId: operation.operationId,
      });

    if (identity) {
      assertIdentityMatchesRequest(identity, input);
    } else {
      identity = await identityRepository.createForRegistration({
        operationId: operation.operationId,
        email: input.email,
        name: input.name,
        passwordHash: input.passwordHash,
      });

      assertIdentityMatchesRequest(identity, input);
    }

    await saveResourceIds(operation, {
      identityId: identity.id,
    });

    return identity;
  }

  async function loadIdentity(operation) {
    if (!operation.identityId) {
      throw createRegistrationError(
        'PROVISIONING_IDENTITY_ID_MISSING',
        'The completed identity step has no saved identity ID'
      );
    }

    const identity = await identityRepository.findById({
      userId: operation.identityId,
    });

    if (!identity) {
      throw createRegistrationError(
        'PROVISIONING_IDENTITY_NOT_FOUND',
        'The identity recorded by the provisioning operation was not found'
      );
    }

    return identity;
  }

  async function loadTenant(operation) {
    if (!operation.tenantId) {
      throw createRegistrationError(
        'PROVISIONING_TENANT_ID_MISSING',
        'The completed tenant step has no saved tenant ID'
      );
    }

    const tenant = await tenantRepository.findById({
      tenantId: operation.tenantId,
    });

    if (!tenant) {
      throw createRegistrationError(
        'PROVISIONING_TENANT_NOT_FOUND',
        'The tenant recorded by the provisioning operation was not found'
      );
    }

    return tenant;
  }

  async function getMembershipRepository(tenant, provisioning) {
    const models = provisioning
      ? await getProvisioningTenantModels(tenant)
      : await getTenantModels(tenant);

    if (!models || !models.Membership) {
      throw createRegistrationError(
        'MEMBERSHIP_MODEL_UNAVAILABLE',
        'The tenant Membership model is unavailable'
      );
    }

    return createMembershipRepository({
      Membership: models.Membership,
      tenantId: tenant.id,
    });
  }

  async function executeNewTenant(operation, input) {
    let identity;
    let tenant;

    if (isStepCompleted(operation, 'create_identity')) {
      identity = await loadIdentity(operation);
    } else {
      await runStep(operation, 'create_identity', async () => {
        identity = await createIdentity(operation, input);
      });
    }

    if (
      isStepCompleted(operation, 'create_tenant') ||
      isStepCompleted(operation, 'assign_database') ||
      isStepCompleted(operation, 'create_membership') ||
      isStepCompleted(operation, 'initialize_rbac') ||
      isStepCompleted(operation, 'activate_tenant')
    ) {
      tenant = await loadTenant(operation);
    } else {
      await runStep(operation, 'create_tenant', async () => {
        // Reuse a tenant created before a crash even if its ID was not saved.
        tenant =
          await tenantRepository.findByProvisioningOperationId({
            operationId: operation.operationId,
          });

        if (tenant) {
          assertTenantMatchesRequest(tenant, input);
        } else {
          tenant = await tenantRepository.createForProvisioning({
            operationId: operation.operationId,
            slug: input.slug,
            name: input.tenantName,
            ...(input.frontendOrigin !== undefined
              ? { frontendOrigin: input.frontendOrigin }
              : {}),
          });

          assertTenantMatchesRequest(tenant, input);
        }

        await saveResourceIds(operation, {
          tenantId: tenant.id,
        });
      });
    }

    if (!isStepCompleted(operation, 'assign_database')) {
      await runStep(operation, 'assign_database', async () => {
        tenant = await tenantRepository.assignDatabaseForProvisioning({
          operationId: operation.operationId,
          tenantId: tenant.id,
        });
      });
    }

    if (!isStepCompleted(operation, 'create_membership')) {
      await runStep(operation, 'create_membership', async () => {
        const membershipRepository = await getMembershipRepository(
          tenant,
          true
        );

        await membershipRepository.createForProvisioning({
          tenantId: tenant.id,
          userId: identity.id,
          role: input.role,
        });
      });
    }

    if (typeof initializeRbac === 'function' &&
        !isStepCompleted(operation, 'initialize_rbac')) {
      await runStep(operation, 'initialize_rbac', async () => {
        await initializeRbac({ tenantId: tenant.id });
      });
    }

    // Never activate a new tenant before its membership and RBAC exist.
    if (!isStepCompleted(operation, 'activate_tenant')) {
      await runStep(operation, 'activate_tenant', async () => {
        tenant = await tenantRepository.activateForProvisioning({
          operationId: operation.operationId,
          tenantId: tenant.id,
        });
      });
    }

    return {
      identity,
      tenant,
    };
  }

  async function executeExistingTenant(operation, input) {
    let identity;
    let tenant;

    if (isStepCompleted(operation, 'create_identity')) {
      identity = await loadIdentity(operation);
    } else {
      await runStep(operation, 'create_identity', async () => {
        identity = await createIdentity(operation, input);
      });
    }

    if (isStepCompleted(operation, 'verify_tenant')) {
      tenant = await loadTenant(operation);
    } else {
      await runStep(operation, 'verify_tenant', async () => {
        tenant = await tenantRepository.findById({
          tenantId: input.tenantId,
        });

        if (!tenant || tenant.status !== 'active') {
          throw createRegistrationError(
            'TENANT_NOT_AVAILABLE',
            'The requested tenant does not exist or is not active'
          );
        }

        await saveResourceIds(operation, {
          tenantId: tenant.id,
        });
      });
    }

    if (!isStepCompleted(operation, 'create_membership')) {
      await runStep(operation, 'create_membership', async () => {
        const membershipRepository = await getMembershipRepository(
          tenant,
          false
        );

        await membershipRepository.createForProvisioning({
          tenantId: tenant.id,
          userId: identity.id,
          role: input.role,
        });
      });
    }

    return {
      identity,
      tenant,
    };
  }

  async function executeRegistration(type, input) {
    const steps =
      type === 'new_tenant'
        ? (typeof initializeRbac === 'function'
          ? NEW_TENANT_RBAC_STEPS
          : NEW_TENANT_STEPS)
        : EXISTING_TENANT_STEPS;

    const { operation } =
      await provisioningOperationRepository.createOrGet({
        idempotencyKey: input.idempotencyKey,
        requestFingerprint: input.requestFingerprint,
        type,
        steps: steps.map((name) => ({ name })),
        ...(type === 'existing_tenant'
          ? { tenantId: input.tenantId }
          : {}),
      });

    if (operation.status === 'terminal_failed') {
      throw createRegistrationError(
        'PROVISIONING_TERMINAL_FAILURE',
        'This registration operation has permanently failed'
      );
    }

    if (operation.status === 'completed') {
      const identity = await loadIdentity(operation);
      const tenant = await loadTenant(operation);

      return {
        operation,
        completed: true,
        identity,
        tenant,
      };
    }

    const leasedOperation =
      await provisioningOperationRepository.acquireLease({
        operationId: operation.operationId,
        leaseOwner: validatedWorkerId,
        now: now(),
        leaseDurationMs,
      });

    if (!leasedOperation) {
      throw createRegistrationError(
        'PROVISIONING_OPERATION_BUSY',
        'This registration operation is already being processed'
      );
    }

    try {
      const result =
        type === 'new_tenant'
          ? await executeNewTenant(leasedOperation, input)
          : await executeExistingTenant(leasedOperation, input);

      const completed =
        await provisioningOperationRepository.markCompleted({
          operationId: leasedOperation.operationId,
          leaseOwner: validatedWorkerId,
          leaseToken: leasedOperation.leaseToken,
          now: now(),
        });

      assertLeaseResult(completed, 'complete the registration operation');

      return {
        operation: completed,
        completed: true,
        ...result,
      };
    } catch (error) {
      try {
        await provisioningOperationRepository.releaseLease({
          operationId: leasedOperation.operationId,
          leaseOwner: validatedWorkerId,
          leaseToken: leasedOperation.leaseToken,
          now: now(),
        });
      } catch {
        // A later explicit recovery can acquire an available lease.
      }

      throw error;
    }
  }

  async function registerNewTenant(request) {
    const input = validateRegistrationInput(request, 'new_tenant');

    return executeRegistration('new_tenant', input);
  }

  async function registerExistingTenant(request) {
    const input = validateRegistrationInput(request, 'existing_tenant');

    return executeRegistration('existing_tenant', input);
  }

  async function recoverPendingRegistrations({
    resolveRequest,
    limit = 50,
  } = {}) {
    if (typeof resolveRequest !== 'function') {
      throw new TypeError(
        'A registration request resolver is required for recovery'
      );
    }

    if (typeof provisioningOperationRepository.findRecoverable !== 'function') {
      throw new TypeError(
        'The provisioning operation repository does not support recovery'
      );
    }

    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new TypeError('A positive recovery limit is required');
    }

    const operations =
      await provisioningOperationRepository.findRecoverable({
        now: now(),
        limit,
      });

    if (!Array.isArray(operations)) {
      throw createRegistrationError(
        'INVALID_RECOVERY_RESULT',
        'The provisioning repository returned an invalid recovery result'
      );
    }

    const results = [];

    for (const operation of operations) {
      try {
        const request = await resolveRequest(operation);

        if (!request || typeof request !== 'object') {
          throw createRegistrationError(
            'RECOVERY_REQUEST_UNAVAILABLE',
            'The original registration request could not be retrieved'
          );
        }

        if (request.idempotencyKey !== operation.idempotencyKey) {
          throw createRegistrationError(
            'RECOVERY_IDEMPOTENCY_MISMATCH',
            'The recovered request does not match the operation idempotency key'
          );
        }

        if (
          request.requestFingerprint !== operation.requestFingerprint
        ) {
          throw createRegistrationError(
            'RECOVERY_FINGERPRINT_MISMATCH',
            'The recovered request does not match the original request fingerprint'
          );
        }

        let result;

        if (operation.type === 'new_tenant') {
          result = await registerNewTenant(request);
        } else if (operation.type === 'existing_tenant') {
          result = await registerExistingTenant(request);
        } else {
          throw createRegistrationError(
            'INVALID_RECOVERY_OPERATION_TYPE',
            'The recovery operation has an unsupported registration type'
          );
        }

        results.push({
          operationId: operation.operationId,
          recovered: result.completed === true,
          status: result.operation.status,
        });
      } catch (error) {
        results.push({
          operationId: operation.operationId,
          recovered: false,
          error: {
            code:
              typeof error?.code === 'string'
                ? error.code
                : 'PROVISIONING_RECOVERY_FAILED',
            message:
              typeof error?.message === 'string'
                ? error.message
                : 'Registration recovery failed',
          },
        });
      }
    }

    return results;
  }

  return {
    registerNewTenant,
    registerExistingTenant,
    recoverPendingRegistrations,
  };
}

// Public registration deliberately remains disabled.
// The Saga service is not exposed through this function.
async function withRegistration() {
  throw createRegistrationError(
    REGISTRATION_DISABLED_CODE,
    'Public registration is disabled until the recoverable provisioning workflow is tested and approved'
  );
}

module.exports = {
  REGISTRATION_DISABLED_CODE,
  NEW_TENANT_STEPS,
  NEW_TENANT_RBAC_STEPS,
  EXISTING_TENANT_STEPS,
  createRegistrationService,
  withRegistration,
};
