'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  randomUUID,
} = require('node:crypto');

const {
  setTimeout: delay,
} = require('node:timers/promises');

const {
  rolloutRetention,
} = require('../../src/database/retention-rollout');

const uri = process.env.TENANTOS_TEST_MONGODB_TTL_URI;

const expectedUri = 'mongodb://127.0.0.1:27020';

const DAY = 86400000;

test(
  'existing deployment retention migration protects historical records',
  {
    skip: uri !== expectedUri,
    timeout: 120000,
  },
  async () => {
    const suffix = randomUUID().replace(/-/g, '');

    const names = [
      'tenantos_ttl_m_' + suffix,
      'tenantos_ttl_a_' + suffix,
      'tenantos_ttl_g_' + suffix,
      'tenantos_ttl_orphan_' + suffix,
    ];

    const connection = mongoose.createConnection(uri, {
      dbName: names[0],
      autoCreate: false,
      autoIndex: false,
      serverSelectionTimeoutMS: 10000,
    });

    let admin;
    let monitorChanged = false;

    try {
      await connection.asPromise();

      const client = connection.getClient();

      admin = client.db('admin');

      const master = client.db(names[0]);
      const acme = client.db(names[1]);
      const globex = client.db(names[2]);
      const orphan = client.db(names[3]);

      const settings = await admin.command({
        getParameter: 1,
        ttlMonitorEnabled: 1,
      });

      assert.equal(
        settings.ttlMonitorEnabled,
        false
      );

      const now = Date.now();

      const date = days =>
        new Date(now + days * DAY);

      const early = date(-1);

      await master.collection('tenants').insertMany([
        {
          slug: 'acme',
          name: 'Acme',
          status: 'active',
          _internal: { database: names[1] },
        },
        {
          slug: 'globex',
          name: 'Globex',
          status: 'suspended',
          _internal: { database: names[2] },
        },
      ]);

      const sessions = acme.collection('sessions');
      const otherSessions = globex.collection('sessions');

      await sessions.insertMany([
        {
          _id: 'active',
          sessionId: randomUUID(),
          userId: 'user-a',
          refreshTokenHash: 'a'.repeat(64),
          expiresAt: date(7),
          revokedAt: null,
          retentionUntil: early,
        },
        {
          _id: 'revoked',
          sessionId: randomUUID(),
          userId: 'user-a',
          refreshTokenHash: 'b'.repeat(64),
          expiresAt: date(-5),
          revokedAt: date(-10),
          retentionUntil: early,
        },
        {
          _id: 'due',
          sessionId: randomUUID(),
          userId: 'user-b',
          refreshTokenHash: 'c'.repeat(64),
          expiresAt: date(-100),
          revokedAt: null,
          retentionUntil: early,
        },
        {
          _id: 'longer',
          sessionId: randomUUID(),
          userId: 'user-b',
          refreshTokenHash: 'd'.repeat(64),
          expiresAt: date(1),
          retentionUntil: date(150),
        },
      ]);

      await otherSessions.insertOne({
        _id: 'globex-active',
        sessionId: randomUUID(),
        userId: 'user-c',
        refreshTokenHash: 'e'.repeat(64),
        expiresAt: date(7),
      });

      // Existing deployment already has session TTL indexes.
      for (const collection of [
        sessions,
        otherSessions,
      ]) {
        await collection.createIndex(
          { retentionUntil: 1 },
          {
            name: 'session_retention_ttl',
            expireAfterSeconds: 0,
          }
        );
      }

      const recovery =
        master.collection('recoverycredentials');

      const audit =
        master.collection('securityauditevents');

      const credential = {
        tenantId: 'a'.repeat(24),
        identityId: 'b'.repeat(24),
        purpose: 'password-reset',
        version: 'c'.repeat(64),
      };

      await recovery.insertMany([
        {
          ...credential,
          _id: 'pending',
          state: 'pending',
          digest: 'd'.repeat(64),
          expiresAt: date(5),
          createdAt: date(-1),
          retentionUntil: early,
        },
        {
          ...credential,
          _id: 'consumed',
          state: 'consumed',
          consumedAt: date(-2),
          expiresAt: date(5),
          createdAt: date(-3),
          retentionUntil: early,
        },
        {
          ...credential,
          _id: 'invalidated',
          state: 'invalidated',
          invalidatedAt: date(-3),
          expiresAt: date(5),
          createdAt: date(-4),
        },
        {
          ...credential,
          _id: 'expired',
          state: 'expired',
          expiresAt: date(-100),
          createdAt: date(-101),
        },
      ]);

      const event = {
        tenantId: 'a'.repeat(24),
        actorId: 'b'.repeat(24),
        type: 'session.logout-all',
        revokedCount: 2,
      };

      await audit.insertMany([
        {
          ...event,
          _id: 'recent',
          createdAt: date(-2),
          retentionUntil: early,
        },
        {
          ...event,
          _id: 'old',
          createdAt: date(-100),
        },
      ]);

      const options = {
        masterConnection: connection,
        confirmWritersStopped: true,

        // All records in this disposable test are synthetic.
        confirmBackup: true,
        confirmInventoryComplete: true,
      };

      async function read(collection, id) {
        return collection.findOne({ _id: id });
      }

      await assert.rejects(
        () => rolloutRetention({
          masterConnection: connection,
          apply: true,
        }),
        { code: 'RETENTION_ROLLOUT_BLOCKED' }
      );

      console.log('PASS: maintenance confirmation required');

      const preview = await rolloutRetention(options);

      assert.equal(preview.applied, false);

      assert.ok(
        preview.report.some(
          item => item.repairsRequired > 0
        )
      );

      assert.deepEqual(
        (await read(sessions, 'active')).retentionUntil,
        early
      );

      console.log('PASS: dry run does not modify records');

      // Malformed historical records must block the entire
      // rollout before any repair is performed.
      await audit.insertOne({
        ...event,
        _id: 'malformed',
        createdAt: 'not-a-date',
      });

      await assert.rejects(
        () => rolloutRetention({
          ...options,
          apply: true,
        }),
        { code: 'RETENTION_ROLLOUT_BLOCKED' }
      );

      assert.deepEqual(
        (await read(sessions, 'active')).retentionUntil,
        early
      );

      await audit.deleteOne({ _id: 'malformed' });

      console.log('PASS: ambiguous records block repairs');

      await audit.createIndex(
        { createdAt: 1 },
        {
          name: 'incorrect_audit_ttl',
          expireAfterSeconds: 0,
        }
      );

      await assert.rejects(
        () => rolloutRetention({
          ...options,
          apply: true,
        }),
        { code: 'RETENTION_ROLLOUT_BLOCKED' }
      );

      await audit.dropIndex('incorrect_audit_ttl');

      console.log('PASS: incompatible TTL index rejected');

      await orphan.createCollection('sessions');

      await assert.rejects(
        () => rolloutRetention({
          ...options,
          apply: true,
        }),
        { code: 'RETENTION_ROLLOUT_BLOCKED' }
      );

      await orphan.dropDatabase();

      console.log('PASS: unregistered tenant database rejected');

      const applied = await rolloutRetention({
        ...options,
        apply: true,
      });

      assert.equal(applied.applied, true);
      assert.equal(applied.ttlMonitorPaused, true);

      async function deadline(collection, id, days) {
        const row = await read(collection, id);

        assert.ok(row);

        assert.deepEqual(
          row.retentionUntil,
          date(days)
        );
      }

      await deadline(sessions, 'active', 37);
      await deadline(sessions, 'revoked', 80);
      await deadline(sessions, 'due', -1);
      await deadline(sessions, 'longer', 150);

      await deadline(otherSessions, 'globex-active', 37);

      console.log('PASS: legacy session deadlines repaired');
      console.log('PASS: longer existing deadlines preserved');
      console.log('PASS: all registered tenants included');

      await deadline(recovery, 'pending', 95);
      await deadline(recovery, 'consumed', 88);
      await deadline(recovery, 'invalidated', 87);
      await deadline(recovery, 'expired', -10);

      assert.equal(
        (await read(recovery, 'pending')).digest,
        'd'.repeat(64)
      );

      assert.equal(
        Object.hasOwn(
          await read(recovery, 'consumed'),
          'digest'
        ),
        false
      );

      console.log('PASS: all recovery states preserve retention rules');

      await deadline(audit, 'recent', 88);
      await deadline(audit, 'old', -10);

      console.log('PASS: audit retention uses original event timestamps');

      assert.equal(
        (await read(sessions, 'active')).refreshTokenHash,
        'a'.repeat(64)
      );

      console.log('PASS: existing credentials remain unchanged');

      for (const [collection, indexName] of [
        [sessions, 'session_retention_ttl'],
        [otherSessions, 'session_retention_ttl'],
        [recovery, 'recovery_retention_ttl'],
        [audit, 'security_audit_retention_ttl'],
      ]) {
        const indexes =
          await collection.listIndexes().toArray();

        const ttlIndexes = indexes.filter(
          index => index.expireAfterSeconds !== undefined
        );

        assert.equal(ttlIndexes.length, 1);
        assert.equal(ttlIndexes[0].name, indexName);
        assert.equal(ttlIndexes[0].expireAfterSeconds, 0);

        assert.deepEqual(
          ttlIndexes[0].key,
          { retentionUntil: 1 }
        );
      }

      console.log('PASS: exact TTL indexes verified on MongoDB');

      const repeated = await rolloutRetention({
        ...options,
        apply: true,
      });

      assert.ok(
        repeated.report.every(item => item.repaired === 0)
      );

      console.log('PASS: repeated rollout is idempotent');

      // No records should have been deleted while the
      // dedicated disposable TTL monitor was paused.
      assert.ok(await read(sessions, 'due'));
      assert.ok(await read(recovery, 'expired'));
      assert.ok(await read(audit, 'old'));

      console.log('PASS: due records preserved during maintenance');

      await admin.command({
        setParameter: 1,
        ttlMonitorEnabled: true,
      });

      monitorChanged = true;

      await assert.rejects(
        () => rolloutRetention({
          ...options,
          apply: true,
        }),
        { code: 'RETENTION_ROLLOUT_BLOCKED' }
      );

      console.log('PASS: rollout rejects an active TTL monitor');

      const timeout = Date.now() + 60000;

      while (true) {
        const remaining = await Promise.all([
          read(sessions, 'due'),
          read(recovery, 'expired'),
          read(audit, 'old'),
        ]);

        if (remaining.every(row => row === null)) {
          break;
        }

        if (Date.now() >= timeout) {
          assert.fail('MongoDB TTL deletion timed out');
        }

        await delay(500);
      }

      console.log('PASS: MongoDB deletes only due records');

      await deadline(sessions, 'active', 37);
      await deadline(sessions, 'revoked', 80);
      await deadline(sessions, 'longer', 150);
      await deadline(otherSessions, 'globex-active', 37);

      await deadline(recovery, 'pending', 95);
      await deadline(recovery, 'consumed', 88);
      await deadline(recovery, 'invalidated', 87);

      await deadline(audit, 'recent', 88);

      assert.equal(await sessions.countDocuments(), 3);
      assert.equal(await otherSessions.countDocuments(), 1);
      assert.equal(await recovery.countDocuments(), 3);
      assert.equal(await audit.countDocuments(), 1);

      console.log('PASS: protected records survive actual TTL cleanup');
    } finally {
      try {
        if (monitorChanged && admin) {
          await admin.command({
            setParameter: 1,
            ttlMonitorEnabled: false,
          });
        }
      } finally {
        try {
          if (connection.readyState === 1) {
            const client = connection.getClient();

            // Delete only the exact disposable databases
            // created by this test.
            for (const name of names) {
              await client.db(name).dropDatabase();
            }
          }
        } finally {
          await connection.close();
        }
      }
    }
  }
);
