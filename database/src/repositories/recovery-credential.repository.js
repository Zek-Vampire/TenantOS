'use strict';

const mongoose = require('mongoose');
const { createHash, randomUUID } = require('node:crypto');

const {
  createMasterTransactionRunner,
} = require('../database/master-transaction');

const {
  createRecoveryCredentialModel,
  RECOVERY_PURPOSES,
  RECOVERY_RETENTION_MS,
} = require('../models/recovery-credential.model');

const RESET = 'password-reset';
const VERIFY = 'email-verification';

const STALE = Symbol('stale recovery operation');

function id(value) {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{24}$/u.test(value)
  ) {
    throw new TypeError('Invalid recovery identifier');
  }

  return value;
}

function hex(value) {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(value)
  ) {
    throw new TypeError('Invalid recovery digest or version');
  }

  return value;
}

function purpose(value) {
  if (!RECOVERY_PURPOSES.includes(value)) {
    throw new TypeError('Invalid recovery purpose');
  }

  return value;
}

function email(value) {
  if (
    typeof value !== 'string' ||
    value !== value.trim().toLowerCase() ||
    value.length > 254 ||
    !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(value)
  ) {
    throw new TypeError('Invalid recovery email');
  }

  return value;
}

function date(value) {
  if (
    !(value instanceof Date) ||
    !Number.isFinite(value.getTime())
  ) {
    throw new TypeError('Invalid recovery timestamp');
  }

  return value;
}

function deadline(value) {
  return date(new Date(
    date(value).getTime() + RECOVERY_RETENTION_MS
  ));
}

function credentialVersion(account) {
  const generation =
    account.credentialVersion === undefined
      ? 'legacy-v1'
      : account.credentialVersion;

  if (
    typeof generation !== 'string' ||
    !generation.length ||
    generation.length > 256 ||
    (
      account.emailVerified !== undefined &&
      typeof account.emailVerified !== 'boolean'
    )
  ) {
    throw new Error('Malformed identity credential state');
  }

  // Bind the version to identity, current address and
  // verification state without exposing password hashes.
  return createHash('sha256')
    .update(JSON.stringify([
      'tenantos-recovery-version-v1',
      String(account._id),
      email(account.email),
      generation,
      account.emailVerified === true,
    ]))
    .digest('hex');
}

