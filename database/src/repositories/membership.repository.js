'use strict';

function createMembershipRepository({ Membership, tenantId } = {}) {
  if (
    !Membership ||
    typeof Membership.findOne !== 'function' ||
    typeof Membership.create !== 'function'
  ) {
    throw new TypeError('A valid Membership model is required');
  }

  if (
    typeof tenantId !== 'string' ||
    !/^\S{1,256}$/u.test(tenantId)
  ) {
    throw new TypeError('A trusted tenant ID is required');
  }

  function validateTenantScope(requestedTenantId) {
    if (
      typeof requestedTenantId !== 'string' ||
      requestedTenantId !== tenantId
    ) {
      throw new Error('Tenant scope mismatch');
    }
  }

  function validateUserId(userId) {
    if (
      typeof userId !== 'string' ||
      !/^\S{1,256}$/u.test(userId)
    ) {
      throw new TypeError('A valid user ID is required');
    }
  }

  function validateRole(role) {
    if (
      typeof role !== 'string' ||
      !role.trim() ||
      role.trim().length > 64 ||
      /[\x00-\x1f\x7f]/u.test(role)
    ) {
      throw new TypeError('A valid membership role is required');
    }

    return role.trim();
  }

  function toMembershipRecord(membership) {
    if (!membership) {
      return null;
    }

    return {
      tenantId,
      userId: String(membership.userId),
      role: membership.role,
      status: membership.status,
    };
  }

  async function findByUserId({
    tenantId: requestedTenantId,
    userId,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateUserId(userId);

    const membership = await Membership.findOne({ userId }).lean();

    return toMembershipRecord(membership);
  }

  async function create({
    tenantId: requestedTenantId,
    userId,
    role,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateUserId(userId);

    const normalizedRole = validateRole(role);

    try {
      const membership = await Membership.create({
        userId,
        role: normalizedRole,
        status: 'active',
      });

      return toMembershipRecord(membership);
    } catch (error) {
      if (error?.code === 11000) {
        const duplicateError = new Error('Membership already exists');
        duplicateError.code = 'DUPLICATE';
        duplicateError.cause = error;
        throw duplicateError;
      }

      throw error;
    }
  }

  return {
    findByUserId,
    create,
  };
}

module.exports = {
  createMembershipRepository,
};
