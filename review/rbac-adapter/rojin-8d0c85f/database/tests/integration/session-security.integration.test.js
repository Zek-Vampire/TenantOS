'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID, randomBytes } = require('node:crypto');

const {
  createSessionModel,
  SESSION_RETENTION_MS,
  SESSION_REVOKED_RETENTION_MS,
} = require('../../src/models/session.model');

const {
  createSessionRepository,
} = require('../../src/repositories/session.repository');

const uri = process.env.TENANTOS_TEST_MONGODB_URI;
const DAY = 86400000;

const hash = () => randomBytes(32).toString('hex');

test(
  'real MongoDB integration: tenant-scoped logout-all, refresh concurrency and session retention',
  {
    skip: uri !== 'mongodb://127.0.0.1:27018',
    timeout: 60000,
  },
  async () => {
    const connections = [];

    async function createTenant(tenantId) {
      const connection = mongoose.createConnection(uri, {
        dbName: 'tenantos_it_security_' +
          randomUUID().replace(/-/g, ''),
        autoIndex: false,
        autoCreate: false,
        serverSelectionTimeoutMS: 10000,
      });

      connections.push(connection);

      await connection.asPromise();

      const Session = createSessionModel(connection);

      await Session.createCollection();
      await Session.createIndexes();

      const repository = createSessionRepository({
        Session,
        tenantId,
      });

      async function create(userId, days = 7) {
        const token = hash();

        const record = await repository.create({
          tenantId,
          userId,
          refreshTokenHash: token,
          expiresAt: new Date(Date.now() + days * DAY),
        });

        return { ...record, token };
      }

      function revokeAll(userId) {
        return repository.revokeAllForUser({
          tenantId,
          userId,
        });
      }

      function rotate(session, oldHash, newHash) {
        return repository.rotate({
          tenantId,
          sessionId: session.sessionId,
          oldTokenHash: oldHash,
          newTokenHash: newHash,
          expiresAt: session.expiresAt,
        });
      }

      function read(session) {
        return Session.findOne({
          sessionId: session.sessionId,
        }).lean();
      }

      return {
        Session,
        repository,
        create,
        revokeAll,
        rotate,
        read,
      };
    }

    function assertRetention(record) {
      const expiry =
        record.expiresAt.getTime() + SESSION_RETENTION_MS;

      const expected = record.revokedAt === null
        ? expiry
        : Math.max(
            expiry,
            record.revokedAt.getTime() +
              SESSION_REVOKED_RETENTION_MS
          );

      assert.equal(record.retentionUntil.getTime(), expected);
    }

    try {
      const A = await createTenant('tenant-a');
      const B = await createTenant('tenant-b');

      const user = 'target-user';

      const first = await A.create(user);
      const second = await A.create(user, 120);
      const expired = await A.create(user, -1);
      const alreadyRevoked = await A.create(user);
      const otherUser = await A.create('other-user');
      const otherTenant = await B.create(user);

      assertRetention(await A.read(first));
      assertRetention(await A.read(expired));

      await A.repository.revoke({
        tenantId: 'tenant-a',
        sessionId: alreadyRevoked.sessionId,
      });

      const previous = await A.read(alreadyRevoked);

      assertRetention(previous);

      await assert.rejects(
        A.repository.revokeAllForUser({
          tenantId: 'tenant-b',
          userId: user,
        }),
        /Tenant scope mismatch/
      );

      assert.equal((await A.read(first)).revokedAt, null);

      const result = await A.revokeAll(user);

      assert.deepEqual(result, {
        tenantId: 'tenant-a',
        userId: user,
        revokedCount: 2,
      });

      const firstRow = await A.read(first);
      const secondRow = await A.read(second);

      assert.ok(firstRow.revokedAt instanceof Date);
      assert.ok(secondRow.revokedAt instanceof Date);

      assertRetention(firstRow);
      assertRetention(secondRow);

      assert.equal(
        firstRow.retentionUntil.getTime(),
        firstRow.revokedAt.getTime() +
          SESSION_REVOKED_RETENTION_MS
      );

      assert.equal(
        secondRow.retentionUntil.getTime(),
        secondRow.expiresAt.getTime() +
          SESSION_RETENTION_MS
      );

      assert.equal((await A.read(expired)).revokedAt, null);
      assert.equal((await A.read(otherUser)).revokedAt, null);
      assert.equal((await B.read(otherTenant)).revokedAt, null);

      assert.equal((await A.revokeAll(user)).revokedCount, 0);

      const unchanged = await A.read(alreadyRevoked);

      assert.deepEqual(unchanged.revokedAt, previous.revokedAt);

      assert.deepEqual(
        unchanged.retentionUntil,
        previous.retentionUntil
      );

      assert.deepEqual(
        (await A.read(first)).retentionUntil,
        firstRow.retentionUntil
      );

      console.log('PASS: exact logout-all contract');
      console.log('PASS: user and tenant isolation');
      console.log('PASS: expired and previously revoked records unchanged');
      console.log('PASS: repeated logout-all is idempotent');
      console.log('PASS: both retention deadline rules');

      // Refresh before revocation.
      const before = await A.create('refresh-before');
      const rotatedHash = hash();

      assert.ok(
        await A.rotate(before, before.token, rotatedHash)
      );

      assert.equal(
        (await A.revokeAll('refresh-before')).revokedCount,
        1
      );

      assert.equal(
        await A.rotate(before, rotatedHash, hash()),
        null
      );

      assert.ok((await A.read(before)).revokedAt);

      console.log('PASS: refresh-before-revocation');

      // Revocation before refresh.
      const after = await A.create('revoke-before');

      await A.revokeAll('revoke-before');

      assert.equal(
        await A.rotate(after, after.token, hash()),
        null
      );

      assert.ok((await A.read(after)).revokedAt);

      console.log('PASS: revocation-before-refresh');

      // Simultaneous refresh rotations and bulk revocation.
      const concurrentSessions = await Promise.all(
        Array.from(
          { length: 12 },
          () => A.create('concurrent-user')
        )
      );

      const replacements =
        concurrentSessions.map(() => hash());

      const results = await Promise.all([
        ...concurrentSessions.map(
          (session, i) =>
            A.rotate(session, session.token, replacements[i])
        ),
        A.revokeAll('concurrent-user'),
      ]);

      const bulk = results[results.length - 1];

      assert.equal(bulk.revokedCount, 12);

      for (const [i, session] of concurrentSessions.entries()) {
        const row = await A.read(session);

        assert.ok(row.revokedAt instanceof Date);
        assertRetention(row);

        assert.equal(
          await A.rotate(session, session.token, hash()),
          null
        );

        assert.equal(
          await A.rotate(session, replacements[i], hash()),
          null
        );
      }

      assert.equal(
        (await A.revokeAll('concurrent-user')).revokedCount,
        0
      );

      assert.equal((await A.read(otherUser)).revokedAt, null);
      assert.equal((await B.read(otherTenant)).revokedAt, null);

      console.log('PASS: concurrent refresh and logout-all');
      console.log('PASS: no revoked session can rotate again');

      // Single revocation also honors the later expiry deadline.
      const single = await A.create('single-revoke', 120);

      assert.ok(await A.repository.revoke({
        tenantId: 'tenant-a',
        sessionId: single.sessionId,
      }));

      assertRetention(await A.read(single));

      assert.equal(
        await A.repository.revoke({
          tenantId: 'tenant-a',
          sessionId: single.sessionId,
        }),
        null
      );

      console.log('PASS: single-session revocation retention');
    } finally {
      for (const connection of connections) {
        try {
          if (connection.readyState === 1) {
            await connection.dropDatabase();
          }
        } finally {
          await connection.close();
        }
      }
    }
  }
);