function createRecoveryCredentialRepository({
  masterConnection,
  clock = () => new Date(),
  generationEnforcementConfirmed = false,
} = {}) {
  if (typeof clock !== 'function') {
    throw new TypeError('Invalid recovery clock');
  }

  const runner = createMasterTransactionRunner({
    masterConnection,
  });

  const Credential =
    createRecoveryCredentialModel(masterConnection);

  let initialization;

  function initialize() {
    if (!initialization) {
      initialization = Promise.resolve().then(async () => {
        await Credential.createCollection();
        await Credential.createIndexes();
      });
    }

    return initialization;
  }

  function now() {
    return date(clock());
  }

  async function transaction(work, staleValue) {
    await initialize();

    try {
      return await runner.run(work);
    } catch (error) {
      if (error === STALE) {
        return staleValue;
      }

      throw error;
    }
  }

  function trustedDatabase(name, masterName) {
    return (
      typeof name === 'string' &&
      /^[a-zA-Z0-9_-]{1,63}$/u.test(name) &&
      ![
        'admin',
        'config',
        'local',
        masterName.toLowerCase(),
      ].includes(name.toLowerCase())
    );
  }

  async function eligible(
    context,
    scope,
    lock = false
  ) {
    const { masterDb, client, session } = context;

    const tenants = masterDb.collection('tenants');
    const identities = masterDb.collection('identities');

    const tenant = await tenants.findOne({
      _id: new mongoose.Types.ObjectId(scope.tenantId),
      status: 'active',
    }, { session });

    if (!tenant) return null;

    const database = tenant._internal?.database;

    if (!trustedDatabase(database, masterDb.databaseName)) {
      throw new Error('Invalid trusted tenant database');
    }

    const accountFilter = {
      status: 'active',
      ...(scope.identityId
        ? {
            _id: new mongoose.Types.ObjectId(
              scope.identityId
            ),
          }
        : {}),
      ...(scope.email
        ? { email: scope.email }
        : {}),
    };

    const account = await identities.findOne(
      accountFilter,
      { session }
    );

    if (!account) return null;

    const identityId = String(account._id);

    const memberships = client.db(database)
      .collection('memberships');

    const member = await memberships.findOne({
      userId: identityId,
      status: 'active',
    }, { session });

    if (!member) return null;

    const version = credentialVersion(account);

    if (
      scope.version !== undefined &&
      scope.version !== version
    ) {
      return null;
    }

    if (lock) {
      // Write fences create transaction conflicts if
      // eligibility changes while the operation is running.
      for (const [collection, filter] of [
        [
          tenants,
          {
            _id: tenant._id,
            status: 'active',
            '_internal.database': database,
          },
        ],
        [
          identities,
          {
            ...accountFilter,
            _id: account._id,
          },
        ],
        [
          memberships,
          {
            _id: member._id,
            userId: identityId,
            status: 'active',
          },
        ],
      ]) {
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
    }

    return {
      identityId,
      account,
      version,
    };
  }

  async function resolveEligible(input = {}) {
    const scope = {
      tenantId: id(input.tenantId),
      purpose: purpose(input.purpose),
      email: email(input.email),
    };

    return transaction(async context => {
      const result = await eligible(context, scope);

      if (!result) return null;

      return {
        identityId: result.identityId,
        tenantId: scope.tenantId,
        email: result.account.email,
        version: result.version,
        verified: result.account.emailVerified === true,
      };
    }, null);
  }

  async function issueIfCurrent(input = {}) {
    const scope = {
      tenantId: id(input.tenantId),
      identityId: id(input.identityId),
      email: email(input.email),
      purpose: purpose(input.purpose),
      version: hex(input.version),
    };

    const digest = hex(input.digest);
    const expiresAt = date(input.expiresAt);
    const retentionUntil = date(input.retentionUntil);

    if (
      retentionUntil.getTime() !==
        deadline(expiresAt).getTime()
    ) {
      throw new TypeError('Invalid recovery retention deadline');
    }

    return transaction(async context => {
      const account = await eligible(context, scope, true);

      if (
        !account ||
        (
          scope.purpose === VERIFY &&
          account.account.emailVerified === true
        )
      ) {
        throw STALE;
      }

      const at = now();

      if (expiresAt <= at) {
        throw STALE;
      }

      const credentials = Credential.collection;

      const pending = {
        tenantId: scope.tenantId,
        identityId: scope.identityId,
        purpose: scope.purpose,
        state: 'pending',
        consumedAt: null,
        invalidatedAt: null,
      };

      // Expired credentials retain their original deadline.
      await credentials.updateMany(
        {
          ...pending,
          expiresAt: { $lte: at },
        },
        {
          $set: {
            state: 'expired',
            updatedAt: at,
          },
          $unset: { digest: '' },
        },
        { session: context.session }
      );

      // Still-active superseded credentials are invalidated
      // once and kept for 90 days after invalidation.
      await credentials.updateMany(
        {
          ...pending,
          expiresAt: { $gt: at },
        },
        {
          $set: {
            state: 'invalidated',
            invalidatedAt: at,
            retentionUntil: deadline(at),
            updatedAt: at,
          },
          $unset: { digest: '' },
        },
        { session: context.session }
      );

      await Credential.create([
        {
          tenantId: scope.tenantId,
          identityId: scope.identityId,
          purpose: scope.purpose,
          version: scope.version,
          digest,
          expiresAt,
          retentionUntil,
          state: 'pending',
          consumedAt: null,
          invalidatedAt: null,
        },
      ], { session: context.session });

      return true;
    }, false);
  }

  function pendingKey(input) {
    return {
      tenantId: id(input.tenantId),
      purpose: purpose(input.purpose),
      digest: hex(input.digest),
      state: 'pending',
      consumedAt: null,
      invalidatedAt: null,
    };
  }

  async function findPending(input = {}) {
    const key = pendingKey(input);

    await initialize();

    const row = await Credential.collection.findOne({
      ...key,
      expiresAt: { $gt: now() },
    });

    if (!row) return null;

    if (
      date(row.retentionUntil).getTime() !==
        deadline(row.expiresAt).getTime()
    ) {
      throw new Error('Malformed recovery retention state');
    }

    return {
      tenantId: id(row.tenantId),
      purpose: purpose(row.purpose),
      identityId: id(row.identityId),
      version: hex(row.version),
      expiresAt: date(row.expiresAt),
      consumedAt: null,
      invalidatedAt: null,
      retentionUntil: date(row.retentionUntil),
    };
  }

  async function consumeAndVerifyEmail(input = {}) {
    const key = pendingKey(input);

    if (key.purpose !== VERIFY) {
      throw new TypeError('Invalid verification purpose');
    }

    const scope = {
      tenantId: key.tenantId,
      identityId: id(input.identityId),
      purpose: key.purpose,
      version: hex(input.version),
    };

    return transaction(async context => {
      const account = await eligible(context, scope, true);

      if (!account || account.account.emailVerified === true) {
        throw STALE;
      }

      const at = now();
      const retentionUntil = deadline(at);

      const pending = await Credential.collection.findOne(
        {
          ...key,
          identityId: scope.identityId,
          version: scope.version,
          expiresAt: { $gt: at },
        },
        { session: context.session }
      );

      if (!pending) throw STALE;

      if (
        date(pending.retentionUntil).getTime() !==
          deadline(pending.expiresAt).getTime()
      ) {
        throw new Error(
          'Malformed recovery retention state'
        );
      }

      const record = await Credential.collection
        .findOneAndUpdate(
          {
            ...key,
            identityId: scope.identityId,
            version: scope.version,
            expiresAt: { $gt: at },
          },
          {
            $set: {
              state: 'consumed',
              consumedAt: at,
              retentionUntil,
              updatedAt: at,
            },
            $unset: { digest: '' },
          },
          {
            session: context.session,
            returnDocument: 'after',
          }
        );

      if (!record) {
        throw STALE;
      }

      const result = await context.masterDb
        .collection('identities')
        .updateOne(
          {
            _id: account.account._id,
            status: 'active',
            email: account.account.email,
          },
          {
            $set: {
              emailVerified: true,
              credentialVersion: randomUUID(),
              updatedAt: at,
            },
          },
          { session: context.session }
        );

      if (result.matchedCount !== 1) {
        throw STALE;
      }

      return {
        tenantId: scope.tenantId,
        identityId: scope.identityId,
        purpose: VERIFY,
        consumed: true,
        consumedAt: at,
        retentionUntil,
        emailVerified: true,
      };
    }, null);
  }

  async function consumeAndResetGlobally(input = {}) {
    const key = pendingKey(input);

    if (key.purpose !== RESET) {
      throw new TypeError('Invalid password reset purpose');
    }

    if (generationEnforcementConfirmed !== true) {
      const error = new Error(
        'Global session generation enforcement is required'
      );

      error.code = 'RECOVERY_GENERATION_REQUIRED';

      throw error;
    }

    const scope = {
      tenantId: key.tenantId,
      identityId: id(input.identityId),
      purpose: RESET,
      version: hex(input.version),
    };

    const passwordHash = input.passwordHash;

    if (
      typeof passwordHash !== 'string' ||
      !passwordHash.startsWith('$argon2id$') ||
      passwordHash.length > 1024 ||
      /\s/u.test(passwordHash)
    ) {
      throw new TypeError('Invalid password reset hash');
    }

    return transaction(async context => {
      const account = await eligible(
        context,
        scope,
        true
      );

      if (!account) throw STALE;

      const at = now();
      const retentionUntil = deadline(at);
      const credentials = Credential.collection;

      const filter = {
        ...key,
        identityId: scope.identityId,
        version: scope.version,
        expiresAt: { $gt: at },
      };

      const pending = await credentials.findOne(
        filter,
        { session: context.session }
      );

      if (!pending) throw STALE;

      if (
        date(pending.retentionUntil).getTime() !==
          deadline(pending.expiresAt).getTime()
      ) {
        throw new Error(
          'Malformed recovery retention state'
        );
      }

      const consumed = await credentials.findOneAndUpdate(
        {
          ...filter,
          _id: pending._id,
        },
        {
          $set: {
            state: 'consumed',
            consumedAt: at,
            retentionUntil,
            updatedAt: at,
          },
          $unset: {
            digest: '',
          },
        },
        {
          session: context.session,
          returnDocument: 'after',
        }
      );

      if (!consumed) throw STALE;

      // Update the password and rotate the global session
      // generation within the same transaction.
      const identity = await context.masterDb
        .collection('identities')
        .updateOne(
          {
            _id: account.account._id,
            status: 'active',
            email: account.account.email,
          },
          {
            $set: {
              passwordHash,
              credentialVersion: randomUUID(),
              sessionGeneration: randomUUID(),
              updatedAt: at,
            },
          },
          {
            session: context.session,
          }
        );

      if (identity.matchedCount !== 1) {
        throw STALE;
      }

      // Invalidate all other pending credentials belonging
      // to this global identity, across every tenant.
      const pendingIdentity = {
        identityId: scope.identityId,
        state: 'pending',
        consumedAt: null,
        invalidatedAt: null,
      };

      await credentials.updateMany(
        {
          ...pendingIdentity,
          expiresAt: { $lte: at },
        },
        {
          $set: {
            state: 'expired',
            updatedAt: at,
          },
          $unset: {
            digest: '',
          },
        },
        { session: context.session }
      );

      await credentials.updateMany(
        {
          ...pendingIdentity,
          expiresAt: { $gt: at },
        },
        {
          $set: {
            state: 'invalidated',
            invalidatedAt: at,
            retentionUntil,
            updatedAt: at,
          },
          $unset: {
            digest: '',
          },
        },
        { session: context.session }
      );

      return {
        tenantId: scope.tenantId,
        identityId: scope.identityId,
        purpose: RESET,
        consumed: true,
        consumedAt: at,
        retentionUntil,
        globalSessionsInvalidated: true,
      };
    }, null);
  }

  return {
    initialize,
    resolveEligible,
    issueIfCurrent,
    findPending,
    consumeAndVerifyEmail,
    consumeAndResetGlobally,
  };
}

module.exports = {
  createRecoveryCredentialRepository,
};
