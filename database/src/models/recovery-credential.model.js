'use strict';

const mongoose = require('mongoose');

const RECOVERY_PURPOSES = Object.freeze([
  'password-reset',
  'email-verification',
]);

const RECOVERY_STATES = Object.freeze([
  'pending',
  'consumed',
  'invalidated',
  'expired',
]);

const RECOVERY_RETENTION_DAYS = 90;
const RECOVERY_RETENTION_MS =
  RECOVERY_RETENTION_DAYS * 86400000;

const ID_PATTERN = /^[a-f0-9]{24}$/u;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/u;

const recoveryCredentialSchema = new mongoose.Schema(
  {
    tenantId: {
      type: String,
      required: true,
      immutable: true,
      match: ID_PATTERN,
    },

    identityId: {
      type: String,
      required: true,
      immutable: true,
      match: ID_PATTERN,
    },

    purpose: {
      type: String,
      required: true,
      immutable: true,
      enum: RECOVERY_PURPOSES,
    },

    version: {
      type: String,
      required: true,
      immutable: true,
      match: DIGEST_PATTERN,
    },

    digest: {
      type: String,
      match: DIGEST_PATTERN,
      select: false,
    },

    state: {
      type: String,
      required: true,
      enum: RECOVERY_STATES,
      default: 'pending',
    },

    expiresAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    consumedAt: {
      type: Date,
      default: null,
    },

    invalidatedAt: {
      type: Date,
      default: null,
    },

    retentionUntil: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    strict: 'throw',
    autoIndex: false,
  }
);

recoveryCredentialSchema.index(
  { digest: 1 },
  {
    name: 'recovery_pending_digest_unique',
    unique: true,
    partialFilterExpression: {
      state: 'pending',
      digest: { $type: 'string' },
    },
  }
);

recoveryCredentialSchema.index(
  { tenantId: 1, identityId: 1, purpose: 1 },
  {
    name: 'recovery_pending_identity_purpose_unique',
    unique: true,
    partialFilterExpression: {
      state: 'pending',
    },
  }
);

recoveryCredentialSchema.index(
  { identityId: 1, state: 1 },
  {
    name: 'recovery_identity_state',
  }
);

// TTL remains disabled until the verified rollout.

function createRecoveryCredentialModel(masterConnection) {
  if (
    !masterConnection ||
    typeof masterConnection.model !== 'function' ||
    !masterConnection.models
  ) {
    throw new TypeError(
      'A valid master database connection is required'
    );
  }

  return (
    masterConnection.models.RecoveryCredential ||
    masterConnection.model(
      'RecoveryCredential',
      recoveryCredentialSchema
    )
  );
}

module.exports = {
  RECOVERY_PURPOSES,
  RECOVERY_STATES,
  RECOVERY_RETENTION_DAYS,
  RECOVERY_RETENTION_MS,
  recoveryCredentialSchema,
  createRecoveryCredentialModel,
};
