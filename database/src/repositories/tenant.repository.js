
'use strict';

const { createHash } = require('node:crypto');
const {
  normalizeFrontendOrigin,
} = require('../models/tenant.model');

const TENANT_SLUG_PATTERN =
  /^[a-z0-9]$|^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;

const TENANT_STATUSES = [
  'active',
  'suspended',
  'provisioning',
];

function createTenantRepository({ Tenant } = {}) {
  if (
    !Tenant ||
    typeof Tenant.findOne !== 'function'
  ) {
    throw new TypeError('A valid Tenant model is required');
  }

  function validateTenantId(id) {
    if (id === null || id === undefined) {
      throw new TypeError('A valid tenant ID is required');
    }

    const normalizedId = String(id);

    if (!/^\S{1,256}$/u.test(normalizedId)) {
      throw new TypeError('A valid tenant ID is required');
    }

    return normalizedId;
  }

  function validateOperationId(operationId) {
    if (
      typeof operationId !== 'string' ||
      !/^\S{1,256}$/u.test(operationId)
    ) {
      throw new TypeError(
        'A valid provisioning operation ID is required'
      );
    }

    return operationId;
  }

  function validateSlug(slug) {
    if (
      typeof slug !== 'string' ||
      !TENANT_SLUG_PATTERN.test(slug)
    ) {
      throw new TypeError('A valid tenant slug is required');
    }

    return slug;
  }

  function validateName(name) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      /[\x00-\x1f\x7f]/u.test(name)
    ) {
      throw new TypeError('A valid tenant name is required');
    }

    return name.trim();
  }

  function validateStatus(status) {
    if (!TENANT_STATUSES.includes(status)) {
      throw new TypeError('A valid tenant status is required');
    }

    return status;
  }

  function validateFrontendOrigin(frontendOrigin) {
    if (frontendOrigin === undefined) {
      return undefined;
    }

    const normalizedOrigin =
      normalizeFrontendOrigin(frontendOrigin);

    if (!normalizedOrigin) {
      throw new TypeError(
        'A valid HTTP(S) frontend origin is required'
      );
    }

    return normalizedOrigin;
  }

  function validateDatabase(database) {
    if (
      typeof database !== 'string' ||
      !database.trim() ||
      database !== database.trim() ||
      /[\x00-\x1f\x7f]/u.test(database) ||
      /[\/\\."$*<>:|?]/u.test(database)
    ) {
      throw new TypeError(
        'A valid tenant database assignment is required'
      );
    }

    return database;
  }

  function createDatabaseName(tenantId) {
    const normalizedTenantId = validateTenantId(tenantId);

    const suffix = createHash('sha256')
      .update(normalizedTenantId)
      .digest('hex')
      .slice(0, 24);

    return `tenant_${suffix}`;
  }

  function createAssignmentConflict(message, cause) {
    const error = new Error(message);
    error.code = 'TENANT_DATABASE_ASSIGNMENT_CONFLICT';

    if (cause) {
      error.cause = cause;
    }

    return error;
  }

  function createActivationConflict(message) {
    const error = new Error(message);
    error.code = 'TENANT_ACTIVATION_CONFLICT';
    return error;
  }

  function toTenantRecord(
    tenant,
    {
      expectedSlug,
      expectedTenantId,
      includeDetails = false,
    } = {}
  ) {
    if (!tenant) {
      return null;
    }

    try {
      const id = validateTenantId(tenant._id);
      const status = validateStatus(tenant.status);

      if (
        expectedTenantId !== undefined &&
        id !== expectedTenantId
      ) {
        throw new TypeError(
          'Tenant ID does not match the requested tenant'
        );
      }

      const database = tenant._internal?.database;

      if (database !== undefined) {
        validateDatabase(database);
      }

      const frontendOrigin =
        tenant.frontendOrigin === undefined
          ? undefined
          : validateFrontendOrigin(tenant.frontendOrigin);

      if (expectedTenantId !== undefined && !includeDetails) {
        const record = {
          id,
          status,
        };

        if (frontendOrigin !== undefined) {
          record.frontendOrigin = frontendOrigin;
        }

        if (database !== undefined) {
          record._internal = {
            database,
          };
        }

        return record;
      }

      const slug = validateSlug(tenant.slug);
      const name = validateName(tenant.name);

      if (
        expectedSlug !== undefined &&
        slug !== expectedSlug
      ) {
        throw new TypeError(
          'Tenant slug does not match the requested tenant'
        );
      }

      const record = {
        id,
        slug,
        name,
        status,
      };

      if (frontendOrigin !== undefined) {
        record.frontendOrigin = frontendOrigin;
      }

      if (database !== undefined) {
        record._internal = {
          database,
        };
      }

      return record;
    } catch (error) {
      const malformedError = new Error(
        'Malformed tenant record'
      );

      malformedError.code = 'INVALID_TENANT_RECORD';
      malformedError.cause = error;

      throw malformedError;
    }
  }

  async function findBySlug(slug) {
    const normalizedSlug = validateSlug(slug);

    const tenant = await Tenant.findOne({
      slug: normalizedSlug,
    })
      .select('+_internal.database')
      .lean();

    return toTenantRecord(tenant, {
      expectedSlug: normalizedSlug,
    });
  }

  async function findById({ tenantId } = {}) {
    const normalizedTenantId = validateTenantId(tenantId);

    const tenant = await Tenant.findOne({
      _id: normalizedTenantId,
    })
      .select('+_internal.database')
      .lean();

    return toTenantRecord(tenant, {
      expectedTenantId: normalizedTenantId,
    });
  }

  async function findByProvisioningOperationId({
    operationId,
  } = {}) {
    const normalizedOperationId =
      validateOperationId(operationId);

    const tenant = await Tenant.findOne({
      provisioningOperationId: normalizedOperationId,
    })
      .select('+_internal.database')
      .lean();

    if (!tenant) {
      return null;
    }

    if (
      tenant.provisioningOperationId !== normalizedOperationId
    ) {
      const error = new Error(
        'Tenant provisioning operation does not match'
      );

      error.code = 'INVALID_TENANT_RECORD';

      throw error;
    }

    const record = toTenantRecord(tenant);

    if (record.status !== 'provisioning') {
      const error = new Error(
        'Tenant is not in provisioning status'
      );

      error.code = 'TENANT_PROVISIONING_CONFLICT';

      throw error;
    }

    return record;
  }

  async function createForProvisioning({
    operationId,
    slug,
    name,
    frontendOrigin,
  } = {}) {
    const normalizedOperationId =
      validateOperationId(operationId);

    const normalizedSlug = validateSlug(slug);
    const normalizedName = validateName(name);
    const normalizedFrontendOrigin =
      validateFrontendOrigin(frontendOrigin);

    if (typeof Tenant.create !== 'function') {
      throw new TypeError(
        'Tenant model does not support tenant creation'
      );
    }

    const data = {
      provisioningOperationId: normalizedOperationId,
      slug: normalizedSlug,
      name: normalizedName,
      status: 'provisioning',
    };

    if (normalizedFrontendOrigin !== undefined) {
      data.frontendOrigin = normalizedFrontendOrigin;
    }

    try {
      const created = await Tenant.create(data);

      if (
        created.provisioningOperationId !== normalizedOperationId
      ) {
        const error = new Error(
          'Created tenant has an unexpected provisioning operation ID'
        );

        error.code = 'INVALID_TENANT_RECORD';

        throw error;
      }

      const record = toTenantRecord(created, {
        expectedSlug: normalizedSlug,
      });

      if (record.status !== 'provisioning') {
        const error = new Error(
          'New tenant was not created in provisioning status'
        );

        error.code = 'TENANT_PROVISIONING_CONFLICT';

        throw error;
      }

      return record;
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }

      const existing =
        await findByProvisioningOperationId({
          operationId: normalizedOperationId,
        });

      if (!existing) {
        const duplicateError = new Error(
          'Tenant slug or provisioning operation already exists'
        );

        duplicateError.code = 'DUPLICATE';
        duplicateError.cause = error;

        throw duplicateError;
      }

      if (
        existing.slug !== normalizedSlug ||
        existing.name !== normalizedName ||
        (
          normalizedFrontendOrigin !== undefined &&
          existing.frontendOrigin !== normalizedFrontendOrigin
        )
      ) {
        const conflictError = new Error(
          'Provisioning operation is associated with different tenant details'
        );

        conflictError.code = 'TENANT_PROVISIONING_CONFLICT';
        conflictError.cause = error;

        throw conflictError;
      }

      return existing;
    }
  }

  async function updateFrontendOrigin(input = {}) {
    const { tenantId, frontendOrigin } = input;

    const normalizedTenantId =
      validateTenantId(tenantId);

    // An omitted property is invalid. An explicitly supplied
    // undefined value requests removal of the configured origin.

    if (!Object.hasOwn(input, 'frontendOrigin')) {
      throw new TypeError(
        'A valid frontend origin is required'
      );
    }

    const normalizedFrontendOrigin =
      frontendOrigin === undefined
        ? undefined
        : normalizeFrontendOrigin(frontendOrigin);

    if (
      frontendOrigin !== undefined &&
      !normalizedFrontendOrigin
    ) {
      throw new TypeError(
        'A valid frontend origin is required'
      );
    }

    if (typeof Tenant.findOneAndUpdate !== 'function') {
      throw new TypeError(
        'Tenant model does not support frontend origin updates'
      );
    }

    const current = await findById({
      tenantId: normalizedTenantId,
    });

    if (
      !current ||
      current.status !== 'active' ||
      !current._internal?.database
    ) {
      return null;
    }

    const verifiedDatabase = validateDatabase(
      current._internal.database
    );

    const update =
      normalizedFrontendOrigin === undefined
        ? { $unset: { frontendOrigin: 1 } }
        : {
            $set: {
              frontendOrigin: normalizedFrontendOrigin,
            },
          };

    // Keep the active status and exact database binding in
    // the atomic write predicate to prevent lifecycle races.

    const updated = await Tenant.findOneAndUpdate(
      {
        _id: normalizedTenantId,
        status: 'active',
        '_internal.database': verifiedDatabase,
      },
      update,
      {
        returnDocument: 'after',
        runValidators: true,
      }
    )
      .select('+_internal.database')
      .lean();

    if (!updated) {
      return null;
    }

    return toTenantRecord(updated, {
      expectedTenantId: normalizedTenantId,
      includeDetails: true,
    });
  }

  async function assignDatabaseForProvisioning({
    operationId,
    tenantId,
  } = {}) {
    const normalizedOperationId =
      validateOperationId(operationId);

    const normalizedTenantId =
      validateTenantId(tenantId);

    if (typeof Tenant.findOneAndUpdate !== 'function') {
      throw new TypeError(
        'Tenant model does not support atomic database assignment'
      );
    }

    const database = createDatabaseName(normalizedTenantId);

    const filter = {
      _id: normalizedTenantId,
      provisioningOperationId: normalizedOperationId,
      status: 'provisioning',
      $or: [
        { '_internal.database': { $exists: false } },
        { '_internal.database': null },
        { '_internal.database': '' },
        { '_internal.database': database },
      ],
    };

    let updated;

    try {
      updated = await Tenant.findOneAndUpdate(
        filter,
        {
          $set: {
            '_internal.database': database,
          },
        },
        {
          returnDocument: 'after',
          runValidators: true,
        }
      )
        .select('+_internal.database')
        .lean();
    } catch (error) {
      if (error?.code === 11000) {
        throw createAssignmentConflict(
          'The tenant database is already assigned to another tenant',
          error
        );
      }

      throw error;
    }

    if (updated) {
      if (
        updated.provisioningOperationId !==
        normalizedOperationId
      ) {
        throw createAssignmentConflict(
          'Tenant provisioning operation does not match'
        );
      }

      const record = toTenantRecord(updated, {
        expectedTenantId: normalizedTenantId,
      });

      if (
        record.status !== 'provisioning' ||
        record._internal?.database !== database
      ) {
        throw createAssignmentConflict(
          'Tenant database assignment was not persisted as expected'
        );
      }

      return record;
    }

    const existing = await findByProvisioningOperationId({
      operationId: normalizedOperationId,
    });

    if (!existing || existing.id !== normalizedTenantId) {
      throw createAssignmentConflict(
        'Tenant could not be found for this provisioning operation'
      );
    }

    if (existing._internal?.database === database) {
      return existing;
    }

    throw createAssignmentConflict(
      'Tenant already has a different database assignment or is no longer provisioning'
    );
  }

  async function activateForProvisioning({
    operationId,
    tenantId,
  } = {}) {
    const normalizedOperationId =
      validateOperationId(operationId);

    const normalizedTenantId =
      validateTenantId(tenantId);

    if (typeof Tenant.findOneAndUpdate !== 'function') {
      throw new TypeError(
        'Tenant model does not support atomic activation'
      );
    }

    const filter = {
      _id: normalizedTenantId,
      provisioningOperationId: normalizedOperationId,
      status: { $in: ['provisioning', 'active'] },
      '_internal.database': {
        $type: 'string',
        $ne: '',
      },
    };

    const updated = await Tenant.findOneAndUpdate(
      filter,
      {
        $set: {
          status: 'active',
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    )
      .select('+_internal.database')
      .lean();

    if (updated) {
      if (
        updated.provisioningOperationId !== normalizedOperationId
      ) {
        throw createActivationConflict(
          'Tenant provisioning operation does not match'
        );
      }

      const record = toTenantRecord(updated, {
        expectedTenantId: normalizedTenantId,
      });

      if (
        record.status !== 'active' ||
        !record._internal?.database
      ) {
        throw createActivationConflict(
          'Tenant activation was not persisted correctly'
        );
      }

      return record;
    }

    const existing = await Tenant.findOne({
      _id: normalizedTenantId,
      provisioningOperationId: normalizedOperationId,
    })
      .select('+_internal.database')
      .lean();

    if (
      existing &&
      existing.status === 'active' &&
      existing._internal?.database
    ) {
      return toTenantRecord(existing, {
        expectedTenantId: normalizedTenantId,
      });
    }

    throw createActivationConflict(
      'Tenant cannot be activated without a valid provisioning operation and database assignment'
    );
  }

  return {
    findBySlug,
    findById,
    findByProvisioningOperationId,
    createForProvisioning,
    updateFrontendOrigin,
    assignDatabaseForProvisioning,
    activateForProvisioning,
  };
}

module.exports = {
  createTenantRepository,
};
