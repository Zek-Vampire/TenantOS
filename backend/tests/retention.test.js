'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sessionDeadline, recoveryDeadline, auditDeadline, provisioningDeadline } = require('../src/modules/auth/retention');

const time = day => new Date(Date.UTC(2026, 0, 1) + day * 86400000);
const expiresAt = time(20);

test('session revocation replaces expiry as the 30-day anchor', () => {
  assert.deepEqual(sessionDeadline({ expiresAt, revokedAt: null }), time(50));
  assert.deepEqual(sessionDeadline({ expiresAt, revokedAt: time(2) }), time(32));
});

test('recovery retention follows exactly one terminal event or expiry', () => {
  const row = { expiresAt, consumedAt: null, invalidatedAt: null };
  assert.deepEqual(recoveryDeadline(row), time(110));
  assert.deepEqual(recoveryDeadline({ ...row, consumedAt: time(1) }), time(91));
  assert.deepEqual(recoveryDeadline({ ...row, invalidatedAt: time(3) }), time(93));
  assert.throws(() => recoveryDeadline({ ...row, consumedAt: expiresAt }));
  assert.throws(() => recoveryDeadline({ ...row, consumedAt: time(1), invalidatedAt: time(2) }));
});

test('audit creation and terminal provisioning dates use 90 days, unfinished work has no TTL', () => {
  assert.deepEqual(auditDeadline(time(0)), time(90));
  const row = { completedAt: null, failedAt: null, createdAt: time(-200) };
  assert.equal(provisioningDeadline({ ...row, state: 'in-progress' }), null);
  assert.deepEqual(provisioningDeadline({ ...row, state: 'completed', completedAt: time(7) }), time(97));
  assert.deepEqual(provisioningDeadline({ ...row, state: 'terminal-failure', failedAt: time(5) }), time(95));
  assert.throws(() => provisioningDeadline({ ...row, state: 'terminal-failure' }));
  for (const bad of [null, undefined, 'today', new Date(NaN), new Date(8640000000000000)]) {
    assert.throws(() => auditDeadline(bad));
  }
});
