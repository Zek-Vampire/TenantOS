'use strict';

const {
  AUDIT_RETENTION_MS,
  SECURITY_EVENT_TYPES,
} = require('../models/security-audit-event.model');

const FIELDS = Object.freeze([
  'tenantId',
  'actorId',
  'type',
  'revokedCount',
  'createdAt',
  'retentionUntil',
]);

function validId(value) {
  return (
    typeof value === 'string' &&
    /^[a-f0-9]{24}$/u.test(value)
  );
}

function validDate(value) {
  return (
    value instanceof Date &&
    Number.isFinite(value.getTime())
  );
}

function validateEvent(event) {
  if (
    !event ||
    typeof event !== 'object' ||
    Array.isArray(event) ||
    Reflect.ownKeys(event).length !== FIELDS.length ||
    !FIELDS.every(field => Object.hasOwn(event, field)) ||
    !validId(event.tenantId) ||
    !validId(event.actorId) ||
    !SECURITY_EVENT_TYPES.includes(event.type) ||
    !Number.isSafeInteger(event.revokedCount) ||
    event.revokedCount < 0 ||
    (
      event.type === 'session.logout' &&
      event.revokedCount !== 1
    ) ||
    !validDate(event.createdAt) ||
    !validDate(event.retentionUntil) ||
    event.retentionUntil.getTime() !==
      event.createdAt.getTime() + AUDIT_RETENTION_MS
  ) {
    throw new TypeError('Invalid security audit event');
  }

  return {
    tenantId: event.tenantId,
    actorId: event.actorId,
    type: event.type,
    revokedCount: event.revokedCount,
    createdAt: new Date(event.createdAt),
    retentionUntil: new Date(event.retentionUntil),
  };
}

function createSecurityAuditRepository({
  SecurityAuditEvent,
} = {}) {
  if (
    typeof SecurityAuditEvent !== 'function' ||
    typeof SecurityAuditEvent.createCollection !== 'function' ||
    typeof SecurityAuditEvent.createIndexes !== 'function' ||
    typeof SecurityAuditEvent.collection?.insertOne !== 'function'
  ) {
    throw new TypeError(
      'A valid SecurityAuditEvent model is required'
    );
  }

  let initialization;

  function initialize() {
    if (!initialization) {
      initialization = Promise.resolve().then(async () => {
        await SecurityAuditEvent.createCollection();
        await SecurityAuditEvent.createIndexes();
      });
    }

    return initialization;
  }

  async function recordSecurityEvent(event) {
    const data = validateEvent(event);

    await initialize();

    const document = new SecurityAuditEvent(data);

    await document.validate();

    const result =
      await SecurityAuditEvent.collection.insertOne(
        document.toObject(),
        {
          writeConcern: { w: 'majority' },
        }
      );

    if (result.acknowledged !== true) {
      throw new Error(
        'Security audit persistence was not acknowledged'
      );
    }

    return true;
  }

  // No update or deletion operations are exposed.
  return {
    initialize,
    recordSecurityEvent,
  };
}

module.exports = {
  createSecurityAuditRepository,
};
