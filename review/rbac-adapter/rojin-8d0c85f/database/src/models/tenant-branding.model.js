
'use strict';

const mongoose = require('mongoose');

const brandingSchema = new mongoose.Schema(
  {
    tenantId: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },

    branding: {
      displayName: {
        type: String,
        required: true,
        maxlength: 100,
      },

      primaryColor: {
        type: String,
        required: true,
        match: /^#[0-9A-Fa-f]{6}$/,
      },

      secondaryColor: {
        type: String,
        required: true,
        match: /^#[0-9A-Fa-f]{6}$/,
      },

      logoUrl: {
        type: String,
        required: true,
        maxlength: 2048,
      },

      supportEmail: {
        type: String,
        required: true,
        maxlength: 254,
      },
    },
  },
  {
    timestamps: true,
    versionKey: false,
    strict: true,
  }
);

brandingSchema.index({ tenantId: 1 }, { unique: true });

function createTenantBrandingModel(masterConnection) {
  if (!masterConnection || typeof masterConnection.model !== 'function') {
    throw new TypeError('A valid master database connection is required');
  }

  return (
    masterConnection.models.TenantBranding ||
    masterConnection.model('TenantBranding', brandingSchema)
  );
}

module.exports = {
  createTenantBrandingModel,
};
