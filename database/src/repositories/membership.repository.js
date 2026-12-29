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

  function validateStatus(status) {
    if (!['active', 'suspended'].includes(status)) {
      throw new TypeError('A valid membership status is required');
    }
  }

  function toMembershipRecord(membership) {
    if (!membership) {
      return null;
    }

    try {
      validateUserId(membership.userId);

      const role = validateRole(membership.role);

      validateStatus(membership.status);

      return {
        tenantId,
        userId: membership.userId,
        role,
        status: membership.status,
      };
    } catch (cause) {
      const error = new Error('Malformed membership record');
      error.code = 'INVALID_MEMBERSHIP_RECORD';
      error.cause = cause;
      throw error;
    }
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

  async function createForProvisioning({
    tenantId: requestedTenantId,
    userId,
    role,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateUserId(userId);

    const normalizedRole = validateRole(role);

    try {
      return await create({
        tenantId: requestedTenantId,
        userId,
        role: normalizedRole,
      });
    } catch (error) {
      if (error?.code !== 'DUPLICATE') {
        throw error;
      }

      const existing = await findByUserId({
        tenantId: requestedTenantId,
        userId,
      });

      if (!existing) {
        throw error;
      }

      if (
        existing.role !== normalizedRole ||
        existing.status !== 'active'
      ) {
        const conflictError = new Error(
          'Existing membership conflicts with the provisioning request'
        );

        conflictError.code = 'MEMBERSHIP_PROVISIONING_CONFLICT';
        conflictError.cause = error;

        throw conflictError;
      }

      return existing;
    }
  }

  async function findByUserAndTenant(input = {}) {
    validateTenantScope(input.tenantId);
    validateUserId(input.userId);

    const membership = await Membership.findOne({ userId: input.userId }).lean();

    return membership ? toMembershipRecord(membership) : null;
  }

  async function findMembersByTenant(input = {}) {
    validateTenantScope(input.tenantId);

    // Return ALL memberships (active and suspended) so callers can
    // perform accurate role-reference checks. Use findActiveMembersByTenant
    // when only active memberships are needed (e.g. UI listing).
    const rows = await Membership.find({}).sort({ userId: 1 });

    return rows.map(toMembershipRecord);
  }

  async function findActiveMembersByTenant(input = {}) {
    validateTenantScope(input.tenantId);

    const rows = await Membership.find({ status: 'active' }).sort({ userId: 1 });

    return rows.map(toMembershipRecord);
  }

  return {
    findByUserId,
    create,
    createForProvisioning,
    findByUserAndTenant,
    findMembersByTenant,
    findActiveMembersByTenant,
  };
}

module.exports = {
  createMembershipRepository,
};
