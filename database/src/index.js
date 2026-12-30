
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
  createMasterTransactionRunner,
} = require('./database/master-transaction');

const {
  createRecoveryCredentialModel,
} = require('./models/recovery-credential.model');

const {
  createRecoveryCredentialRepository,
} = require('./repositories/recovery-credential.repository');

const {
  createGenerationAuthRepository,
  findAuthenticationIdentity,
} = require('./repositories/generation-auth.repository');

const {
  createSecurityAuditEventModel,
} = require('./models/security-audit-event.model');

const {
  createSecurityAuditRepository,
} = require('./repositories/security-audit.repository');

const {
  createSecurityPersistenceProvider,
} = require('./database/security-persistence-provider');

const {
  roleSchema,
  createRoleModel,
} = require('./models/role.model');

const {
  permissionSchema,
  createPermissionModel,
} = require('./models/permission.model');

const {
  rolePermissionSchema,
  createRolePermissionModel,
} = require('./models/role-permission.model');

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
  createBillingStore,
  createBillingPersistence,
  createBillingTenantModelRegistry,
} = require('./database/billing-store');

const {
  createTenantBillingModelRegistry,
  billingModelDefinitions,
} = require('./models/tenant-billing-model-registry');

const {
  createCompositeTenantModelRegistry,
} = require('./models/composite-tenant-model-registry');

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
];

module.exports = {
  createBillingStore,
  createBillingPersistence,
  createBillingTenantModelRegistry,
  createTenantBillingModelRegistry,
  createCompositeTenantModelRegistry,
  billingModelDefinitions,
  createRoleModel,
  createPermissionModel,
  createRolePermissionModel,
  createRoleRepository,
  createPermissionRepository,
  createRolePermissionRepository,
  initializeTenantRbac,
  createMasterTransactionRunner,
  createRecoveryCredentialModel,
  createRecoveryCredentialRepository,
  createGenerationAuthRepository,
  findAuthenticationIdentity,
  createSecurityAuditEventModel,
  createSecurityAuditRepository,
  createSecurityPersistenceProvider,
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
