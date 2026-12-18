
'use strict';

function createUserRepository({ User, tenantId } = {}) {
  if (
    !User ||
    typeof User.findOne !== 'function' ||
    typeof User.findById !== 'function'
  ) {
    throw new TypeError('A valid User model is required');
  }

  if (typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new TypeError('A valid trusted tenant ID is required');
  }

  const trustedTenantId = tenantId;

  function validateTenantScope(requestedTenantId) {
    if (
      typeof requestedTenantId !== 'string' ||
      requestedTenantId !== trustedTenantId
    ) {
      throw new TypeError('Tenant scope mismatch');
    }
  }

  function projectUser(user, includePasswordHash = false) {
    if (!user) {
      return null;
    }

    const record = {
      id: String(user._id),
      tenantId: trustedTenantId,
      email: user.email,
      name: user.name,
      status: user.status,
    };

    if (includePasswordHash) {
      record.passwordHash = user.passwordHash;
    }

    return record;
  }

  async function findByEmail({ tenantId: requestedTenantId, email } = {}) {
    validateTenantScope(requestedTenantId);

    if (typeof email !== 'string' || !email.trim()) {
      throw new TypeError('A valid email is required');
    }

    const normalizedEmail = email.trim().toLowerCase();

    const user = await User.findOne({
      email: normalizedEmail,
    })
      .select('+passwordHash')
      .lean();

    return projectUser(user, true);
  }

  async function findById({ tenantId: requestedTenantId, userId } = {}) {
    validateTenantScope(requestedTenantId);

    if (typeof userId !== 'string' || !userId.trim()) {
      throw new TypeError('A valid user ID is required');
    }

    const user = await User.findById(userId).lean();

    return projectUser(user);
  }

  return {
    findByEmail,
    findById,
  };
}

module.exports = {
  createUserRepository,
};
