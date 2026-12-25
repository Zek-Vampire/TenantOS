'use strict';

const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const {
  createMasterTransactionRunner,
} = require('../database/master-transaction');

const {
  SESSION_RETENTION_MS,
  buildSessionRetentionExpression,
} = require('../models/session.model');

const LEGACY_GENERATION = 'legacy-v1';
const STALE = Symbol('stale authentication state');

function validId(value) {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{24}$/u.test(value)
  ) {
    throw new TypeError('Invalid authentication identifier');
  }

  return value;
}

function validSessionId(value) {
  if (
    typeof value !== 'string' ||
    !/^\S{1,256}$/u.test(value)
  ) {
    throw new TypeError('Invalid session identifier');
  }

  return value;
}

function validHash(value) {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(value)
  ) {
    throw new TypeError('Invalid token digest');
  }

  return value;
}

function validDate(value) {
  if (
    !(value instanceof Date) ||
    !Number.isFinite(value.getTime())
  ) {
    throw new TypeError('Invalid session date');
  }

  return value;
}

function generation(value) {
  if (value === undefined) {
    return LEGACY_GENERATION;
  }

  if (
    value !== LEGACY_GENERATION &&
    (
      typeof value !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(value)
    )
  ) {
    throw new Error('Malformed authentication generation');
  }

  return value;
}

