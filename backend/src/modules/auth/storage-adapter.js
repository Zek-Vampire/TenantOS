'use strict';

const { isDatabaseName } = require('../../config/runtime');
const { failure, requireMethods, validId } = require('./errors');
const { hasFields, input } = require('./validation');
const { supportedMethods, identityMethods, membershipMethods, sessionMethods } = require('./repositories');

function bind(repository, methods, tenantId) {
  return Object.fromEntries(supportedMethods(repository, methods).map(method => [method, args => {
    if (!hasFields(args, ['tenantId']) || args.tenantId !== tenantId) throw failure('TENANT_MISMATCH');
    return repository[method]({ ...args, tenantId });
  }]));
}

// Shared by auth and RBAC. Only registry-owned assignments reach the provider.
async function resolveTenantAssignment({ master, masterName }, tenantId) {
  if (!isDatabaseName(masterName)) throw failure('CONFIGURATION_ERROR');
  if (!validId(tenantId)) throw failure('TENANT_MISMATCH');
  const tenant = await master.tenantRepository.findById({ tenantId });
  if (tenant === null) throw failure('TENANT_MISMATCH');
  if (!hasFields(tenant, ['id', 'status', '_internal']) || !hasFields(tenant._internal, ['database'])) {
    throw failure('REPOSITORY_FAILURE', undefined, 'Malformed tenant assignment');
  }
  if (tenant.id !== tenantId || tenant.status !== 'active') throw failure('TENANT_MISMATCH');
  const name = tenant._internal.database;
  if (!isDatabaseName(name) || ['admin', 'config', 'local', masterName.toLowerCase()].includes(name.toLowerCase())) {
    throw failure('REPOSITORY_FAILURE', undefined, 'Invalid tenant database');
  }
  return tenant;
}

async function resolveTenantModels(deps, tenantId) {
  const tenant = await resolveTenantAssignment(deps, tenantId);
  return deps.provider.getTenantModels(tenant);
}

// The package owns all schemas, connection selection and transactional writes.
// This adapter consumes its public exports and the existing lifecycle's one provider.
function createAuthStorage({ database, master, provider, masterName, registrationPolicy }) {
  requireMethods(database, ['createMembershipRepository', 'createSessionRepository', 'withRegistration']);
  requireMethods(provider, ['getTenantModels']);
  requireMethods(master?.identityRepository, identityMethods);
  requireMethods(master?.tenantRepository, ['findById']);
  if (!isDatabaseName(masterName)) throw failure('CONFIGURATION_ERROR');

  async function models(scope) {
    input(scope, ['tenantId'], [], 'TENANT_MISMATCH');
    const { tenantId } = scope;
    const result = await resolveTenantModels({ master, provider, masterName }, tenantId);
    if (!result?.Membership || !result.Session) {
      throw failure('CONFIGURATION_ERROR', undefined, 'Missing Membership or Session model');
    }
    return { tenantId, Membership: result.Membership, Session: result.Session };
  }

  return {
    identityRepository: master.identityRepository,
    registrationPolicy,
    async membershipRepositoryProvider(scope) {
      const { tenantId, Membership } = await models(scope);
      return bind(await database.createMembershipRepository({ Membership, tenantId }),
        membershipMethods, tenantId);
    },
    async sessionRepositoryProvider(scope) {
      const { tenantId, Session } = await models(scope);
      return bind(await database.createSessionRepository({ Session, tenantId }),
        sessionMethods, tenantId);
    },
    async withRegistration(scope, write) {
      const { tenantId, Membership } = await models(scope);
      return database.withRegistration({
        tenantId, identityRepository: master.identityRepository, Membership,
      }, transaction => {
        requireMethods(transaction?.identityRepository, ['create']);
        return write({
          identityRepository: transaction.identityRepository,
          membershipRepository: bind(transaction.membershipRepository, ['create'], tenantId),
        });
      });
    },
  };
}

module.exports = { createAuthStorage, resolveTenantAssignment, resolveTenantModels };
