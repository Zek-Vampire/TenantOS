'use strict';

const { failure, requireMethods, validId } = require('./errors');

async function readStorage(operation) {
  try {
    return await operation();
  } catch (cause) {
    throw failure('REPOSITORY_FAILURE', cause);
  }
}

function createRepositories(deps) {
  requireMethods(deps, ['membershipRepositoryProvider', 'sessionRepositoryProvider']);
  const { identityRepository } = deps;
  requireMethods(identityRepository, ['findById', 'findByEmail']);

  async function scoped(tenantId, provider, methods) {
    if (!validId(tenantId)) throw failure('TENANT_MISMATCH');
    const repository = await readStorage(() => provider({ tenantId }));
    requireMethods(repository, methods);
    // Bind scope last. The repository must independently enforce connection ownership.
    return Object.fromEntries(methods.map(method => [method, async args => {
      const record = await readStorage(() => repository[method]({ ...args, tenantId }));
      if (record !== null && (!record || !Object.hasOwn(record, 'tenantId'))) {
        throw failure('REPOSITORY_FAILURE');
      }
      if (record && record.tenantId !== tenantId) throw failure('TENANT_MISMATCH');
      return record;
    }]));
  }

  return {
    identity: query => readStorage(() => Object.hasOwn(query, 'email')
      ? identityRepository.findByEmail(query) : identityRepository.findById(query)),
    memberships: tenantId => scoped(tenantId, deps.membershipRepositoryProvider, ['findByUserId']),
    sessions: tenantId => scoped(tenantId, deps.sessionRepositoryProvider,
      ['create', 'findById', 'findByRefreshTokenHash', 'rotate', 'revoke']),
  };
}

module.exports = { createRepositories };
