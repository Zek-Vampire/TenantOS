'use strict';

function createTenantRepository({ Tenant }) {
  if (!Tenant || typeof Tenant.findOne !== 'function') {
    throw new TypeError('A valid Tenant model is required');
  }

  async function findBySlug(slug) {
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

  return { findBySlug };
}

module.exports = {
  createTenantRepository,
};
