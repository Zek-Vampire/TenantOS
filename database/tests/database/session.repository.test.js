'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  SESSION_RETENTION_MS,
  SESSION_REVOKED_RETENTION_MS,
  buildSessionRetentionExpression,
} = require('../../src/models/session.model');

const {
  createSessionRepository,
} = require('../../src/repositories/session.repository');

const TENANT_ID = 'tenant-a';
const SESSION_ID = 'session-123';
const USER_ID = 'identity-123';
const OLD_HASH = 'a'.repeat(64);
const NEW_HASH = 'b'.repeat(64);
const EXPIRES_AT = new Date(Date.now() + 60 * 60 * 1000);

function createFakeSessionModel() {
  const calls = {
    findOne: [],
    findOneAndUpdate: [],
    create: [],
    updateMany: [],
  };

  const session = {
    sessionId: SESSION_ID,
    userId: USER_ID,
    refreshTokenHash: OLD_HASH,
    expiresAt: EXPIRES_AT,
    revokedAt: null,
    retentionUntil: new Date(
      EXPIRES_AT.getTime() + SESSION_RETENTION_MS
    ),
  };

  const Session = {
    findOne(filter) {
      calls.findOne.push(filter);

      return {
        lean: async () => session,
      };
    },

    findOneAndUpdate(filter, update, options) {
      calls.findOneAndUpdate.push({
        filter,
        update,
        options,
      });

      return {
        lean: async () => ({
          ...session,
          ...(
            Array.isArray(update)
              ? update[0].$set
              : update.$set || {}
          ),
        }),
      };
    },

    async create(data) {
      calls.create.push(data);

      return {
        sessionId: SESSION_ID,
        ...data,
      };
    },

    updateMany(filter, update, options) {
      calls.updateMany.push({ filter, update, options });
      return {
        acknowledged: true,
        modifiedCount: 0,
      };
    },
  };

  return {
    Session,
    calls,
    session,
  };
}

function createRepository(Session) {
  return createSessionRepository({
    Session,
    tenantId: TENANT_ID,
  });
}

test('creates a tenant-scoped session', async () => {
  const { Session, calls } = createFakeSessionModel();
  const repository = createRepository(Session);

  const result = await repository.create({
    tenantId: TENANT_ID,
    userId: USER_ID,
    refreshTokenHash: OLD_HASH,
    expiresAt: EXPIRES_AT,
  });

  assert.deepEqual(calls.create, [
    {
      userId: USER_ID,
      refreshTokenHash: OLD_HASH,
      expiresAt: EXPIRES_AT,
      revokedAt: null,
      retentionUntil: new Date(
        EXPIRES_AT.getTime() + SESSION_RETENTION_MS
      ),
    },
  ]);

  assert.deepEqual(result, {
    tenantId: TENANT_ID,
    userId: USER_ID,
    sessionId: SESSION_ID,
    expiresAt: EXPIRES_AT,
    revokedAt: null,
  });

  assert.equal(
    Object.hasOwn(result, 'retentionUntil'),
    false
  );
});

test('maps duplicate session errors to DUPLICATE', async () => {
  const { Session } = createFakeSessionModel();

  Session.create = async () => {
    const error = new Error('Duplicate key');
    error.code = 11000;
    throw error;
  };

  const repository = createRepository(Session);

  await assert.rejects(
    repository.create({
      tenantId: TENANT_ID,
      userId: USER_ID,
      refreshTokenHash: OLD_HASH,
      expiresAt: EXPIRES_AT,
    }),
    (error) => error.code === 'DUPLICATE'
  );
});

test('findById returns the matching session', async () => {
  const { Session, calls } = createFakeSessionModel();
  const repository = createRepository(Session);

  const result = await repository.findById({
    tenantId: TENANT_ID,
    sessionId: SESSION_ID,
  });

  assert.deepEqual(calls.findOne, [
    {
      sessionId: SESSION_ID,
    },
  ]);

  assert.deepEqual(result, {
    tenantId: TENANT_ID,
    userId: USER_ID,
    sessionId: SESSION_ID,
    expiresAt: EXPIRES_AT,
    revokedAt: null,
  });
});

