
'use strict';

const {
  SESSION_RETENTION_MS,
} = require('../models/session.model');

function createSessionRepository({ Session, tenantId } = {}) {
  if (
    !Session ||
    typeof Session.findOne !== 'function' ||
    typeof Session.findOneAndUpdate !== 'function' ||
    typeof Session.create !== 'function'
  ) {
    throw new TypeError('A valid Session model is required');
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

  function validateSessionId(sessionId) {
    if (
      typeof sessionId !== 'string' ||
      !/^\S{1,256}$/u.test(sessionId)
    ) {
      throw new TypeError('A valid session ID is required');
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

  function validateTokenHash(hash) {
    if (
      typeof hash !== 'string' ||
      !/^[a-f0-9]{64}$/iu.test(hash)
    ) {
      throw new TypeError('A valid refresh token hash is required');
    }
  }

  function validateExpiry(expiresAt) {
    if (
      !(expiresAt instanceof Date) ||
      Number.isNaN(expiresAt.getTime())
    ) {
      throw new TypeError('A valid session expiry date is required');
    }
  }

  function toSessionRecord(session) {
    if (!session) {
      return null;
    }

    try {
      validateSessionId(session.sessionId);
      validateUserId(session.userId);
      validateTokenHash(session.refreshTokenHash);
      validateExpiry(session.expiresAt);

      if (
        session.revokedAt !== null &&
        (
          !(session.revokedAt instanceof Date) ||
          Number.isNaN(session.revokedAt.getTime())
        )
      ) {
        throw new TypeError('Invalid revocation date');
      }

      return {
        tenantId,
        userId: session.userId,
        sessionId: session.sessionId,
        expiresAt: session.expiresAt,
        revokedAt: session.revokedAt,
      };
    } catch (cause) {
      const error = new Error('Malformed session record');
      error.code = 'INVALID_SESSION_RECORD';
      error.cause = cause;
      throw error;
    }
  }

  async function create({
    tenantId: requestedTenantId,
    userId,
    refreshTokenHash,
    expiresAt,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateUserId(userId);
    validateTokenHash(refreshTokenHash);
    validateExpiry(expiresAt);

    const retentionUntil = new Date(
      expiresAt.getTime() + SESSION_RETENTION_MS
    );

    try {
      const session = await Session.create({
        userId,
        refreshTokenHash,
        expiresAt,
        revokedAt: null,
        retentionUntil,
      });

      return toSessionRecord(session);
    } catch (error) {
      if (error?.code === 11000) {
        const duplicateError = new Error('Session already exists');
        duplicateError.code = 'DUPLICATE';
        duplicateError.cause = error;
        throw duplicateError;
      }

      throw error;
    }
  }

  async function findById({
    tenantId: requestedTenantId,
    sessionId,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateSessionId(sessionId);

    const session = await Session.findOne({
      sessionId,
    }).lean();

    return toSessionRecord(session);
  }

  async function findByRefreshTokenHash({
    tenantId: requestedTenantId,
    refreshTokenHash,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateTokenHash(refreshTokenHash);

    const session = await Session.findOne({
      refreshTokenHash,
    }).lean();

    return toSessionRecord(session);
  }

  async function rotate({
    tenantId: requestedTenantId,
    sessionId,
    oldTokenHash,
    newTokenHash,
    expiresAt,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateSessionId(sessionId);
    validateTokenHash(oldTokenHash);
    validateTokenHash(newTokenHash);
    validateExpiry(expiresAt);

    if (oldTokenHash === newTokenHash) {
      throw new TypeError(
        'Old and new refresh token hashes must be different'
      );
    }

    const now = new Date();

    const session = await Session.findOneAndUpdate(
      {
        sessionId,
        refreshTokenHash: oldTokenHash,
        revokedAt: null,
        $and: [
          {
            expiresAt,
          },
          {
            expiresAt: {
              $gt: now,
            },
          },
        ],
      },
      {
        $set: {
          refreshTokenHash: newTokenHash,
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

    return toSessionRecord(session);
  }

  async function revoke({
    tenantId: requestedTenantId,
    sessionId,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateSessionId(sessionId);

    const now = new Date();
    const retentionUntil = new Date(
      now.getTime() + SESSION_RETENTION_MS
    );

    const session = await Session.findOneAndUpdate(
      {
        sessionId,
        revokedAt: null,
        expiresAt: {
          $gt: now,
        },
      },
      {
        $set: {
          revokedAt: now,
          retentionUntil,
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

    return toSessionRecord(session);
  }

  return {
    create,
    findById,
    findByRefreshTokenHash,
    rotate,
    revoke,
  };
}

module.exports = {
  createSessionRepository,
};
