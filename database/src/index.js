'use strict';

const {
  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,
} = require('./database/master-connection');

const {
  createMasterDatabaseProvider,
} = require('./database/master-database-provider');

const {
  createMasterTransactionRunner,
} = require('./database/master-transaction');

const {
  createTenantConnectionManager,
} = require('./database/tenant-connection-manager');

const {
  createTenantDatabaseProvider,
} = require('./database/tenant-database-provider');

const {
  withRegistration,
} = require('./database/registration');

const {
  createTenantModel,
} = require('./models/tenant.model');

const {
  createTenantBrandingModel,
} = require('./models/tenant-branding.model');

const {
  createUserModel,
} = require('./models/user.model');

const {
  createIdentityModel,
} = require('./models/identity.model');

const {
  createProvisioningOperationModel,
} = require('./models/provisioning-operation.model');

const {
  createProvisioningIdempotencyModel,
} = require('./models/provisioning-idempotency.model');

const {
  membershipSchema,
  createMembershipModel,
} = require('./models/membership.model');

const {
  sessionSchema,
  createSessionModel,
} = require('./models/session.model');

const {
  createTenantModelRegistry,
} = require('./models/tenant-model-registry');

const {
  createTenantAuthModelRegistry,
} = require('./models/tenant-auth-model-registry');

const {
  createRoleModel,
} = require('./models/role.model');

const {
  createPermissionModel,
} = require('./models/permission.model');

const {
  createRolePermissionModel,
} = require('./models/role-permission.model');

const {
  createTenantRepository,
} = require('./repositories/tenant.repository');

const {
  createTenantBrandingRepository,
} = require('./repositories/tenant-branding.repository');

const {
  createUserRepository,
} = require('./repositories/user.repository');

const {
  createIdentityRepository,
} = require('./repositories/identity.repository');

const {
  createProvisioningOperationRepository,
} = require('./repositories/provisioning-operation.repository');

const {
  createProvisioningIdempotencyRepository,
} = require('./repositories/provisioning-idempotency.repository');

const {
  createMembershipRepository,
} = require('./repositories/membership.repository');

const {
  createSessionRepository,
} = require('./repositories/session.repository');

const {
  createRoleRepository,
} = require('./repositories/role.repository');

const {
  createPermissionRepository,
} = require('./repositories/permission.repository');

const {
  createRolePermissionRepository,
} = require('./repositories/role-permission.repository');

const {
  initializeTenantRbac,
} = require('./database/rbac-seed');

const {
  PERMISSION_KEYS,
  PERMISSION_CATALOGUE,
  SYSTEM_ROLE_SEEDS,
} = require('./database/rbac-policy');

const authModelDefinitions = [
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
    schema: require('./models/role.model').roleSchema,
  },
  {
    name: 'Permission',
    schema: require('./models/permission.model').permissionSchema,
  },
  {
    name: 'RolePermission',
    schema: require('./models/role-permission.model').rolePermissionSchema,
  },
];

module.exports = {
  createRoleModel,
  createPermissionModel,
  createRolePermissionModel,
  createRoleRepository,
  createPermissionRepository,
  createRolePermissionRepository,
  initializeTenantRbac,
  createMasterTransactionRunner,
  PERMISSION_KEYS,
  PERMISSION_CATALOGUE,
  SYSTEM_ROLE_SEEDS,

  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,

  createMasterDatabaseProvider,

  createTenantConnectionManager,
  createTenantDatabaseProvider,
  withRegistration,

  createTenantModel,
  createTenantBrandingModel,
  createUserModel,
  createIdentityModel,
  createProvisioningOperationModel,
  createProvisioningIdempotencyModel,
  createMembershipModel,
  createSessionModel,

  createTenantModelRegistry,
  createTenantAuthModelRegistry,
  authModelDefinitions,

  createTenantRepository,
  createTenantBrandingRepository,
  createUserRepository,
  createIdentityRepository,
  createProvisioningOperationRepository,
  createProvisioningIdempotencyRepository,
  createMembershipRepository,
  createSessionRepository,
};
