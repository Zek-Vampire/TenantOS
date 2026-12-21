
'use strict';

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

  function validateDatabase(database) {
    if (
      typeof database !== 'string' ||
      !database.trim() ||
      database !== database.trim() ||
      /[\x00-\x1f\x7f]/u.test(database)
    ) {
      throw new TypeError(
        'A valid tenant database assignment is required'
      );
    }

    return database;
  }

  function toTenantRecord(
    tenant,
    { expectedSlug, expectedTenantId } = {}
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

      if (expectedTenantId !== undefined) {
        return {
          id,
          status,
          _internal: {
            database,
          },
        };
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

  return {
    findBySlug,
    findById,
  };
}

module.exports = {
  createTenantRepository,
};
