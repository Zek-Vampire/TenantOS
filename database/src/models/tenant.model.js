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

    _internal: {
      database: {
        type: String,
        required: false,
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
  createTenantModel,
};
