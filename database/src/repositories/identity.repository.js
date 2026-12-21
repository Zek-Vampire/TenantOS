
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

  function validateRegistrationOperationId(operationId) {
    if (
      typeof operationId !== 'string' ||
      !/^\S{1,256}$/u.test(operationId)
    ) {
      throw new TypeError(
        'A valid registration operation ID is required'
      );
    }

    return operationId;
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
      const malformedError = new Error('Malformed identity record');
      malformedError.code = 'INVALID_IDENTITY_RECORD';
      malformedError.cause = error;
      throw malformedError;
    }
  }

  async function findIdentityByOperationId(operationId) {
    const identity = await Identity.findOne({
      registrationOperationId: operationId,
    }).lean();

    return toIdentityRecord(identity);
  }

  function createDuplicateError(cause) {
    const error = new Error('Identity already exists');
    error.code = 'DUPLICATE';
    error.cause = cause;
    return error;
  }

  function createOperationConflictError(cause) {
    const error = new Error(
      'Registration operation ID is already associated with another identity'
    );
    error.code = 'REGISTRATION_OPERATION_CONFLICT';
    error.cause = cause;
    return error;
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

  async function findByRegistrationOperationId({
    operationId,
  } = {}) {
    const validatedOperationId =
      validateRegistrationOperationId(operationId);

    return findIdentityByOperationId(validatedOperationId);
  }

  async function create({ email, name, passwordHash } = {}) {
    const normalizedEmail = normalizeEmail(email);
    const normalizedName = validateName(name);
    const validatedPasswordHash =
      validatePasswordHash(passwordHash);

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
        throw createDuplicateError(error);
      }

      throw error;
    }
  }

  async function createForRegistration({
    operationId,
    email,
    name,
    passwordHash,
  } = {}) {
    const validatedOperationId =
      validateRegistrationOperationId(operationId);
    const normalizedEmail = normalizeEmail(email);
    const normalizedName = validateName(name);
    const validatedPasswordHash =
      validatePasswordHash(passwordHash);

    try {
      const identity = await Identity.create({
        email: normalizedEmail,
        name: normalizedName,
        passwordHash: validatedPasswordHash,
        status: 'active',
        registrationOperationId: validatedOperationId,
      });

      return toIdentityRecord(identity);
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }

      const existingIdentity =
        await findIdentityByOperationId(validatedOperationId);

      if (existingIdentity) {
        if (
          existingIdentity.email !== normalizedEmail ||
          existingIdentity.name !== normalizedName
        ) {
          throw createOperationConflictError(error);
        }

        return existingIdentity;
      }

      throw createDuplicateError(error);
    }
  }

  return {
    findById,
    findByEmail,
    findByRegistrationOperationId,
    create,
    createForRegistration,
  };
}

module.exports = {
  createIdentityRepository,
};
