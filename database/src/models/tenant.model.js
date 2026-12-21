'use strict';

const mongoose = require('mongoose');

const TENANT_SLUG_PATTERN = /^[a-z0-9]$|^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;

const tenantSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      minlength: 1,
      maxlength: 63,
      match: TENANT_SLUG_PATTERN,
      immutable: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
    },

    status: {
      type: String,
      required: true,
      enum: ['active', 'suspended', 'provisioning'],
      default: 'provisioning',
    },

    provisioningOperationId: {
      type: String,
      immutable: true,
      trim: true,
      minlength: 1,
      maxlength: 256,
    },

    _internal: {
      database: {
        type: String,
        required: false,
        trim: true,
        select: false,
      },
    },
  },
  {
    timestamps: true,
    versionKey: false,
    strict: true,
  }
);

tenantSchema.index({ slug: 1 }, { unique: true });

tenantSchema.index(
  { provisioningOperationId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provisioningOperationId: { $type: 'string' },
    },
  }
);

// Prevent multiple tenants from being assigned to the same database.
// Tenants without a database assignment are excluded from this index.
tenantSchema.index(
  { '_internal.database': 1 },
  {
    unique: true,
    partialFilterExpression: {
      '_internal.database': { $type: 'string' },
    },
  }
);

function createTenantModel(masterConnection) {
  if (!masterConnection || typeof masterConnection.model !== 'function') {
    throw new TypeError('A valid master database connection is required');
  }

  return (
    masterConnection.models.Tenant ||
    masterConnection.model('Tenant', tenantSchema)
  );
}

module.exports = {
  tenantSchema,
  createTenantModel,
};