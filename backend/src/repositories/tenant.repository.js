'use strict';

const { isValidSlug } = require('../utils/tenant-slug');

// Defence in depth: the service validates the slug before any query. This guard
// makes sure a direct caller cannot pass a non-string (for example an object
// such as { $ne: null }) and turn it into a MongoDB query operator. It uses the
// same shared slug rule as the service and the validation helpers.

function createTenantRepository({ Tenant }) {
  if (!Tenant || typeof Tenant.findOne !== 'function') {
    throw new TypeError('A valid Tenant model is required');
  }

  async function findBySlug(slug) {
    if (!isValidSlug(slug)) {
      return null;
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

  return { findBySlug };
}

module.exports = {
  createTenantRepository,
};
