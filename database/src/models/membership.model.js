'use strict';

const mongoose = require('mongoose');

const membershipSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 256,
    },

    role: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 64,
    },

    status: {
      type: String,
      required: true,
      enum: ['active', 'suspended'],
      default: 'active',
    },

    revision: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    strict: true,
  }
);

membershipSchema.index(
  { userId: 1 },
  { unique: true }
);

membershipSchema.index(
  { role: 1, status: 1 },
  {
    name: 'rbac_membership_role_status',
  }
);

function createMembershipModel(tenantConnection) {
  if (
    !tenantConnection ||
    typeof tenantConnection.model !== 'function'
  ) {
    throw new TypeError('A valid tenant database connection is required');
  }

  return (
    tenantConnection.models.Membership ||
    tenantConnection.model('Membership', membershipSchema)
  );
}

module.exports = {
  membershipSchema,
  createMembershipModel,
};