test('findById returns null when no session exists', async () => {
  const { Session } = createFakeSessionModel();

  Session.findOne = () => ({
    lean: async () => null,
  });

  const repository = createRepository(Session);

  const result = await repository.findById({
    tenantId: TENANT_ID,
    sessionId: SESSION_ID,
  });

  assert.equal(result, null);
});

test('rejects malformed stored session records', async (t) => {
  const malformedCases = [
    ['missing session ID', { sessionId: undefined }],
    ['invalid user ID', { userId: null }],
    ['missing refresh token hash', { refreshTokenHash: undefined }],
    ['invalid expiry date', { expiresAt: new Date('invalid') }],
    ['invalid revocation date', { revokedAt: 'not-a-date' }],
    ['missing revocation date', { revokedAt: undefined }],
  ];

  for (const [description, changes] of malformedCases) {
    await t.test(description, async () => {
      const { Session, session } = createFakeSessionModel();

      const malformedSession = {
        ...session,
        ...changes,
      };

      Session.findOne = () => ({
        lean: async () => malformedSession,
      });

      const repository = createRepository(Session);

      await assert.rejects(
        repository.findById({
          tenantId: TENANT_ID,
          sessionId: SESSION_ID,
        }),
        (error) => {
          assert.equal(error.code, 'INVALID_SESSION_RECORD');
          assert.equal(error.message, 'Malformed session record');
          return true;
        }
      );
    });
  }
});

test('findByRefreshTokenHash finds a session by its hash', async () => {
  const { Session, calls } = createFakeSessionModel();
  const repository = createRepository(Session);

  const result = await repository.findByRefreshTokenHash({
    tenantId: TENANT_ID,
    refreshTokenHash: OLD_HASH,
  });

  assert.deepEqual(calls.findOne, [
    {
      refreshTokenHash: OLD_HASH,
    },
  ]);

  assert.deepEqual(result, {
    tenantId: TENANT_ID,
    userId: USER_ID,
    sessionId: SESSION_ID,
    expiresAt: EXPIRES_AT,
    revokedAt: null,
  });
});

test('rotate atomically replaces the old refresh token hash', async () => {
  const { Session, calls } = createFakeSessionModel();
  const repository = createRepository(Session);

  const result = await repository.rotate({
    tenantId: TENANT_ID,
    sessionId: SESSION_ID,
    expiresAt: EXPIRES_AT,
    oldTokenHash: OLD_HASH,
    newTokenHash: NEW_HASH,
  });

  assert.equal(calls.findOneAndUpdate.length, 1);

  const call = calls.findOneAndUpdate[0];

  assert.equal(call.filter.sessionId, SESSION_ID);
  assert.equal(call.filter.refreshTokenHash, OLD_HASH);
  assert.equal(call.filter.revokedAt, null);

  assert.deepEqual(call.filter.$and[0], {
    expiresAt: EXPIRES_AT,
  });

  assert.ok(call.filter.$and[1].expiresAt.$gt instanceof Date);

  assert.deepEqual(call.update, {
    $set: {
      refreshTokenHash: NEW_HASH,
    },
  });

  assert.deepEqual(call.options, {
    returnDocument: 'after',
    runValidators: true,
  });

  assert.deepEqual(result, {
    tenantId: TENANT_ID,
    userId: USER_ID,
    sessionId: SESSION_ID,
    expiresAt: EXPIRES_AT,
    revokedAt: null,
  });
});

test('rotate returns null when no session matches', async () => {
  const { Session } = createFakeSessionModel();

  Session.findOneAndUpdate = () => ({
    lean: async () => null,
  });

  const repository = createRepository(Session);

  const result = await repository.rotate({
    tenantId: TENANT_ID,
    sessionId: SESSION_ID,
    expiresAt: EXPIRES_AT,
    oldTokenHash: OLD_HASH,
    newTokenHash: NEW_HASH,
  });

  assert.equal(result, null);
});

