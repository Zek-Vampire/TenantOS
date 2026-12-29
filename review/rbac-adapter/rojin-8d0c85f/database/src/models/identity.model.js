
'use strict';

const mongoose = require('mongoose');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u;

const identitySchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: EMAIL_PATTERN,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
    },

    status: {
      type: String,
      required: true,
      enum: ['active', 'suspended'],
      default: 'active',
    },

    credentialVersion: {
      type: String,
      select: false,
    },

    sessionGeneration: {
      type: String,
      select: false,
    },

    emailVerified: {
      type: Boolean,
      default: false,
    },

    registrationOperationId: {
      type: String,
      immutable: true,
      trim: true,
      minlength: 1,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    strict: true,
  }
);

identitySchema.index({ email: 1 }, { unique: true });

identitySchema.index(
  { registrationOperationId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      registrationOperationId: { $type: 'string' },
    },
  }
);

function createIdentityModel(masterConnection) {
  if (!masterConnection || typeof masterConnection.model !== 'function') {
    throw new TypeError('A valid master database connection is required');
  }

  return (
    masterConnection.models.Identity ||
    masterConnection.model('Identity', identitySchema)
  );
}

module.exports = {
  identitySchema,
  createIdentityModel,
};
