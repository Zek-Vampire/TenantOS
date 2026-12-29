'use strict';

const {
  membershipSchema,
} = require('./membership.model');

const {
  sessionSchema,
} = require('./session.model');

const {
  createTenantModelRegistry,
} = require('./tenant-model-registry');

const {
  roleSchema,
} = require('./role.model');

const {
  permissionSchema,
} = require('./permission.model');

const {
  rolePermissionSchema,
} = require('./role-permission.model');

function createTenantAuthModelRegistry() {
  return createTenantModelRegistry({
    modelDefinitions: [
      {
        name: 'Membership',
        schema: membershipSchema,
      },
      {
        name: 'Session',
        schema: sessionSchema,
      },
      {
        name: 'Role',
        schema: roleSchema,
      },
      {
        name: 'Permission',
        schema: permissionSchema,
      },
      {
        name: 'RolePermission',
        schema: rolePermissionSchema,
      },
    ],
  });
}

module.exports = {
  createTenantAuthModelRegistry,
};