test('rotate returns null when the session is expired', async () => {
  const { Session, calls } = createFakeSessionModel();

  Session.findOneAndUpdate = (filter) => {
    calls.findOneAndUpdate.push({ filter });

    return {
      lean: async () => null,
    };
  };

  const repository = createRepository(Session);

  const result = await repository.rotate({
    tenantId: TENANT_ID,
    sessionId: SESSION_ID,
    expiresAt: new Date(Date.now() - 60 * 1000),
    oldTokenHash: OLD_HASH,
    newTokenHash: NEW_HASH,
  });

  assert.equal(result, null);
  assert.equal(calls.findOneAndUpdate.length, 1);
  assert.ok(calls.findOneAndUpdate[0].filter.$and[1].expiresAt.$gt instanceof Date);
});

test('revoke marks an active session as revoked', async () => {
  const { Session, calls } = createFakeSessionModel();
  const repository = createRepository(Session);

  const result = await repository.revoke({
    tenantId: TENANT_ID,
    sessionId: SESSION_ID,
  });

  assert.equal(calls.findOneAndUpdate.length, 1);

  const call = calls.findOneAndUpdate[0];

  assert.equal(call.filter.sessionId, SESSION_ID);
  assert.equal(call.filter.revokedAt, null);
  assert.ok(call.filter.expiresAt.$gt instanceof Date);

  assert.deepEqual(call.options, {
    returnDocument: 'after',
    updatePipeline: true,
  });

  assert.ok(call.update[0].$set.revokedAt instanceof Date);

  assert.deepEqual(
    call.update[1].$set.retentionUntil,
    buildSessionRetentionExpression()
  );

  assert.equal(
    call.update[1].$set.retentionUntil
      .$max[1].$cond[1].$dateAdd.amount,
    SESSION_REVOKED_RETENTION_MS
  );

  assert.equal(result.sessionId, SESSION_ID);
  assert.equal(result.userId, USER_ID);
  assert.equal(result.tenantId, TENANT_ID);
  assert.ok(result.revokedAt instanceof Date);

  assert.equal(
    Object.hasOwn(result, 'retentionUntil'),
    false
  );
});

test('revoke returns null when the session is expired or already revoked', async () => {
  const { Session, calls } = createFakeSessionModel();

  Session.findOneAndUpdate = (filter) => {
    calls.findOneAndUpdate.push({ filter });

    return {
      lean: async () => null,
    };
  };

  const repository = createRepository(Session);

  const result = await repository.revoke({
    tenantId: TENANT_ID,
    sessionId: SESSION_ID,
  });

  assert.equal(result, null);
  assert.equal(calls.findOneAndUpdate.length, 1);

  const filter = calls.findOneAndUpdate[0].filter;

  assert.equal(filter.revokedAt, null);
  assert.ok(filter.expiresAt.$gt instanceof Date);
});

test('rejects mismatched tenant scope without database calls', async () => {
  const { Session, calls } = createFakeSessionModel();
  const repository = createRepository(Session);

  await assert.rejects(
    repository.findById({
      tenantId: 'tenant-b',
      sessionId: SESSION_ID,
    }),
    /Tenant scope mismatch/
  );

  await assert.rejects(
    repository.create({
      tenantId: 'tenant-b',
      userId: USER_ID,
      refreshTokenHash: OLD_HASH,
      expiresAt: EXPIRES_AT,
    }),
    /Tenant scope mismatch/
  );

  await assert.rejects(
    repository.rotate({
      tenantId: 'tenant-b',
      sessionId: SESSION_ID,
      expiresAt: EXPIRES_AT,
      oldTokenHash: OLD_HASH,
      newTokenHash: NEW_HASH,
    }),
    /Tenant scope mismatch/
  );

  assert.equal(calls.findOne.length, 0);
  assert.equal(calls.findOneAndUpdate.length, 0);
  assert.equal(calls.create.length, 0);
});

test('rejects invalid refresh token hashes', async () => {
  const { Session, calls } = createFakeSessionModel();
  const repository = createRepository(Session);

  await assert.rejects(
    repository.findByRefreshTokenHash({
      tenantId: TENANT_ID,
      refreshTokenHash: 'invalid-hash',
    }),
    /valid refresh token hash/
  );

  assert.equal(calls.findOne.length, 0);
});

