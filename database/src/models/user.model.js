
'use strict';

const mongoose = require('mongoose');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const userSchema = new mongoose.Schema(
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
  },
  {
    timestamps: true,
    versionKey: false,
    strict: true,
  }
);

userSchema.index({ email: 1 }, { unique: true });

function createUserModel(tenantConnection) {
  if (!tenantConnection || typeof tenantConnection.model !== 'function') {
    throw new TypeError('A valid tenant database connection is required');
  }

  return (
    tenantConnection.models.User ||
    tenantConnection.model('User', userSchema)
  );
}

module.exports = {
  userSchema,
  createUserModel,
};
