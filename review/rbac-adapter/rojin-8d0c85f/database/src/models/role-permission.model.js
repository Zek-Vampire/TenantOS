'use strict';

const mongoose = require('mongoose');

const rolePermissionSchema = new mongoose.Schema(
  {
    roleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Role',
      required: true,
      immutable: true,
    },

    permissionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Permission',
      required: true,
      immutable: true,
    },
  },
  {
    timestamps: true,
    strict: 'throw',
    versionKey: false,
    collection: 'rolepermissions',
    autoIndex: false,
  }
);

rolePermissionSchema.index(
  { roleId: 1, permissionId: 1 },
  {
    unique: true,
    name: 'rbac_role_permission_unique',
  }
);

function createRolePermissionModel(tenantConnection) {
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
    tenantConnection.models.RolePermission ||
    tenantConnection.model(
      'RolePermission',
      rolePermissionSchema
    )
  );
}

module.exports = {
  rolePermissionSchema,
  createRolePermissionModel,
};
