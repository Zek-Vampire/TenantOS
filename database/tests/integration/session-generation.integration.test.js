'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID, randomBytes } = require('node:crypto');

const {
  createGenerationAuthRepository,
  findAuthenticationIdentity,
} = require('../../src/repositories/generation-auth.repository');

const uri = process.env.TENANTOS_TEST_MONGODB_RS_URI;

const expectedUri =
  'mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true';

const {
  createRecoveryCredentialRepository,
} = require('../../src/repositories/recovery-credential.repository');

const {
  RECOVERY_RETENTION_MS,
} = require('../../src/models/recovery-credential.model');

const hash = () => randomBytes(32).toString('hex');

test(
  'global identity generation invalidates sessions in Acme and Globex',
  {
    skip: uri !== expectedUri,
    timeout: 60000,
  },
  async () => {
    const suffix = randomUUID().replace(/-/g, '');

    const masterName = 'tenantos_gen_m_' + suffix;
    const acmeName = 'tenantos_gen_a_' + suffix;
    const globexName = 'tenantos_gen_g_' + suffix;

    const connection = mongoose.createConnection(uri, {
      dbName: masterName,
      autoCreate: false,
      autoIndex: false,
    });

    try {
      await connection.asPromise();

      const client = connection.getClient();
      const master = connection.db;

      const identityId = new mongoose.Types.ObjectId();
      const userId = String(identityId);

      await master.collection('identities').insertOne({
        _id: identityId,
        email: 'person@example.com',
        passwordHash: 'test-password-hash',
        status: 'active',
      });

      async function tenant(name) {
        const tenantObjectId = new mongoose.Types.ObjectId();
        const tenantId = String(tenantObjectId);

        await master.collection('tenants').insertOne({
          _id: tenantObjectId,
          status: 'active',
          _internal: { database: name },
        });

        const db = client.db(name);

        await db.collection('memberships').insertOne({
          userId,
          role: 'member',
          status: 'active',
        });

        await db.collection('sessions').createIndex(
          { sessionId: 1 },
          { unique: true }
        );

        await db.collection('sessions').createIndex(
          { refreshTokenHash: 1 },
          { unique: true }
        );

        return {
          tenantId,
          repository: createGenerationAuthRepository({
            masterConnection: connection,
            tenantId,
          }),
        };
      }

      const acme = await tenant(acmeName);
      const globex = await tenant(globexName);

      async function snapshot() {
        return findAuthenticationIdentity({
          masterConnection: connection,
          email: 'person@example.com',
        });
      }

      const old = await snapshot();

      async function create(target, expected) {
        const token = hash();

        const result = await target.repository.create({
          tenantId: target.tenantId,
          userId,
          refreshTokenHash: token,
          expiresAt: new Date(Date.now() + 3600000),
          expectedSessionGeneration: expected,
        });

        return { result, token };
      }

      const a = await create(acme, old.sessionGeneration);
      const b = await create(globex, old.sessionGeneration);

      assert.ok(a.result);
      assert.ok(b.result);

      const rotatedHash = hash();

      const rotated = await acme.repository.rotate({
        tenantId: acme.tenantId,
        sessionId: a.result.sessionId,
        oldTokenHash: a.token,
        newTokenHash: rotatedHash,
        expiresAt: a.result.expiresAt,
      });

      assert.ok(rotated);

      console.log('PASS: valid generation permits login and refresh');

      const recovery =
        createRecoveryCredentialRepository({
          masterConnection: connection,
          generationEnforcementConfirmed: true,
        });

      async function issueReset(target) {
        const scope = {
          tenantId: target.tenantId,
          purpose: 'password-reset',
          email: 'person@example.com',
        };

        const account = await recovery.resolveEligible(scope);

        assert.ok(account);

        const digest = hash();

        const expiresAt = new Date(Date.now() + 120000);

        assert.equal(
          await recovery.issueIfCurrent({
            ...scope,
            identityId: account.identityId,
            version: account.version,
            digest,
            expiresAt,
            retentionUntil: new Date(
              expiresAt.getTime() + RECOVERY_RETENTION_MS
            ),
          }),
          true
        );

        return {
          tenantId: scope.tenantId,
          purpose: scope.purpose,
          digest,
          identityId: account.identityId,
          version: account.version,
        };
      }

      const reset = await issueReset(acme);
      const otherReset = await issueReset(globex);

      // Deliberately reject the identity update to prove
      // credential consumption rolls back on write failure.
      const rejectedHash =
        '$argon2id$integration-fixture-rejected';

      await master.command({
        collMod: 'identities',
        validator: {
          passwordHash: { $ne: rejectedHash },
        },
      });

      await assert.rejects(
        recovery.consumeAndResetGlobally({
          ...reset,
          passwordHash: rejectedHash,
        }),
        { code: 121 }
      );

      assert.ok(await recovery.findPending(reset));

      const unchanged = await snapshot();

      assert.equal(
        unchanged.sessionGeneration,
        old.sessionGeneration
      );

      assert.equal(
        unchanged.passwordHash,
        old.passwordHash
      );

      console.log('PASS: password-write failure rolls back token consumption');

      const newHash =
        '$argon2id$integration-fixture-replacement';

      const completions = await Promise.all([
        recovery.consumeAndResetGlobally({
          ...reset,
          passwordHash: newHash,
        }),
        recovery.consumeAndResetGlobally({
          ...reset,
          passwordHash: newHash,
        }),
      ]);

      assert.equal(completions.filter(Boolean).length, 1);

      const receipt = completions.find(Boolean);

      assert.equal(receipt.consumed, true);
      assert.equal(receipt.globalSessionsInvalidated, true);

      assert.equal(
        receipt.retentionUntil.getTime(),
        receipt.consumedAt.getTime() +
          RECOVERY_RETENTION_MS
      );

      assert.equal(
        await recovery.findPending(reset),
        null
      );

      assert.equal(
        await recovery.findPending(otherReset),
        null
      );

      assert.equal(
        await recovery.consumeAndResetGlobally({
          ...reset,
          passwordHash: newHash,
        }),
        null
      );

      assert.equal(
        (await snapshot()).passwordHash,
        newHash
      );

      const credentials =
        connection.models.RecoveryCredential.collection;

      const terminalRecords = await credentials.find({
        identityId: userId,
        state: {
          $in: ['consumed', 'invalidated'],
        },
      }).toArray();

      assert.equal(terminalRecords.length, 2);

      for (const row of terminalRecords) {
        assert.equal(Object.hasOwn(row, 'digest'), false);
      }

      console.log('PASS: exactly one concurrent password reset commits');
      console.log('PASS: password and generation updated atomically');
      console.log('PASS: global pending credentials invalidated');
      console.log('PASS: password reset replay rejected');
      console.log('PASS: terminal recovery digests erased');

      for (const [target, session] of [
        [acme, a],
        [globex, b],
      ]) {
        assert.equal(
          await target.repository.findById({
            tenantId: target.tenantId,
            sessionId: session.result.sessionId,
          }),
          null
        );

        assert.equal(
          await target.repository.findByRefreshTokenHash({
            tenantId: target.tenantId,
            refreshTokenHash:
              target === acme ? rotatedHash : session.token,
          }),
          null
        );

        assert.equal(
          await target.repository.rotate({
            tenantId: target.tenantId,
            sessionId: session.result.sessionId,
            oldTokenHash:
              target === acme ? rotatedHash : session.token,
            newTokenHash: hash(),
            expiresAt: session.result.expiresAt,
          }),
          null
        );

        assert.equal(
          (await create(
            target,
            old.sessionGeneration
          )).result,
          null
        );
      }

      console.log('PASS: old sessions rejected across both tenants');
      console.log('PASS: old refresh credentials cannot rotate');
      console.log('PASS: stale login snapshots cannot create sessions');

      const current = await snapshot();

      assert.notEqual(
        current.sessionGeneration,
        old.sessionGeneration
      );

      const fresh = await create(
        acme,
        current.sessionGeneration
      );

      assert.ok(fresh.result);

      assert.ok(await acme.repository.findById({
        tenantId: acme.tenantId,
        sessionId: fresh.result.sessionId,
      }));

      console.log('PASS: new generation permits fresh login');

      await master.collection('tenants').updateOne(
        { _id: new mongoose.Types.ObjectId(acme.tenantId) },
        { $set: { status: 'suspended' } }
      );

      assert.equal(
        (await create(
          acme,
          current.sessionGeneration
        )).result,
        null
      );

      assert.equal(
        await acme.repository.findById({
          tenantId: acme.tenantId,
          sessionId: fresh.result.sessionId,
        }),
        null
      );

      const globexFresh = await create(
        globex,
        current.sessionGeneration
      );

      assert.ok(globexFresh.result);

      console.log('PASS: suspended tenant rejects authentication');
      console.log('PASS: another active tenant remains independent');
    } finally {
      try {
        if (connection.readyState === 1) {
          const client = connection.getClient();

          for (const name of [
            masterName,
            acmeName,
            globexName,
          ]) {
            await client.db(name).dropDatabase();
          }
        }
      } finally {
        await connection.close();
      }
    }
  }
);
