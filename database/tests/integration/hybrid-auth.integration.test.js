'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,
  createMasterDatabaseProvider,
  createTenantConnectionManager,
  createTenantDatabaseProvider,
  createTenantAuthModelRegistry,
  createMembershipRepository,
  createSessionRepository,
  withRegistration,
} = require('../../src');

const TEST_URI = process.env.TENANTOS_TEST_MONGODB_URI;
const TEST_ENABLED = TEST_URI === 'mongodb://127.0.0.1:27018';

const MASTER_DB = 'tenantos_hybrid_integration_test';

const tenantA = {
  slug: 'hybrid-integration-a',
  name: 'Hybrid Integration A',
  status: 'active',
  _internal: {
    database: 'tenantos_hybrid_it_alpha',
  },
};

const tenantB = {
  slug: 'hybrid-integration-b',
  name: 'Hybrid Integration B',
  status: 'active',
  _internal: {
    database: 'tenantos_hybrid_it_beta',
  },
};

test(
  'real MongoDB integration: hybrid identity, memberships, sessions and tenant isolation',
  {
    skip: TEST_ENABLED
      ? false
      : 'Set TENANTOS_TEST_MONGODB_URI to the dedicated local test MongoDB URI',
  },
  async () => {
    let masterConnection;
    let tenantProvider;

    const tenantConnections = [];

    try {
      await connectMasterDatabase({
        uri: TEST_URI,
        dbName: MASTER_DB,
      });

      masterConnection = getMasterConnection();

      await masterConnection.dropDatabase();

      const master = createMasterDatabaseProvider({
        masterConnection,
      });

      await Promise.all([
        master.Tenant.init(),
        master.Identity.init(),
      ]);

      const [storedTenantA, storedTenantB] =
        await master.Tenant.create([
          tenantA,
          tenantB,
        ]);

      assert.ok(storedTenantA._id);
      assert.ok(storedTenantB._id);

      const tenantIdA = String(storedTenantA._id);
      const tenantIdB = String(storedTenantB._id);

      const connectionManager = createTenantConnectionManager({
        uri: TEST_URI,
        maxCachedConnections: 2,
        maxPoolSize: 5,
      });

      tenantProvider = createTenantDatabaseProvider({
        connectionManager,
        modelRegistry: createTenantAuthModelRegistry(),
      });

      const [modelsA, modelsB] = await Promise.all([
        tenantProvider.getTenantModels({
          id: tenantIdA,
          status: 'active',
          _internal: tenantA._internal,
        }),
        tenantProvider.getTenantModels({
          id: tenantIdB,
          status: 'active',
          _internal: tenantB._internal,
        }),
      ]);

      tenantConnections.push(
        modelsA.Membership.db,
        modelsB.Membership.db
      );

      await Promise.all([
        modelsA.Membership.init(),
        modelsA.Session.init(),
        modelsB.Membership.init(),
        modelsB.Session.init(),
      ]);

      // 1. One globally shared identity.
      const identity = await master.identityRepository.create({
        email: '  Hybrid.User@Example.Test ',
        name: 'Hybrid User',
        passwordHash: 'integration-password-hash',
      });

      assert.ok(identity.id);
      assert.equal(identity.email, 'hybrid.user@example.test');

      const foundIdentity =
        await master.identityRepository.findByEmail({
          email: 'HYBRID.USER@EXAMPLE.TEST',
        });

      assert.equal(foundIdentity.id, identity.id);
      assert.equal(
        foundIdentity.passwordHash,
        'integration-password-hash'
      );

      // A second identity cannot reuse the global email.
      await assert.rejects(
        () =>
          master.identityRepository.create({
            email: 'hybrid.user@example.test',
            name: 'Duplicate User',
            passwordHash: 'another-password-hash',
          }),
        (error) => error.code === 'DUPLICATE'
      );

      // 2. One identity can have different memberships in A and B.
      const membershipA = createMembershipRepository({
        Membership: modelsA.Membership,
        tenantId: tenantIdA,
      });

      const membershipB = createMembershipRepository({
        Membership: modelsB.Membership,
        tenantId: tenantIdB,
      });

      const [recordA, recordB] = await Promise.all([
        membershipA.create({
          tenantId: tenantIdA,
          userId: identity.id,
          role: 'admin',
        }),
        membershipB.create({
          tenantId: tenantIdB,
          userId: identity.id,
          role: 'member',
        }),
      ]);

      assert.equal(recordA.userId, identity.id);
      assert.equal(recordA.role, 'admin');

      assert.equal(recordB.userId, identity.id);
      assert.equal(recordB.role, 'member');

      const [foundMembershipA, foundMembershipB] =
        await Promise.all([
          membershipA.findByUserId({
            tenantId: tenantIdA,
            userId: identity.id,
          }),
          membershipB.findByUserId({
            tenantId: tenantIdB,
            userId: identity.id,
          }),
        ]);

      assert.equal(foundMembershipA.role, 'admin');
      assert.equal(foundMembershipB.role, 'member');

      // A different identity with membership only in A
      // must not appear in B.
      const isolatedIdentity =
        await master.identityRepository.create({
          email: 'tenant.a.only@example.test',
          name: 'Tenant A Only',
          passwordHash: 'isolated-password-hash',
        });

      await membershipA.create({
        tenantId: tenantIdA,
        userId: isolatedIdentity.id,
        role: 'member',
      });

      assert.equal(
        await membershipB.findByUserId({
          tenantId: tenantIdB,
          userId: isolatedIdentity.id,
        }),
        null
      );

      // 3. Session repositories are tenant-specific.
      const sessionsA = createSessionRepository({
        Session: modelsA.Session,
        tenantId: tenantIdA,
      });

      const sessionsB = createSessionRepository({
        Session: modelsB.Session,
        tenantId: tenantIdB,
      });

      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

      const oldHash = 'a'.repeat(64);
      const newHash = 'b'.repeat(64);

      const session = await sessionsA.create({
        tenantId: tenantIdA,
        userId: identity.id,
        refreshTokenHash: oldHash,
        expiresAt,
      });

      assert.ok(session.sessionId);

      assert.equal(
        await sessionsB.findById({
          tenantId: tenantIdB,
          sessionId: session.sessionId,
        }),
        null
      );

      assert.equal(
        await sessionsB.findByRefreshTokenHash({
          tenantId: tenantIdB,
          refreshTokenHash: oldHash,
        }),
        null
      );

      // 4. Concurrent rotation: exactly one request must win.
      const rotationResults = await Promise.all([
        sessionsA.rotate({
          tenantId: tenantIdA,
          sessionId: session.sessionId,
          expiresAt,
          oldTokenHash: oldHash,
          newTokenHash: newHash,
        }),
        sessionsA.rotate({
          tenantId: tenantIdA,
          sessionId: session.sessionId,
          expiresAt,
          oldTokenHash: oldHash,
          newTokenHash: 'c'.repeat(64),
        }),
      ]);

      assert.equal(
        rotationResults.filter(Boolean).length,
        1,
        'Exactly one concurrent refresh rotation must succeed'
      );

      const rotatedSession = await sessionsA.findById({
        tenantId: tenantIdA,
        sessionId: session.sessionId,
      });

      assert.ok(rotatedSession);
      assert.equal(rotatedSession.revokedAt, null);

      const storedRotatedSession =
        await modelsA.Session.findOne({
          sessionId: session.sessionId,
        }).lean();

      assert.ok(
        [
          newHash,
          'c'.repeat(64),
        ].includes(storedRotatedSession.refreshTokenHash)
      );

      // 5. Expired sessions cannot rotate.
      const expiredHash = 'd'.repeat(64);

      const expiredSession = await sessionsA.create({
        tenantId: tenantIdA,
        userId: identity.id,
        refreshTokenHash: expiredHash,
        expiresAt: new Date(Date.now() - 60 * 1000),
      });

      assert.equal(
        await sessionsA.rotate({
          tenantId: tenantIdA,
          sessionId: expiredSession.sessionId,
          expiresAt: expiredSession.expiresAt,
          oldTokenHash: expiredHash,
          newTokenHash: 'e'.repeat(64),
        }),
        null
      );

      // 6. Revoked sessions cannot rotate.
      const revokeHash = 'f'.repeat(64);

      const revokeSession = await sessionsA.create({
        tenantId: tenantIdA,
        userId: identity.id,
        refreshTokenHash: revokeHash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });

      const revokedSession = await sessionsA.revoke({
        tenantId: tenantIdA,
        sessionId: revokeSession.sessionId,
      });

      assert.ok(revokedSession);
      assert.ok(revokedSession.revokedAt instanceof Date);

      assert.equal(
        await sessionsA.rotate({
          tenantId: tenantIdA,
          sessionId: revokeSession.sessionId,
          expiresAt: revokeSession.expiresAt,
          oldTokenHash: revokeHash,
          newTokenHash: '1'.repeat(64),
        }),
        null
      );

      // 7. Registration remains disabled until a safe
      // cross-database provisioning strategy is approved.
      let registrationCallbackExecuted = false;

      await assert.rejects(
        () =>
          withRegistration({}, async () => {
            registrationCallbackExecuted = true;
          }),
        (error) =>
          error.code === 'AUTH_CONFIGURATION_ERROR'
      );

      assert.equal(registrationCallbackExecuted, false);
    } finally {
      // Drop only the dedicated tenant integration databases.
      await Promise.allSettled(
        tenantConnections.map((connection) =>
          connection.dropDatabase()
        )
      );

      try {
        await tenantProvider?.closeAll();
      } finally {
        try {
          if (masterConnection) {
            await masterConnection.dropDatabase();
          }
        } finally {
          await closeMasterDatabase();
        }
      }
    }
  }
);
