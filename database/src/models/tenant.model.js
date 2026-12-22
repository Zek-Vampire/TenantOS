'use strict';

const mongoose = require('mongoose');

const TENANT_SLUG_PATTERN = /^[a-z0-9]$|^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;

function normalizeFrontendOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  const trimmedValue = value.trim();

  // Reject credentials, including empty credentials such as https://@example.com.
  const authority = trimmedValue.match(/^https?:\/\/([^/?#]*)/i);

  if (!authority || authority[1].includes('@')) {
    return null;
  }

  let url;

  try {
    url = new URL(trimmedValue);
  } catch {
    return null;
  }

  if (
    url.protocol !== 'http:' &&
    url.protocol !== 'https:'
  ) {
    return null;
  }

  if (
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    url.hostname.includes('*') ||
    url.origin === 'null'
  ) {
    return null;
  }

  return url.origin;
}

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

    frontendOrigin: {
      type: String,
      required: false,
      set(value) {
        if (value === undefined || value === null) {
          return value;
        }

        return normalizeFrontendOrigin(value) || value;
      },
      validate: {
        validator(value) {
          return (
            value === undefined ||
            value === null ||
            normalizeFrontendOrigin(value) === value
          );
        },
        message:
          'Frontend origin must be a valid normalized HTTP(S) origin without credentials, path, query, or fragment',
      },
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
  normalizeFrontendOrigin,
};
