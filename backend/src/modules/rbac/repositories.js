'use strict';
const { ServiceError } = require('../../utils/service-error');
const { hasFields } = require('../auth/validation');
const { isDatabaseName } = require('../../config/runtime');

const statuses = Object.freeze({
  ROLE_NOT_FOUND: 404, ROLE_PROTECTED: 403, ROLE_IN_USE: 409, ROLE_REVISION_CONFLICT: 409,
  PERMISSION_NOT_FOUND: 404, MEMBERSHIP_NOT_FOUND: 404, MEMBERSHIP_ROLE_CONFLICT: 409,
  MEMBERSHIP_REVISION_CONFLICT: 409, MEMBERSHIP_INACTIVE: 403, INSUFFICIENT_AUTHORITY: 403,
  SELF_PROMOTION_FORBIDDEN: 403, TENANT_SCOPE_VIOLATION: 403, DUPLICATE_RECORD: 409,
  DATABASE_OPERATION_FAILED: 503, INVALID_RBAC_INPUT: 400, AUTHORIZATION_SERVICE_ERROR: 500,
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
    if (error?.code === 'TENANT_SCOPE_VIOLATION') fail('TENANT_SCOPE_VIOLATION');
    if (typeof error?.code === 'string' && Object.hasOwn(statuses, error.code)) fail(error.code);
    fail();
  }
}

function checkScope(record, tenantId) {
  if (record && 'tenantId' in Object(record) && record.tenantId !== tenantId) fail('TENANT_SCOPE_VIOLATION');
}

// Bind again at the service boundary so injected providers have the same checks.
function bind(repositories, tenantId, isDraining) {
  checkScope(repositories, tenantId);
  const bound = {};
  for (const [name, operations] of Object.entries(methods)) {
    const repo = repositories?.[name];
    checkScope(repo, tenantId);
    bound[name] = {};
    for (const method of operations) {
      if (typeof repo?.[method] !== 'function') fail();
      bound[name][method] = args => storage(async () => {
        if (isDraining?.()) fail();
        checkScope(args, tenantId);
        return repo[method]({ ...args, tenantId });
      });
    }
    Object.freeze(bound[name]);
  }
  return Object.freeze(bound);
}

// Validate static capabilities before publishing readiness. Tenant-specific
// models and repository methods can only be checked after registry resolution.
function runtimeRbacProvider(deps, definitions, required, injected) {
  const { database, master, provider, masterName } = deps;
  const models = ['Role', 'Permission', 'RolePermission'];
  const factories = models.map(name => 'create' + name + 'Repository');
  const configured = factories.some(key => database[key] !== undefined) ||
    definitions.some(item => models.includes(item?.name));
  if (!required && injected === undefined && !configured) return undefined;

  function invalid() {
    throw new ServiceError({ code: 'RBAC_CONFIGURATION_ERROR',
      message: 'Incomplete RBAC persistence dependencies', publicMessage: 'Authorization unavailable' });
  }
  if (!isDatabaseName(masterName) || typeof master?.tenantRepository?.findById !== 'function') invalid();
  if (injected !== undefined) {
    if (typeof injected !== 'function') invalid();
    return async ({ tenantId }) => {
      await resolveTenantAssignment(deps, tenantId);
      if (deps.isDraining?.()) fail();
      return bind(await injected({ tenantId }), tenantId, deps.isDraining);
    };
  }
  if (typeof provider?.getTenantModels !== 'function' ||
      ![...factories, 'createMembershipRepository'].every(key => typeof database[key] === 'function')) invalid();
  for (const name of [...models, 'Membership']) {
    const matching = definitions.filter(item => item?.name === name);
    if (matching.length !== 1 || !matching[0].schema) invalid();
  }
  return createRbacRepositoryProvider(deps);
}

function createRbacRepositoryProvider(deps) {
  async function forTenant(scope) {
    return storage(async () => {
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
      }, tenantId, deps.isDraining);
    });
  }

  /**
   * Explicitly initializes RBAC persistence for a verified tenant: creates the
   * five default roles, the permission catalogue, and role-permission
   * associations. Idempotent and concurrency-safe: rerunning it skips existing
   * records and repairs missing associations without duplicating data.
   *
   * This is the production integration point for tenant provisioning and for
   * migrating existing tenants. It is not exposed as an HTTP route.
   *
   * @param {{ tenantId: string }} input
   * @returns {Promise<{ ok: boolean, data: object }>}
   */
  async function initializeTenantRbac(input = {}) {
    return storage(async () => {
      if (!hasFields(input, ['tenantId'], [], true) || !id(input.tenantId)) fail('TENANT_SCOPE_VIOLATION');
      const { tenantId } = input;
      const tenant = await resolveTenantAssignment(deps, tenantId);
      const models = await deps.provider.getTenantModels(tenant);
      const { Role, Permission, RolePermission, Membership } = models;
      if (!Role || !Permission || !RolePermission || !Membership) fail();
      return deps.database.initializeTenantRbac({
        tenantId,
        Role,
        Permission,
        RolePermission,
        Membership,
      });
    });
  }

  Object.assign(forTenant, { initializeTenantRbac });
  return Object.freeze(forTenant);
}

async function resolveTenantAssignment(deps, tenantId) {
  if (!id(tenantId)) fail('TENANT_SCOPE_VIOLATION');
  const tenant = await deps.master.tenantRepository.findById({ tenantId });
  if (!tenant || tenant.status !== 'active') fail('TENANT_SCOPE_VIOLATION');
  const name = tenant._internal?.database;
  if (!isDatabaseName(name) || ['admin', 'config', 'local', deps.masterName?.toLowerCase()].includes(name.toLowerCase())) {
    fail('TENANT_SCOPE_VIOLATION');
  }
  return tenant;
}

async function resolveTenantModels(deps, tenantId) {
  const tenant = await resolveTenantAssignment(deps, tenantId);
  const result = await deps.provider.getTenantModels(tenant);
  return result;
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
module.exports = { createRbacRepositoryProvider, runtimeRbacProvider, scoped, fail, id };
