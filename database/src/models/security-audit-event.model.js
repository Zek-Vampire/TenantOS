'use strict';

const mongoose = require('mongoose');

const AUDIT_RETENTION_MS = 90 * 86400000;

const SECURITY_EVENT_TYPES = Object.freeze([
  'session.logout',
  'session.logout-all',
]);

const ID_PATTERN = /^[a-f0-9]{24}$/u;

const securityAuditEventSchema = new mongoose.Schema(
  {
    tenantId: {
      type: String,
      required: true,
      immutable: true,
      match: ID_PATTERN,
    },

    actorId: {
      type: String,
      required: true,
      immutable: true,
      match: ID_PATTERN,
    },

    type: {
      type: String,
      required: true,
      immutable: true,
      enum: SECURITY_EVENT_TYPES,
    },

    revokedCount: {
      type: Number,
      required: true,
      immutable: true,
      min: 0,
      validate: Number.isSafeInteger,
    },

    createdAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    retentionUntil: {
      type: Date,
      required: true,
      immutable: true,
    },
  },
  {
    strict: 'throw',
    versionKey: false,
    autoIndex: false,
  }
);

securityAuditEventSchema.index(
  { tenantId: 1, createdAt: -1 },
  { name: 'security_audit_tenant_created' }
);

securityAuditEventSchema.index(
  { tenantId: 1, actorId: 1, createdAt: -1 },
  { name: 'security_audit_actor_created' }
);

// Automatic deletion remains disabled pending safe TTL rollout.

function createSecurityAuditEventModel(connection) {
  if (
    !connection ||
    typeof connection.model !== 'function' ||
    !connection.models
  ) {
    throw new TypeError(
      'A valid master database connection is required'
    );
  }

  return (
    connection.models.SecurityAuditEvent ||
    connection.model(
      'SecurityAuditEvent',
      securityAuditEventSchema
    )
  );
}

module.exports = {
  AUDIT_RETENTION_MS,
  SECURITY_EVENT_TYPES,
  securityAuditEventSchema,
  createSecurityAuditEventModel,
};
