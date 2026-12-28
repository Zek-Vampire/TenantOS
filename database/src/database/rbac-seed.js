'use strict';

const {
  createRbacStorage,
} = require('../repositories/rbac-storage');

async function initializeTenantRbac({
  tenantId,
  Role,
  Permission,
  RolePermission,
  Membership,
  masterConnection,
} = {}) {
  const storage = createRbacStorage({
    tenantId,
    models: {
      Role,
      Permission,
      RolePermission,
      Membership,
    },
    masterConnection,
  });

  return storage.initialize({ tenantId });
}

module.exports = {
  initializeTenantRbac,
};
