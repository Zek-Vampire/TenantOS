'use strict';

// Contract arithmetic only. The database owns the atomic state transition.
// Never use a cleanup deadline to decide whether a credential is valid.
const DAY = 86400000;

function deadline(date, days) {
  if (!(date instanceof Date)) throw new TypeError('Missing retention timestamp');
  const result = new Date(date.getTime() + days * DAY);
  if (!Number.isFinite(result.getTime())) throw new RangeError('Invalid retention timestamp');
  return result;
}

function sessionDeadline(row) {
  const { expiresAt, retentionUntil } = row;
  // Legacy BSON documents can omit revokedAt. Explicit malformed values fail.
  const revokedAt = Object.hasOwn(row, 'revokedAt') ? row.revokedAt : null;
  const expiry = deadline(expiresAt, 30);
  const revoked = revokedAt === null ? expiry : deadline(revokedAt, 90);
  const existing = retentionUntil == null ? expiry : deadline(retentionUntil, 0);
  return new Date(Math.max(+expiry, +revoked, +existing));
}

function recoveryDeadline({ expiresAt, consumedAt, invalidatedAt }) {
  const expiry = deadline(expiresAt, 90);
  if (consumedAt === null && invalidatedAt === null) return expiry;
  if (consumedAt !== null && invalidatedAt !== null) throw new TypeError('Conflicting recovery states');
  const terminal = consumedAt ?? invalidatedAt;
  const result = deadline(terminal, 90);
  if (terminal >= expiresAt) throw new RangeError('Recovery already expired');
  return result;
}

function provisioningDeadline({ state, completedAt, failedAt }) {
  if (state === 'completed' && failedAt === null) return deadline(completedAt, 90);
  if (state === 'terminal-failure' && completedAt === null) return deadline(failedAt, 90);
  if (state === 'in-progress' && completedAt === null && failedAt === null) return null;
  throw new TypeError('Invalid provisioning state');
}

module.exports = {
  recoveryDeadline, provisioningDeadline,
  auditDeadline: createdAt => deadline(createdAt, 90),
  sessionDeadline,
};