test('rejects identical old and new refresh token hashes', async () => {
  const { Session, calls } = createFakeSessionModel();
  const repository = createRepository(Session);

  await assert.rejects(
    repository.rotate({
      tenantId: TENANT_ID,
      sessionId: SESSION_ID,
      expiresAt: EXPIRES_AT,
      oldTokenHash: OLD_HASH,
      newTokenHash: OLD_HASH,
    }),
    /must be different/
  );

  assert.equal(calls.findOneAndUpdate.length, 0);
});

test('rejects invalid session expiry dates', async () => {
  const { Session, calls } = createFakeSessionModel();
  const repository = createRepository(Session);

  await assert.rejects(
    repository.create({
      tenantId: TENANT_ID,
      userId: USER_ID,
      refreshTokenHash: OLD_HASH,
      expiresAt: 'not-a-date',
    }),
    /valid session expiry date/
  );

  assert.equal(calls.create.length, 0);
});

test('requires a valid Session model', () => {
  assert.throws(
    () => createSessionRepository({
      tenantId: TENANT_ID,
    }),
    /valid Session model/
  );
});

test('requires a trusted tenant ID', () => {
  const { Session } = createFakeSessionModel();

  assert.throws(
    () => createSessionRepository({
      Session,
    }),
    /trusted tenant ID/
  );
});

test('revokeAllForUser returns the exact backend contract', async () => {
  const { Session } = createFakeSessionModel();

  let received;

  Session.updateMany = async (filter, update, options) => {
    received = { filter, update, options };
    return {
      acknowledged: true,
      modifiedCount: 3,
    };
  };

  const result = await createRepository(Session).revokeAllForUser({
    tenantId: TENANT_ID,
    userId: USER_ID,
  });

  assert.deepEqual(result, {
    tenantId: TENANT_ID,
    userId: USER_ID,
    revokedCount: 3,
  });

  assert.deepEqual(received.filter, {
    userId: USER_ID,
    revokedAt: null,
    expiresAt: {
      $gt: received.update[0].$set.revokedAt,
    },
  });

  assert.deepEqual(
    received.update[1].$set.retentionUntil,
    buildSessionRetentionExpression()
  );

  assert.deepEqual(received.options, {
    updatePipeline: true,
  });
});

test('revokeAllForUser returns zero when no active sessions remain', async () => {
  const { Session } = createFakeSessionModel();

  Session.updateMany = async () => ({
    acknowledged: true,
    modifiedCount: 0,
  });

  assert.deepEqual(
    await createRepository(Session).revokeAllForUser({
      tenantId: TENANT_ID,
      userId: USER_ID,
    }),
    {
      tenantId: TENANT_ID,
      userId: USER_ID,
      revokedCount: 0,
    }
  );
});

test('revokeAllForUser rejects invalid tenant and user scope before writing', async () => {
  const { Session } = createFakeSessionModel();
  let writes = 0;

  Session.updateMany = async () => {
    writes += 1;
  };

  const repository = createRepository(Session);

  await assert.rejects(
    repository.revokeAllForUser({
      tenantId: 'another-tenant',
      userId: USER_ID,
    }),
    /Tenant scope mismatch/
  );

  await assert.rejects(
    repository.revokeAllForUser({
      tenantId: TENANT_ID,
      userId: '',
    }),
    /valid user ID/
  );

  assert.equal(writes, 0);
});

test('revokeAllForUser rejects an unacknowledged write', async () => {
  const { Session } = createFakeSessionModel();

  Session.updateMany = async () => ({
    acknowledged: false,
  });

  await assert.rejects(
    createRepository(Session).revokeAllForUser({
      tenantId: TENANT_ID,
      userId: USER_ID,
    }),
    /Invalid bulk session revocation result/
  );
});

test('revokeAllForUser propagates database failures', async () => {
  const { Session } = createFakeSessionModel();
  const failure = new Error('Database unavailable');

  Session.updateMany = async () => {
    throw failure;
  };

  await assert.rejects(
    createRepository(Session).revokeAllForUser({
      tenantId: TENANT_ID,
      userId: USER_ID,
    }),
    (error) => error === failure
  );
});
