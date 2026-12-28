'use strict';

const mongoose = require('mongoose');

const COMPONENT_PATTERN = /^[a-z][a-z0-9_]{0,63}$/u;

const PERMISSION_KEY_PATTERN =
  /^[a-z][a-z0-9_]{0,63}\.[a-z][a-z0-9_]{0,63}$/u;

const permissionSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      immutable: true,
      match: PERMISSION_KEY_PATTERN,
      validate: {
        validator(value) {
          return (
            value === this.resource + '.' + this.action
          );
        },
        message: 'Permission key must match resource and action',
      },
    },

    resource: {
      type: String,
      required: true,
      immutable: true,
      match: COMPONENT_PATTERN,
    },

    action: {
      type: String,
      required: true,
      immutable: true,
      match: COMPONENT_PATTERN,
    },
  },
  {
    timestamps: true,
    strict: 'throw',
    versionKey: false,
    collection: 'permissions',
    autoIndex: false,
  }
);

permissionSchema.index(
  { key: 1 },
  {
    unique: true,
    name: 'rbac_permission_key_unique',
  }
);

permissionSchema.index(
  { resource: 1, action: 1 },
  {
    unique: true,
    name: 'rbac_permission_resource_action_unique',
  }
);

function createPermissionModel(tenantConnection) {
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
    tenantConnection.models.Permission ||
    tenantConnection.model(
      'Permission',
      permissionSchema
    )
  );
}

module.exports = {
  PERMISSION_KEY_PATTERN,
  permissionSchema,
  createPermissionModel,
};
