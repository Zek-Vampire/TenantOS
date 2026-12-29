'use strict';
const { hasFields } = require('../auth/validation');
const { catalogue, defaultRoles } = require('./policy');
const { scoped, id, fail } = require('./repositories');
const { member, role, roleKey, grants, permissions } = require('./records');

const deny = Object.freeze({ allowed: false });
function createPermissionService(provider) {
  async function evaluate(input) {
    try {
      if (!hasFields(input, ['principal', 'resource', 'action'], [], true) ||
          !hasFields(input.principal, ['userId', 'tenantId', 'role'], [], true)) return deny;
      const { principal, resource, action } = input;
      const { tenantId, userId } = principal;
      const requested = catalogue.find(p => p.resource === resource && p.action === action);
      if (!requested || !id(userId) || !id(tenantId) || !id(principal.role) || !roleKey(principal.role)) return deny;
      const call = await scoped(provider, tenantId);
      const current = await call('membershipRepository', 'findByUserAndTenant', { userId });
      if (current === null || member(current, userId).status !== 'active' || !roleKey(current.role)) return deny;
      const record = await call('roleRepository', 'findByKey', { key: current.role });
      if (record === null) return deny;
      const assigned = role(record);
      if (assigned.key !== current.role) fail();
      if (!assigned.isActive) return deny;
      // The seed matrix limits system grants but never supplies a missing association.
      const policy = defaultRoles.find(r => r.key === assigned.key);
      if (policy && !policy.permissionKeys.includes(requested.key)) return deny;
      const ids = await grants(call, assigned._id);
      if (!ids.length) return deny;
      const keys = await permissions(call, ids);
      if (![...keys.values()].includes(requested.key)) return deny;

      // Detect changes spanning the grant reads. This does not fence a later write.
      const latest = await call('roleRepository', 'findById', { roleId: assigned._id });
      if (latest === null) return deny;
      const checked = role(latest);
      if (checked._id !== assigned._id || checked.key !== assigned.key) fail();
      if (!checked.isActive || checked.revision !== assigned.revision) return deny;
      const final = await call('membershipRepository', 'findByUserAndTenant', { userId });
      if (final === null) return deny;
      const membership = member(final, userId);
      return { allowed: membership.status === 'active' && membership.role === assigned.key };
    } catch (error) {
      if (['MEMBERSHIP_NOT_FOUND', 'ROLE_NOT_FOUND', 'PERMISSION_NOT_FOUND'].includes(error?.code)) return deny;
      fail('AUTHORIZATION_SERVICE_ERROR');
    }
  }
  return Object.freeze({ evaluate });
}
module.exports = { createPermissionService };
