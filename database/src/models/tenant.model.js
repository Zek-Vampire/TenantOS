'use strict';

const mongoose = require('mongoose');

const TENANT_SLUG_PATTERN = /^[a-z0-9]$|^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;

function normalizeFrontendOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  const trimmedValue = value.trim();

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

        const normalized = normalizeFrontendOrigin(value);
        return normalized !== null ? normalized : value;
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
  normalizeFrontendOrigin,
};
