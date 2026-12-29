'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID, randomBytes } = require('node:crypto');

const {
  createRecoveryCredentialRepository,
} = require('../../src/repositories/recovery-credential.repository');

const {
  RECOVERY_RETENTION_MS,
} = require('../../src/models/recovery-credential.model');

const uri = process.env.TENANTOS_TEST_MONGODB_RS_URI;

const expectedUri =
  'mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true';

const digest = () => randomBytes(32).toString('hex');

test(
  'persistent recovery issuance, replacement and atomic email verification',
  {
    skip: uri !== expectedUri,
    timeout: 60000,
  },
  async () => {
    const suffix = randomUUID().replace(/-/g, '');

    const masterName = 'tenantos_rec_m_' + suffix;
    const tenantName = 'tenantos_rec_a_' + suffix;

    const connection = mongoose.createConnection(uri, {
      dbName: masterName,
      autoCreate: false,
      autoIndex: false,
    });

    try {
      await connection.asPromise();

      const client = connection.getClient();
      const master = connection.db;
      const tenantDb = client.db(tenantName);

      const tenantId = new mongoose.Types.ObjectId();
      const identityId = new mongoose.Types.ObjectId();

      await master.collection('tenants').insertOne({
        _id: tenantId,
        status: 'active',
        _internal: {
          database: tenantName,
        },
      });

      await master.collection('identities').insertOne({
        _id: identityId,
        email: 'person@example.com',
        status: 'active',
        emailVerified: false,
        passwordHash: 'test-placeholder-hash',
      });

      await tenantDb.collection('memberships').insertOne({
        userId: String(identityId),
        role: 'member',
        status: 'active',
      });

      const repository =
        createRecoveryCredentialRepository({
          masterConnection: connection,
        });

      const scope = {
        tenantId: String(tenantId),
        email: 'person@example.com',
        purpose: 'email-verification',
      };

      const account = await repository.resolveEligible(scope);

      assert.equal(account.identityId, String(identityId));
      assert.equal(account.verified, false);

      assert.deepEqual(Object.keys(account).sort(), [
        'email',
        'identityId',
        'tenantId',
        'verified',
        'version',
      ]);

      async function issue(tokenDigest) {
        const expiresAt = new Date(Date.now() + 60000);

        return repository.issueIfCurrent({
          ...scope,
          identityId: account.identityId,
          version: account.version,
          digest: tokenDigest,
          expiresAt,
          retentionUntil: new Date(
            expiresAt.getTime() + RECOVERY_RETENTION_MS
          ),
        });
      }

      const first = digest();
      const second = digest();

      assert.equal(await issue(first), true);
      assert.equal(await issue(second), true);

      assert.equal(
        await repository.findPending({
          tenantId: scope.tenantId,
          purpose: scope.purpose,
          digest: first,
        }),
        null
      );

      const credentials =
        connection.models.RecoveryCredential.collection;

      const replaced = await credentials.findOne({
        state: 'invalidated',
      });

      assert.ok(replaced.invalidatedAt instanceof Date);
      assert.equal(Object.hasOwn(replaced, 'digest'), false);

      assert.equal(
        replaced.retentionUntil.getTime(),
        replaced.invalidatedAt.getTime() +
          RECOVERY_RETENTION_MS
      );

      console.log('PASS: replacement invalidates prior credentials');

      const key = {
        tenantId: scope.tenantId,
        purpose: scope.purpose,
        digest: second,
      };

      const pending = await repository.findPending(key);

      assert.ok(pending);
      assert.equal(Object.hasOwn(pending, 'digest'), false);
      assert.equal(Object.hasOwn(pending, 'email'), false);

      assert.equal(
        await repository.findPending({
          ...key,
          tenantId: 'f'.repeat(24),
        }),
        null
      );

      const input = {
        ...key,
        identityId: pending.identityId,
        version: pending.version,
      };

      const results = await Promise.all([
        repository.consumeAndVerifyEmail(input),
        repository.consumeAndVerifyEmail(input),
      ]);

      assert.equal(results.filter(Boolean).length, 1);

      const receipt = results.find(Boolean);

      assert.equal(receipt.emailVerified, true);
      assert.equal(receipt.consumed, true);

      assert.equal(
        receipt.retentionUntil.getTime(),
        receipt.consumedAt.getTime() +
          RECOVERY_RETENTION_MS
      );

      const updated = await master.collection('identities')
        .findOne({ _id: identityId });

      assert.equal(updated.emailVerified, true);

      const consumed = await credentials.findOne({
        state: 'consumed',
      });

      assert.equal(Object.hasOwn(consumed, 'digest'), false);

      assert.equal(
        await repository.consumeAndVerifyEmail(input),
        null
      );

      assert.equal(
        await repository.findPending(key),
        null
      );

      assert.equal(await issue(digest()), false);

      console.log('PASS: exactly one verification consumes credential');
      console.log('PASS: identity verification and consumption commit together');
      console.log('PASS: replay and stale issuance rejected');
      console.log('PASS: consumed digest erased');

      await assert.rejects(
        repository.consumeAndResetGlobally({
          ...input,
          purpose: 'password-reset',
        }),
        { code: 'RECOVERY_GENERATION_REQUIRED' }
      );

      console.log('PASS: global reset remains fail-closed');

      let recoveryNow = Date.now();

      const timedRecovery =
        createRecoveryCredentialRepository({
          masterConnection: connection,
          clock: () => new Date(recoveryNow),
          generationEnforcementConfirmed: true,
        });

      const resetScope = {
        ...scope,
        purpose: 'password-reset',
      };

      const resetAccount =
        await timedRecovery.resolveEligible(resetScope);

      async function timedIssue(account, token, lifetime) {
        const expiresAt = new Date(
          recoveryNow + lifetime
        );

        const retentionUntil = new Date(
          expiresAt.getTime() + RECOVERY_RETENTION_MS
        );

        const result = await timedRecovery.issueIfCurrent({
          ...resetScope,
          identityId: account.identityId,
          version: account.version,
          digest: token,
          expiresAt,
          retentionUntil,
        });

        return { result, retentionUntil };
      }

      const expiringDigest = digest();

      const expiring = await timedIssue(
        resetAccount,
        expiringDigest,
        1000
      );

      assert.equal(expiring.result, true);

      recoveryNow += 2000;

      assert.equal(
        await timedRecovery.findPending({
          tenantId: resetScope.tenantId,
          purpose: resetScope.purpose,
          digest: expiringDigest,
        }),
        null
      );

      const replacementDigest = digest();

      assert.equal(
        (await timedIssue(
          resetAccount,
          replacementDigest,
          60000
        )).result,
        true
      );

      const expiredRow = await credentials.findOne({
        state: 'expired',
        purpose: 'password-reset',
      });

      assert.ok(expiredRow);

      assert.equal(
        Object.hasOwn(expiredRow, 'digest'),
        false
      );

      assert.deepEqual(
        expiredRow.retentionUntil,
        expiring.retentionUntil
      );

      console.log('PASS: expired credential rejected');
      console.log('PASS: expired replacement preserves original deadline');

      // Address changes must rotate the credential version.
      await master.collection('identities').updateOne(
        { _id: identityId },
        {
          $set: {
            email: 'changed@example.com',
            credentialVersion: randomUUID(),
            emailVerified: false,
          },
        }
      );

      assert.equal(
        await timedRecovery.consumeAndResetGlobally({
          tenantId: resetScope.tenantId,
          purpose: resetScope.purpose,
          digest: replacementDigest,
          identityId: resetAccount.identityId,
          version: resetAccount.version,
          passwordHash: '$argon2id$integration-fixture',
        }),
        null
      );

      assert.equal(
        (await timedIssue(
          resetAccount,
          digest(),
          60000
        )).result,
        false
      );

      console.log('PASS: changed email rejects stale recovery credentials');

      // Restore fixture address with a new credential version
      // before testing tenant suspension.
      await master.collection('identities').updateOne(
        { _id: identityId },
        {
          $set: {
            email: scope.email,
            credentialVersion: randomUUID(),
          },
        }
      );

      assert.ok(await repository.resolveEligible(scope));

      await master.collection('tenants').updateOne(
        { _id: tenantId },
        { $set: { status: 'suspended' } }
      );

      assert.equal(
        await repository.resolveEligible(scope),
        null
      );

      console.log('PASS: suspended tenant is ineligible');
    } finally {
      try {
        if (connection.readyState === 1) {
          const client = connection.getClient();

          await client.db(masterName).dropDatabase();
          await client.db(tenantName).dropDatabase();
        }
      } finally {
        await connection.close();
      }
    }
  }
);
