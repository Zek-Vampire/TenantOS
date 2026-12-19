'use strict';

function createIdentityRepository({ Identity } = {}) {
  if (
    !Identity ||
    typeof Identity.findOne !== 'function' ||
    typeof Identity.create !== 'function'
  ) {
    throw new TypeError('A valid Identity model is required');
  }

  function normalizeEmail(email) {
    if (typeof email !== 'string') {
      throw new TypeError('A valid email is required');
    }

    const normalized = email.trim().toLowerCase();

    if (
      normalized.length > 254 ||
      !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(normalized)
    ) {
      throw new TypeError('A valid email is required');
    }

    return normalized;
  }

  function toIdentityRecord(identity, includePasswordHash = false) {
    if (!identity) {
      return null;
    }

    const record = {
      id: String(identity._id),
      email: identity.email,
      name: identity.name,
      status: identity.status,
    };

    if (includePasswordHash) {
      record.passwordHash = identity.passwordHash;
    }

    return record;
  }

  async function findByEmail({ email } = {}) {
    const normalizedEmail = normalizeEmail(email);

    const identity = await Identity.findOne({
      email: normalizedEmail,
    })
      .select('+passwordHash')
      .lean();

    return toIdentityRecord(identity, true);
  }

  async function findById({ userId } = {}) {
    if (
      typeof userId !== 'string' ||
      !/^\S{1,256}$/u.test(userId)
    ) {
      throw new TypeError('A valid user ID is required');
    }

    const identity = await Identity.findById(userId).lean();

    return toIdentityRecord(identity);
  }

  async function create({ email, name, passwordHash } = {}) {
    const normalizedEmail = normalizeEmail(email);

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      /[\x00-\x1f\x7f]/.test(name)
    ) {
      throw new TypeError('A valid name is required');
    }

    if (
      typeof passwordHash !== 'string' ||
      !passwordHash.trim()
    ) {
      throw new TypeError('A valid password hash is required');
    }

    try {
      const identity = await Identity.create({
        email: normalizedEmail,
        name: name.trim(),
        passwordHash,
        status: 'active',
      });

      return toIdentityRecord(identity);
    } catch (error) {
      if (error?.code === 11000) {
        const duplicateError = new Error('Identity already exists');
        duplicateError.code = 'DUPLICATE';
        duplicateError.cause = error;
        throw duplicateError;
      }

      throw error;
    }
  }

  return {
    findById,
    findByEmail,
    create,
  };
}

module.exports = {
  createIdentityRepository,
};
