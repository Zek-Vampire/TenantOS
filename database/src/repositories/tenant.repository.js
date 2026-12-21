'use strict';

const TENANT_SLUG_PATTERN =
  /^[a-z0-9]$|^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;

function createTenantRepository({ Tenant }) {
  if (
    !Tenant ||
    typeof Tenant.findOne !== 'function'
  ) {
    throw new TypeError('A valid Tenant model is required');
  }

  async function findBySlug(slug) {
    if (
      typeof slug !== 'string' ||
      !TENANT_SLUG_PATTERN.test(slug)
    ) {
      throw new TypeError('A valid tenant slug is required');
    }

    const tenant = await Tenant.findOne({ slug })
      .select('+_internal.database')
      .lean();

    if (!tenant) {
      return null;
    }

    const record = {
      id: String(tenant._id),
      slug: tenant.slug,
      name: tenant.name,
      status: tenant.status,
    };

    if (tenant._internal?.database) {
      record._internal = {
        database: tenant._internal.database,
      };
    }

    return record;
  }

  async function findById({ tenantId } = {}) {
    if (
      typeof tenantId !== 'string' ||
      !/^\S{1,256}$/u.test(tenantId)
    ) {
      throw new TypeError('A valid tenant ID is required');
    }

    const tenant = await Tenant.findOne({ _id: tenantId })
      .select('+_internal.database')
      .lean();

    if (!tenant) {
      return null;
    }

    return {
      id: String(tenant._id),
      status: tenant.status,
      _internal: {
        database: tenant._internal?.database,
      },
    };
  }

  return {
    findBySlug,
    findById,
  };
}

module.exports = {
  createTenantRepository,
};
