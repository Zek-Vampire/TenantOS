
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

  function validateIdentityId(id) {
    if (id === null || id === undefined) {
      throw new TypeError('A valid identity ID is required');
    }

    const normalizedId = String(id);

    if (!/^\S{1,256}$/u.test(normalizedId)) {
      throw new TypeError('A valid identity ID is required');
    }

    return normalizedId;
  }

  function validateName(name) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      /[\x00-\x1f\x7f]/u.test(name)
    ) {
      throw new TypeError('A valid name is required');
    }

    return name.trim();
  }

  function validateStatus(status) {
    if (!['active', 'suspended'].includes(status)) {
      throw new TypeError('A valid identity status is required');
    }

    return status;
  }

  function validatePasswordHash(passwordHash) {
    if (
      typeof passwordHash !== 'string' ||
      !passwordHash.trim()
    ) {
      throw new TypeError('A valid password hash is required');
    }

    return passwordHash;
  }

  function toIdentityRecord(identity, includePasswordHash = false) {
    if (!identity) {
      return null;
    }

    try {
      const record = {
        id: validateIdentityId(identity._id),
        email: normalizeEmail(identity.email),
        name: validateName(identity.name),
        status: validateStatus(identity.status),
      };

      if (includePasswordHash) {
        record.passwordHash = validatePasswordHash(
          identity.passwordHash
        );
      }

      return record;
    } catch (error) {
      const malformedError = new Error(
        'Malformed identity record'
      );

      malformedError.code = 'INVALID_IDENTITY_RECORD';
      malformedError.cause = error;

      throw malformedError;
    }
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
    const normalizedName = validateName(name);
    const validatedPasswordHash = validatePasswordHash(
      passwordHash
    );

    try {
      const identity = await Identity.create({
        email: normalizedEmail,
        name: normalizedName,
        passwordHash: validatedPasswordHash,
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
