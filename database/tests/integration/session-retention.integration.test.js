
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  createTenantConnectionManager,
  createTenantDatabaseProvider,
} = require('../../src');

const {
  createTenantAuthModelRegistry,
} = require('../../src/models/tenant-auth-model-registry');

const {
  SESSION_RETENTION_MS,
  SESSION_REVOKED_RETENTION_MS,
} = require('../../src/models/session.model');

const TEST_URI = process.env.TENANTOS_TEST_MONGODB_URI;
const TEST_ENABLED = TEST_URI === 'mongodb://127.0.0.1:27018';

const TEST_DB = 'tenantos_it_session_retention';

test(
  'real MongoDB integration: migrates legacy session retention and creates TTL index',
  {
    skip: TEST_ENABLED
      ? false
      : 'Set TENANTOS_TEST_MONGODB_URI to the dedicated local test MongoDB URI',
  },
  async () => {
    let seedConnection;
    let cleanupConnection;
    let tenantProvider;

    const now = new Date();

    const expiredAt = new Date(
      now.getTime() - 24 * 60 * 60 * 1000
    );

    const revokedAt = new Date(
      now.getTime() - 2 * 24 * 60 * 60 * 1000
    );

    const existingRetentionUntil = new Date(
      now.getTime() + 40 * 24 * 60 * 60 * 1000
    );

    try {
      // Insert legacy records before the tenant provider initializes indexes.
      seedConnection = await mongoose.createConnection(
        TEST_URI,
        {
          dbName: TEST_DB,
          autoIndex: false,
        }
      ).asPromise();

      await seedConnection.dropDatabase();

      const sessions = seedConnection.db.collection('sessions');

      await sessions.insertMany([
        {
          sessionId: 'legacy-expired-session',
          userId: 'user-expired',
          refreshTokenHash: 'a'.repeat(64),
          expiresAt: expiredAt,
          revokedAt: null,
        },
        {
          sessionId: 'legacy-revoked-session',
          userId: 'user-revoked',
          refreshTokenHash: 'b'.repeat(64),
          expiresAt: new Date(
            now.getTime() + 5 * 24 * 60 * 60 * 1000
          ),
          revokedAt,
        },
        {
          sessionId: 'existing-retention-session',
          userId: 'user-existing',
          refreshTokenHash: 'c'.repeat(64),
          expiresAt: new Date(
            now.getTime() - 10 * 24 * 60 * 60 * 1000
          ),
          revokedAt: null,
          retentionUntil: existingRetentionUntil,
        },
        {
          sessionId: 'legacy-short-retention',
          userId: 'user-short-retention',
          refreshTokenHash: 'd'.repeat(64),
          expiresAt: expiredAt,
          revokedAt,
          retentionUntil: new Date(
            revokedAt.getTime() + SESSION_RETENTION_MS
          ),
        },
        {
          sessionId: 'legacy-later-expiry',
          userId: 'user-later-expiry',
          refreshTokenHash: 'e'.repeat(64),
          expiresAt: new Date(
            now.getTime() + 120 * 24 * 60 * 60 * 1000
          ),
          revokedAt,
        },
      ]);

      await seedConnection.close();
      seedConnection = null;

      // Create the real tenant provider.
      const connectionManager = createTenantConnectionManager({
        uri: TEST_URI,
        maxCachedConnections: 1,
        maxPoolSize: 5,
      });

      const modelRegistry = createTenantAuthModelRegistry();

      tenantProvider = createTenantDatabaseProvider({
        connectionManager,
        modelRegistry,
      });

      const models = await tenantProvider.getTenantModels({
        id: 'tenant-retention-test',
        status: 'active',
        _internal: {
          database: TEST_DB,
        },
      });

      const Session = models.Session;

      // Read the migrated records.
      const migratedSessions = await Session.find({})
        .sort({ sessionId: 1 })
        .lean();

      assert.equal(migratedSessions.length, 5);

      const expiredSession = migratedSessions.find(
        (session) =>
          session.sessionId === 'legacy-expired-session'
      );

      const revokedSession = migratedSessions.find(
        (session) =>
          session.sessionId === 'legacy-revoked-session'
      );

      const existingSession = migratedSessions.find(
        (session) =>
          session.sessionId === 'existing-retention-session'
      );

      assert.ok(expiredSession);
      assert.ok(revokedSession);
      assert.ok(existingSession);

      // Expired sessions retain data for 30 days after expiry.
      assert.equal(
        expiredSession.retentionUntil.getTime(),
        expiredAt.getTime() + SESSION_RETENTION_MS
      );

      // Revoked sessions use the later applicable deadline.
      assert.equal(
        revokedSession.retentionUntil.getTime(),
        Math.max(
          revokedSession.expiresAt.getTime() + SESSION_RETENTION_MS,
          revokedAt.getTime() + SESSION_REVOKED_RETENTION_MS
        )
      );

      // Existing retention deadlines must not be overwritten.
      assert.equal(
        existingSession.retentionUntil.getTime(),
        existingRetentionUntil.getTime()
      );

      const shortRetention = migratedSessions.find(
        (session) =>
          session.sessionId === 'legacy-short-retention'
      );

      const laterExpiry = migratedSessions.find(
        (session) =>
          session.sessionId === 'legacy-later-expiry'
      );

      assert.ok(shortRetention);
      assert.ok(laterExpiry);

      assert.equal(
        shortRetention.retentionUntil.getTime(),
        revokedAt.getTime() + SESSION_REVOKED_RETENTION_MS
      );

      assert.equal(
        laterExpiry.retentionUntil.getTime(),
        laterExpiry.expiresAt.getTime() + SESSION_RETENTION_MS
      );

      console.log('PASS: historical short deadlines extended');
      console.log('PASS: later expiry deadline preserved');

      // Verify that the TTL index was created.
      const indexes = await Session.db.db
        .collection('sessions')
        .listIndexes()
        .toArray();

      const retentionIndex = indexes.find(
        (index) => index.name === 'session_retention_ttl'
      );

      assert.ok(retentionIndex, 'Session retention TTL index should exist');

      assert.deepEqual(retentionIndex.key, {
        retentionUntil: 1,
      });

      assert.equal(retentionIndex.expireAfterSeconds, 0);
    } finally {
      if (seedConnection) {
        await seedConnection.close().catch(() => {});
      }

      try {
        await tenantProvider?.closeAll();
      } finally {
        cleanupConnection = await mongoose.createConnection(
          TEST_URI,
          {
            dbName: TEST_DB,
            autoIndex: false,
          }
        ).asPromise().catch(() => null);

        if (cleanupConnection) {
          try {
            await cleanupConnection.dropDatabase();
          } finally {
            await cleanupConnection.close();
          }
        }
      }
    }
  }
);