function createGenerationAuthRepository({
  masterConnection,
  tenantId,
} = {}) {
  validId(tenantId);

  const runner = createMasterTransactionRunner({
    masterConnection,
  });

  function scope(args) {
    if (args?.tenantId !== tenantId) {
      throw new Error('Tenant scope mismatch');
    }
  }

  async function fence(collection, filter, session) {
    const result = await collection.updateOne(
      filter,
      {
        $set: {
          _authWriteFence: randomUUID(),
        },
      },
      { session }
    );

    if (result.matchedCount !== 1) {
      throw STALE;
    }
  }

  async function run(write, work) {
    try {
      return await runner.run(async context => {
        const { masterDb, client, session } = context;

        const tenants = masterDb.collection('tenants');

        const tenant = await tenants.findOne({
          _id: new mongoose.Types.ObjectId(tenantId),
          status: 'active',
        }, { session });

        if (!tenant) throw STALE;

        const name = tenant._internal?.database;

        if (
          typeof name !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,63}$/u.test(name) ||
          [
            'admin',
            'local',
            'config',
            masterDb.databaseName.toLowerCase(),
          ].includes(name.toLowerCase())
        ) {
          throw new Error('Invalid trusted tenant database');
        }

        if (write) {
          await fence(
            tenants,
            {
              _id: tenant._id,
              status: 'active',
              '_internal.database': name,
            },
            session
          );
        }

        const db = client.db(name);
        const sessions = db.collection('sessions');
        const memberships = db.collection('memberships');
        const identities = masterDb.collection('identities');

        async function account(userId) {
          const identity = await identities.findOne({
            _id: new mongoose.Types.ObjectId(validId(userId)),
            status: 'active',
          }, { session });

          if (!identity) throw STALE;

          const member = await memberships.findOne({
            userId,
            status: 'active',
          }, { session });

          if (!member) throw STALE;

          if (write) {
            await fence(
              identities,
              {
                _id: identity._id,
                status: 'active',
              },
              session
            );

            await fence(
              memberships,
              {
                _id: member._id,
                userId,
                status: 'active',
              },
              session
            );
          }

          return identity;
        }

        return work({
          sessions,
          account,
          session,
        });
      });
    } catch (error) {
      if (error === STALE) return null;
      throw error;
    }
  }

  function record(row) {
    if (!row) return null;

    validSessionId(row.sessionId);
    validId(row.userId);
    validHash(row.refreshTokenHash);
    validDate(row.expiresAt);

    if (row.revokedAt !== null) {
      validDate(row.revokedAt);
    }

    return {
      tenantId,
      userId: row.userId,
      sessionId: row.sessionId,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
    };
  }

  async function assertUniqueSessionIndexes(collection) {
    const indexes = await collection.listIndexes().toArray();

    for (const field of ['sessionId', 'refreshTokenHash']) {
      if (!indexes.some(index =>
        index.unique === true &&
        Object.keys(index.key).length === 1 &&
        index.key[field] === 1 &&
        !index.sparse &&
        !index.partialFilterExpression &&
        (
          !index.collation ||
          index.collation.locale === 'simple'
        )
      )) {
        throw new Error(
          'Required session unique index is unavailable'
        );
      }
    }
  }

  async function create(args = {}) {
    scope(args);

    const userId = validId(args.userId);
    const refreshTokenHash = validHash(args.refreshTokenHash);
    const expiresAt = validDate(args.expiresAt);

    if (args.expectedSessionGeneration === undefined) {
      throw new TypeError(
        'Authenticated session generation is required'
      );
    }

    const expected = generation(
      args.expectedSessionGeneration
    );

    return run(true, async context => {
      const account = await context.account(userId);

      if (generation(account.sessionGeneration) !== expected) {
        throw STALE;
      }

      await assertUniqueSessionIndexes(context.sessions);

      const at = new Date();

      if (expiresAt <= at) {
        throw STALE;
      }

      const row = {
        sessionId: randomUUID(),
        userId,
        refreshTokenHash,
        sessionGeneration: expected,
        expiresAt,
        revokedAt: null,
        retentionUntil: validDate(new Date(
          expiresAt.getTime() + SESSION_RETENTION_MS
        )),
        createdAt: at,
        updatedAt: at,
      };

      await context.sessions.insertOne(
        row,
        { session: context.session }
      );

      return record(row);
    });
  }

  async function lookup(filter) {
    return run(false, async context => {
      const row = await context.sessions.findOne(
        filter,
        { session: context.session }
      );

      if (!row) return null;

      const account = await context.account(row.userId);

      if (
        generation(row.sessionGeneration) !==
        generation(account.sessionGeneration)
      ) {
        return null;
      }

      return record(row);
    });
  }

  async function findById(args = {}) {
    scope(args);

    return lookup({
      sessionId: validSessionId(args.sessionId),
    });
  }

  async function findByRefreshTokenHash(args = {}) {
    scope(args);

    return lookup({
      refreshTokenHash: validHash(args.refreshTokenHash),
    });
  }

  async function rotate(args = {}) {
    scope(args);

    const sessionId = validSessionId(args.sessionId);
    const oldTokenHash = validHash(args.oldTokenHash);
    const newTokenHash = validHash(args.newTokenHash);
    const expiresAt = validDate(args.expiresAt);

    if (oldTokenHash === newTokenHash) {
      throw new TypeError('Refresh digests must differ');
    }

    return run(true, async context => {
      const row = await context.sessions.findOne({
        sessionId,
        refreshTokenHash: oldTokenHash,
      }, { session: context.session });

      if (!row) throw STALE;

      const account = await context.account(row.userId);

      if (
        generation(row.sessionGeneration) !==
        generation(account.sessionGeneration)
      ) {
        throw STALE;
      }

      const result =
        await context.sessions.findOneAndUpdate(
          {
            _id: row._id,
            refreshTokenHash: oldTokenHash,
            revokedAt: null,
            $and: [
              { expiresAt },
              { expiresAt: { $gt: new Date() } },
            ],
            sessionGeneration:
              row.sessionGeneration === undefined
                ? { $exists: false }
                : row.sessionGeneration,
          },
          {
            $set: {
              refreshTokenHash: newTokenHash,
              updatedAt: new Date(),
            },
          },
          {
            session: context.session,
            returnDocument: 'after',
          }
        );

      return record(result);
    });
  }

  function revocationPipeline(at) {
    return [
      {
        $set: {
          revokedAt: at,
          updatedAt: at,
        },
      },
      {
        $set: {
          retentionUntil: buildSessionRetentionExpression(),
        },
      },
    ];
  }

  async function revoke(args = {}) {
    scope(args);

    const sessionId = validSessionId(args.sessionId);

    return run(true, async context => {
      const row = await context.sessions.findOne(
        { sessionId },
        { session: context.session }
      );

      if (!row) throw STALE;

      const account = await context.account(row.userId);

      if (
        generation(row.sessionGeneration) !==
        generation(account.sessionGeneration)
      ) {
        throw STALE;
      }

      const at = new Date();

      const result =
        await context.sessions.findOneAndUpdate(
          {
            _id: row._id,
            revokedAt: null,
            expiresAt: { $gt: at },
          },
          revocationPipeline(at),
          {
            session: context.session,
            returnDocument: 'after',
          }
        );

      return record(result);
    });
  }

  async function revokeAllForUser(args = {}) {
    scope(args);

    const userId = validId(args.userId);

    return run(true, async context => {
      await context.account(userId);

      const at = new Date();

      const result = await context.sessions.updateMany(
        {
          userId,
          revokedAt: null,
          expiresAt: { $gt: at },
        },
        revocationPipeline(at),
        { session: context.session }
      );

      return {
        tenantId,
        userId,
        revokedCount: result.modifiedCount,
      };
    });
  }

  return {
    create,
    findById,
    findByRefreshTokenHash,
    rotate,
    revoke,
    revokeAllForUser,
  };
}

async function findAuthenticationIdentity({
  masterConnection,
  email,
} = {}) {
  if (
    masterConnection?.readyState !== 1 ||
    typeof email !== 'string' ||
    email !== email.trim().toLowerCase() ||
    !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email)
  ) {
    throw new TypeError('Invalid authentication lookup');
  }

  const account = await masterConnection.db
    .collection('identities')
    .findOne(
      { email },
      {
        readPreference: 'primary',
        readConcern: { level: 'majority' },
      }
    );

  if (!account) return null;

  if (
    typeof account.passwordHash !== 'string' ||
    !account.passwordHash.length
  ) {
    throw new Error('Malformed authentication record');
  }

  return {
    id: String(account._id),
    email: account.email,
    status: account.status,
    passwordHash: account.passwordHash,
    sessionGeneration: generation(account.sessionGeneration),
  };
}

module.exports = {
  LEGACY_GENERATION,
  createGenerationAuthRepository,
  findAuthenticationIdentity,
};
