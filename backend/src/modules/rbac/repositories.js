'use strict';
const { ServiceError } = require('../../utils/service-error');
const { hasFields } = require('../auth/validation');
const { resolveTenantAssignment, resolveTenantModels } = require('../auth/storage-adapter');
const { isDatabaseName } = require('../../config/runtime');

const statuses = Object.freeze({
  ROLE_NOT_FOUND: 404, ROLE_PROTECTED: 403, LAST_OWNER_PROTECTED: 409, ROLE_IN_USE: 409, ROLE_REVISION_CONFLICT: 409,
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
  membershipRepository: ['findByUserAndTenant', 'findMembersByTenant', 'findActiveMembersByTenant', 'updateRole', 'updateStatus', 'remove'],
};

// Legacy repositories preserve reads for explicit legacy test wiring, but the
// fenced production adapter is the only supported lifecycle mutation path.
const legacyMethods = Object.freeze({
  ...methods,
  membershipRepository: Object.freeze(['findByUserAndTenant', 'findMembersByTenant', 'findActiveMembersByTenant']),
});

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
function bind(repositories, tenantId, isDraining, operationSets = methods) {
  checkScope(repositories, tenantId);
  const bound = {};
  for (const [name, operations] of Object.entries(operationSets)) {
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
  const rbacModels = [...models, 'Membership'];
  const factories = models.map(name => 'create' + name + 'Repository');
  const allFactories = [...factories, 'createMembershipRepository'];
  // RBAC persistence is wired only when there are definitions to register or
  // the core role/permission/rolePermission factories are all present. A
  // partially wired registry (definitions present, or complete factories, but
  // incomplete dependencies) fails closed at construction.
  const factoriesComplete = factories.every(key => typeof database[key] === 'function');
  const shouldValidate = definitions.length > 0 || factoriesComplete;
  if (!required && injected === undefined && !shouldValidate) return undefined;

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

  // PORT/MONGO_URI are validated before construction (loadRuntimeConfig), so
  // RBAC persistence dependencies are validated here, at construction, to keep
  // the runtime fail-closed instead of deferring failures to first use.
  if (shouldValidate) {
    if (!allFactories.every(key => typeof database[key] === 'function')) invalid();
    for (const name of rbacModels) {
      const matching = definitions.filter(item => item?.name === name);
      if (matching.length !== 1 || !matching[0].schema) invalid();
    }
  }
  if (typeof provider?.getTenantModels !== 'function') invalid();
  return async ({ tenantId }) => {
    return createRbacRepositoryProvider(deps)({ tenantId });
  };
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
    }, tenantId, deps.isDraining, legacyMethods);
  });
}

async function scoped(provider, tenantId) {
  if (!id(tenantId)) fail('TENANT_SCOPE_VIOLATION');
  const raw = await storage(async () => provider({ tenantId }));
  const membership = raw?.membershipRepository;
  const readOnlyMembership = membership &&
    ['findByUserAndTenant', 'findMembersByTenant', 'findActiveMembersByTenant'].every(key => typeof membership[key] === 'function') &&
    ['updateRole', 'updateStatus', 'remove'].every(key => typeof membership[key] !== 'function');
  const repos = await storage(async () => bind(raw, tenantId, undefined,
    readOnlyMembership ? legacyMethods : methods));
  return async (name, method, args = {}) => {
    const operation = repos[name]?.[method];
    if (typeof operation !== 'function') fail();
    const result = await operation(args);
    if (!hasFields(result, ['ok', 'data'], [], true) || result.ok !== true || result.data === undefined) fail();
    const rows = Array.isArray(result.data) ? result.data : [result.data];
    for (const row of rows) checkScope(row, tenantId);
    return result.data;
  };
}
module.exports = { createRbacRepositoryProvider, runtimeRbacProvider, scoped, fail, id };
