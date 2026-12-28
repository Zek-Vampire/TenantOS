'use strict';

const mongoose = require('mongoose');

const SYSTEM_ROLE_KEYS = Object.freeze([
  'owner',
  'admin',
  'manager',
  'viewer',
  'member',
]);

const ROLE_KEY_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/u;

const roleSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      immutable: true,
      match: ROLE_KEY_PATTERN,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator(value) {
          return (
            typeof value === 'string' &&
            value.trim().length > 0 &&
            !/[\x00-\x1f\x7f]/u.test(value)
          );
        },
        message: 'Invalid role name',
      },
    },

    description: {
      type: String,
      default: '',
    },

    isSystem: {
      type: Boolean,
      required: true,
      immutable: true,
      default: false,
      validate: {
        validator(value) {
          return value === SYSTEM_ROLE_KEYS.includes(this.key);
        },
        message: 'Role system classification is invalid',
      },
    },

    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },

    revision: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: Number.MAX_SAFE_INTEGER,
      validate: {
        validator: Number.isSafeInteger,
        message: 'Invalid role revision',
      },
    },

    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    strict: 'throw',
    versionKey: false,
    collection: 'roles',
    autoIndex: false,
  }
);

roleSchema.pre('validate', function () {
  if (this.deletedAt != null && this.isActive) {
    this.invalidate(
      'deletedAt',
      'A deleted role cannot remain active'
    );
  }

  if (
    this.isSystem &&
    (!this.isActive || this.deletedAt != null)
  ) {
    this.invalidate(
      'isActive',
      'System roles must remain active'
    );
  }
});

// Deleted role keys remain reserved permanently.
roleSchema.index(
  { key: 1 },
  {
    unique: true,
    name: 'rbac_role_key_unique',
  }
);

roleSchema.index(
  { isActive: 1, key: 1 },
  {
    name: 'rbac_role_active_lookup',
  }
);

function createRoleModel(tenantConnection) {
  if (
    !tenantConnection ||
    !tenantConnection.models ||
    typeof tenantConnection.model !== 'function'
  ) {
    throw new TypeError(
      'A valid tenant database connection is required'
    );
  }

  return (
    tenantConnection.models.Role ||
    tenantConnection.model('Role', roleSchema)
  );
}

module.exports = {
  SYSTEM_ROLE_KEYS,
  ROLE_KEY_PATTERN,
  roleSchema,
  createRoleModel,
};
