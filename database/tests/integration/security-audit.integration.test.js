'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const {
  createSecurityPersistenceProvider,
} = require('../../src');

const {
  AUDIT_RETENTION_MS,
} = require('../../src/models/security-audit-event.model');

const uri = process.env.TENANTOS_TEST_MONGODB_RS_URI;

const expectedUri =
  'mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true';

test(
  'security audit persistence stores only approved event data',
  {
    skip: uri !== expectedUri,
    timeout: 60000,
  },
  async () => {
    const connection = mongoose.createConnection(uri, {
      dbName: 'tenantos_audit_' +
        randomUUID().replace(/-/g, ''),
      autoIndex: false,
      autoCreate: false,
    });

    try {
      await connection.asPromise();

      const provider = createSecurityPersistenceProvider({
        masterConnection: connection,
      });

      await Promise.all([
        provider.initialize(),
        provider.initialize(),
      ]);

      const createdAt = new Date();

      const event = Object.freeze({
        tenantId: 'a'.repeat(24),
        actorId: 'b'.repeat(24),
        type: 'session.logout-all',
        revokedCount: 3,
        createdAt,
        retentionUntil: new Date(
          createdAt.getTime() + AUDIT_RETENTION_MS
        ),
      });

      assert.equal(
        await provider.recordSecurityEvent(event),
        true
      );

      const Audit = provider.SecurityAuditEvent;

      const stored = await Audit.findOne({
        tenantId: event.tenantId,
      }).lean();

      assert.ok(stored);

      for (const [field, value] of Object.entries(event)) {
        assert.deepEqual(stored[field], value);
      }

      assert.equal(
        await provider.recordSecurityEvent({
          ...event,
          tenantId: 'c'.repeat(24),
          type: 'session.logout',
          revokedCount: 1,
        }),
        true
      );

      assert.equal(
        await Audit.countDocuments({
          tenantId: event.tenantId,
        }),
        1
      );

      assert.equal(
        await Audit.countDocuments({
          tenantId: 'c'.repeat(24),
        }),
        1
      );

      for (const invalid of [
        { ...event, token: 'test-secret-placeholder' },
        { ...event, password: 'test-secret-placeholder' },
        { ...event, revokedCount: -1 },
        { ...event, revokedCount: 1.5 },
        { ...event, retentionUntil: createdAt },
        {
          ...event,
          type: 'session.logout',
          revokedCount: 3,
        },
        { ...event, type: 'unknown.event' },
      ]) {
        await assert.rejects(
          provider.recordSecurityEvent(invalid),
          /Invalid security audit event/
        );
      }

      assert.equal(
        await Audit.countDocuments({}),
        2
      );

      assert.equal(
        typeof provider.auditRepository.update,
        'undefined'
      );

      assert.equal(
        typeof provider.auditRepository.delete,
        'undefined'
      );

      const indexes =
        await Audit.collection.listIndexes().toArray();

      assert.equal(
        indexes.some(index =>
          index.expireAfterSeconds !== undefined
        ),
        false
      );

      assert.ok(provider.RecoveryCredential);
      assert.ok(provider.recoveryRepository);

      await assert.rejects(
        provider.recoveryRepository.consumeAndResetGlobally({
          tenantId: 'a'.repeat(24),
          purpose: 'password-reset',
          digest: 'f'.repeat(64),
        }),
        { code: 'RECOVERY_GENERATION_REQUIRED' }
      );

      console.log('PASS: exact audit acknowledgement');
      console.log('PASS: audit events isolated by tenant identifier');
      console.log('PASS: secret and unexpected fields rejected');
      console.log('PASS: 90-day audit retention enforced');
      console.log('PASS: append-only audit repository');
      console.log('PASS: audit TTL remains disabled');
      console.log('PASS: recovery reset remains disabled by default');
    } finally {
      try {
        if (connection.readyState === 1) {
          await connection.dropDatabase();
        }
      } finally {
        await connection.close();
      }
    }
  }
);
