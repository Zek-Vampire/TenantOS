'use strict';

const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const sessionSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      default: randomUUID,
      immutable: true,
    },

    userId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 256,
    },

    refreshTokenHash: {
      type: String,
      required: true,
      unique: true,
      minlength: 64,
      maxlength: 64,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    strict: true,
  }
);

sessionSchema.index({ expiresAt: 1 });

function createSessionModel(tenantConnection) {
  if (
    !tenantConnection ||
    typeof tenantConnection.model !== 'function'
  ) {
    throw new TypeError('A valid tenant database connection is required');
  }

  return (
    tenantConnection.models.Session ||
    tenantConnection.model('Session', sessionSchema)
  );
}

module.exports = {
  sessionSchema,
  createSessionModel,
};
