'use strict';

// Phase 2 moved the production adapter to backend/src/modules/rbac.
// Keep this review path as a re-export so adapter tests exercise the real file.
// This review wrapper corrects findMembersByTenant to return only active
// memberships (the membership schema has no deletedAt field; status is
// 'active' or 'suspended' only). The backend adapter itself still needs the
// same fix applied directly.

const backendAdapter = require('../../backend/src/modules/rbac/rojin-storage-adapter');

function createWrappedRojinRbacProvider(deps) {
  const backendProvider = backendAdapter.createRojinRbacProvider(deps);

  async function provider(tenantId) {
    const repos = await backendProvider(tenantId);
    const originalFindMembersByTenant = repos.membershipRepository.findMembersByTenant;

    const wrappedMembershipRepo = Object.freeze({
      ...repos.membershipRepository,
      async findMembersByTenant(args) {
        const result = await originalFindMembersByTenant(args);
        // Membership schema status is 'active' or 'suspended' only;
        // there is no deletedAt field. Return only active memberships so
        // role-in-use checks don't count suspended memberships.
        return {
          ok: true,
          data: result.data.filter((m) => m.status === 'active'),
        };
      },
    });

    return Object.freeze({
      ...repos,
      membershipRepository: wrappedMembershipRepo,
    });
  }

  provider.initialize = backendProvider.initialize;
  provider.initializeForProvisioning = backendProvider.initializeForProvisioning;

  return provider;
}

module.exports = {
  createRojinRbacProvider: createWrappedRojinRbacProvider,
  mapError: backendAdapter.mapError,
  toStringId: backendAdapter.toStringId,
  toObjectId: backendAdapter.toObjectId,
};
