'use strict';
const { ServiceError } = require('../../utils/service-error');
const { hasFields } = require('../auth/validation');
const { resolveTenantModels } = require('../auth/storage-adapter');

const statuses = Object.freeze({
  ROLE_NOT_FOUND: 404, ROLE_PROTECTED: 403, ROLE_IN_USE: 409, ROLE_REVISION_CONFLICT: 409,
  PERMISSION_NOT_FOUND: 404, MEMBERSHIP_NOT_FOUND: 404, MEMBERSHIP_ROLE_CONFLICT: 409,
  TENANT_SCOPE_VIOLATION: 403, DUPLICATE_RECORD: 409, DATABASE_OPERATION_FAILED: 503,
  INVALID_RBAC_INPUT: 400, AUTHORIZATION_SERVICE_ERROR: 500,
});
function fail(code = 'DATABASE_OPERATION_FAILED') {
  throw new ServiceError({ code, statusCode: statuses[code], message: code,
    publicMessage: statuses[code] >= 500 ? 'Authorization unavailable' : 'Request failed' });
}
const id = value => typeof value === 'string' && value !== 'null' && value !== 'undefined' && /^[^\s\x00-\x1f\x7f]{1,256}$/u.test(value);
const methods = {
  roleRepository: ['findById', 'findByKey', 'findAll', 'create', 'update', 'delete'],
  permissionRepository: ['findByKey', 'findByResourceAndAction', 'findAll', 'findByIds'],
  rolePermissionRepository: ['findPermissionsByRoleId', 'assignPermissions', 'removePermission'],
  membershipRepository: ['findByUserAndTenant', 'findMembersByTenant', 'updateRole'],
};

async function storage(fn) {
  try { return await fn(); }
  catch (error) {
    if (error?.code === 'AUTH_TENANT_MISMATCH') fail('TENANT_SCOPE_VIOLATION');
    if (typeof error?.code === 'string' && Object.hasOwn(statuses, error.code)) fail(error.code);
    fail();
  }
}
function checkScope(record, tenantId) {
  if (record && 'tenantId' in Object(record) && record.tenantId !== tenantId) fail('TENANT_SCOPE_VIOLATION');
}

// Bind again at the service boundary so injected providers have the same checks.
function bind(repositories, tenantId) {
  checkScope(repositories, tenantId);
  const bound = {};
  for (const [name, operations] of Object.entries(methods)) {
    const repo = repositories?.[name];
    checkScope(repo, tenantId);
    bound[name] = {};
    for (const method of operations) {
      if (typeof repo?.[method] !== 'function') fail();
      bound[name][method] = args => storage(async () => {
        checkScope(args, tenantId);
        return repo[method]({ ...args, tenantId });
      });
    }
    Object.freeze(bound[name]);
  }
  return Object.freeze(bound);
}

function createRbacRepositoryProvider(deps) {
  return scope => storage(async () => {
    if (!hasFields(scope, ['tenantId'], [], true) || !id(scope.tenantId)) fail('TENANT_SCOPE_VIOLATION');
    const { tenantId } = scope;
    const models = await resolveTenantModels(deps, tenantId);
    const { Role, Permission, RolePermission, Membership } = models;
    if (!Role || !Permission || !RolePermission || !Membership) fail();
    const { database } = deps;
    return bind({
      roleRepository: await database.createRoleRepository({ tenantId, Role }),
      permissionRepository: await database.createPermissionRepository({ tenantId, Permission }),
      rolePermissionRepository: await database.createRolePermissionRepository({ tenantId, RolePermission, Role, Permission }),
      membershipRepository: await database.createMembershipRepository({ tenantId, Membership }),
    }, tenantId);
  });
}

async function scoped(provider, tenantId) {
  if (!id(tenantId)) fail('TENANT_SCOPE_VIOLATION');
  const repos = await storage(async () => bind(await provider({ tenantId }), tenantId));
  return async (name, method, args = {}) => {
    const result = await repos[name][method](args);
    if (!hasFields(result, ['ok', 'data'], [], true) || result.ok !== true || result.data === undefined) fail();
    const rows = Array.isArray(result.data) ? result.data : [result.data];
    for (const row of rows) checkScope(row, tenantId);
    return result.data;
  };
}
module.exports = { createRbacRepositoryProvider, scoped, fail, id };
