
'use strict';

const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const SESSION_RETENTION_DAYS = 30;
const SESSION_RETENTION_MS =
  SESSION_RETENTION_DAYS * 24 * 60 * 60 * 1000;

const SESSION_REVOKED_RETENTION_DAYS = 90;
const SESSION_REVOKED_RETENTION_MS =
  SESSION_REVOKED_RETENTION_DAYS * 24 * 60 * 60 * 1000;

// Preserve the later applicable deadline and never shorten
// an existing valid retention deadline.
function buildSessionRetentionExpression() {
  return {
    $max: [
      {
        $dateAdd: {
          startDate: '$expiresAt',
          unit: 'millisecond',
          amount: SESSION_RETENTION_MS,
        },
      },
      {
        $cond: [
          { $eq: [{ $type: '$revokedAt' }, 'date'] },
          {
            $dateAdd: {
              startDate: '$revokedAt',
              unit: 'millisecond',
              amount: SESSION_REVOKED_RETENTION_MS,
            },
          },
          null,
        ],
      },
      {
        $cond: [
          { $eq: [{ $type: '$retentionUntil' }, 'date'] },
          '$retentionUntil',
          null,
        ],
      },
    ],
  };
}

const sessionSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      default: randomUUID,
      immutable: true,
    },

    userId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 256,
    },

    refreshTokenHash: {
      type: String,
      required: true,
      unique: true,
      minlength: 64,
      maxlength: 64,
    },

    sessionGeneration: {
      type: String,
      select: false,
      immutable: true,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    revokedAt: {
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
    strict: true,
  }
);

sessionSchema.index({ expiresAt: 1 });

sessionSchema.index(
  { userId: 1, revokedAt: 1, expiresAt: 1 },
  { name: 'session_user_active_lookup' }
);

sessionSchema.index(
  { retentionUntil: 1 },
  {
    expireAfterSeconds: 0,
    name: 'session_retention_ttl',
  }
);

function createSessionModel(tenantConnection) {
  if (
    !tenantConnection ||
    typeof tenantConnection.model !== 'function'
  ) {
    throw new TypeError('A valid tenant database connection is required');
  }

  return (
    tenantConnection.models.Session ||
    tenantConnection.model('Session', sessionSchema)
  );
}

module.exports = {
  SESSION_RETENTION_DAYS,
  SESSION_RETENTION_MS,
  SESSION_REVOKED_RETENTION_DAYS,
  SESSION_REVOKED_RETENTION_MS,
  buildSessionRetentionExpression,
  sessionSchema,
  createSessionModel,
};
