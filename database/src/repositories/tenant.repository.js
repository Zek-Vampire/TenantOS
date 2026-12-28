'use strict';

const {
  normalizeFrontendOrigin,
} = require('../models/tenant.model');

function createTenantRepository({ Tenant }) {
  if (
    !Tenant ||
    typeof Tenant.findOne !== 'function'
  ) {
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

    if (tenant.frontendOrigin !== undefined) {
      record.frontendOrigin = tenant.frontendOrigin;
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

    const record = {
      id: String(tenant._id),
      status: tenant.status,
      _internal: {
        database: tenant._internal?.database,
      },
    };

    if (tenant.frontendOrigin !== undefined) {
      record.frontendOrigin = tenant.frontendOrigin;
    }

    return record;
  }

  async function updateFrontendOrigin({
    tenantId,
    frontendOrigin,
  } = {}) {
    if (
      typeof tenantId !== 'string' ||
      !/^\S{1,256}$/u.test(tenantId)
    ) {
      throw new TypeError('A valid tenant ID is required');
    }

    let update;

    if (frontendOrigin === undefined) {
      update = { $unset: { frontendOrigin: 1 } };
    } else {
      const normalized = normalizeFrontendOrigin(frontendOrigin);
      if (normalized === null) {
        throw new TypeError(
          'A valid frontend origin is required'
        );
      }

      update = { $set: { frontendOrigin: normalized } };
    }

    if (typeof Tenant.findOneAndUpdate !== 'function') {
      throw new TypeError(
        'Tenant model does not support frontend origin updates'
      );
    }

    const updated = await Tenant.findOneAndUpdate(
      { _id: tenantId, status: 'active' },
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

    const record = {
      id: String(updated._id),
      status: updated.status,
    };

    if (updated.slug) {
      record.slug = updated.slug;
    }

    if (updated.name) {
      record.name = updated.name;
    }

    if (updated.frontendOrigin !== undefined) {
      record.frontendOrigin = updated.frontendOrigin;
    }

    if (updated._internal?.database) {
      record._internal = {
        database: updated._internal.database,
      };
    }

    return record;
  }

  return {
    findBySlug,
    findById,
    updateFrontendOrigin,
  };
}

module.exports = {
  createTenantRepository,
};
