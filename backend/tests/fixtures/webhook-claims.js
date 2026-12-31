'use strict';

// Simulates M4's public contract and an independent database clock.
const { randomUUID } = require('node:crypto');
function claims(clock, account) {
  const rows = new Map();
  const calls = [];
  function error(code) { throw Object.assign(Error(code), { code }); }
  function check(input) {
    const row = rows.get(input.eventId);
    if (!row || row.status !== 'processing' || row.leaseExpiresAt <= clock.value ||
        row.owner !== input.leaseOwner || row.token !== input.leaseToken || row.fence !== input.fence) error('LEASE_LOST');
    return row;
  }
  function project({ owner, token, ...record }) { return { ...record }; }
  const master = {
    async claim({ event, leaseOwner }) {
      const fingerprint = JSON.stringify(event);
      let row = rows.get(event.eventId);
      if (!row) {
        row = { ...event, fingerprint, status: 'pending', fence: 0, attempts: 0, tenantId: null };
        rows.set(event.eventId, row);
      }
      if (row.fingerprint !== fingerprint) error('WEBHOOK_EVENT_CONFLICT');
      if (row.status === 'completed') return { outcome: 'completed', record: project(row) };
      if (row.status === 'processing' && row.leaseExpiresAt > clock.value) return { outcome: 'busy', record: project(row) };
      if (row.nextRetryAt > clock.value) return { outcome: 'retry_not_due', record: project(row) };
      if (row.status === 'dead' || row.attempts >= 3) return { outcome: 'terminal_failure', record: project(row) };
      Object.assign(row, { owner: leaseOwner, token: randomUUID(), fence: row.fence + 1,
        attempts: row.attempts + 1, status: 'processing', leaseExpiresAt: clock.value + 1000 });
      return { outcome: 'claimed', record: project(row), lease: {
        owner: row.owner, token: row.token, fence: row.fence, expiresAt: row.leaseExpiresAt,
      } };
    },
    async bindTenant(input) {
      const row = check(input);
      if (input.customerId !== row.customerId || input.customerId !== account.customerId ||
          input.tenantId !== account.tenantId || (row.tenantId && row.tenantId !== input.tenantId)) {
        error('BILLING_CUSTOMER_CONFLICT');
      }
      row.tenantId = input.tenantId;
      return project(row);
    },
    async renewLease(input) {
      const row = check(input);
      row.leaseExpiresAt = clock.value + 1000;
      return { expiresAt: row.leaseExpiresAt };
    },
    async assertLease(input) { return project(check(input)); },
    async complete(input) {
      const row = check(input);
      if (!row.tenantId) error('LEASE_LOST');
      row.status = 'completed';
      return project(row);
    },
    async markFailed(input) {
      const row = check(input);
      row.status = input.retryable && row.attempts < 3 ? 'failed' : 'dead';
      row.nextRetryAt = row.status === 'failed' ? clock.value + 100 : null;
      row.lastErrorCode = input.errorCode;
      return project(row);
    },
  };
  for (const [name, fn] of Object.entries(master)) {
    master[name] = async input => {
      calls.push({ name, input: structuredClone(input) });
      return fn(input);
    };
  }
  return { master, calls, rows };
}

module.exports = { claims };
