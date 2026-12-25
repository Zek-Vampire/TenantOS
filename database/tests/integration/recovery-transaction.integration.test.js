'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const {
  createMasterTransactionRunner,
} = require('../../src/database/master-transaction');

const {
  createRecoveryCredentialModel,
  RECOVERY_RETENTION_MS,
} = require('../../src/models/recovery-credential.model');

const uri = process.env.TENANTOS_TEST_MONGODB_RS_URI;

const expectedUri =
  'mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true';

test(
  'master transaction commits and rolls back across tenant databases',
  {
    skip: uri !== expectedUri,
    timeout: 60000,
  },
  async () => {
    const suffix = randomUUID().replace(/-/g, '');

    const names = [
      'tenantos_tx_m_' + suffix,
      'tenantos_tx_a_' + suffix,
      'tenantos_tx_g_' + suffix,
    ];

    const connection = mongoose.createConnection(uri, {
      dbName: names[0],
      autoIndex: false,
      autoCreate: false,
      serverSelectionTimeoutMS: 10000,
    });

    try {
      await connection.asPromise();

      const client = connection.getClient();
      const databases = names.map(name => client.db(name));

      for (const db of databases) {
        await db.createCollection('records');
      }

      const runner = createMasterTransactionRunner({
        masterConnection: connection,
      });

      await runner.run(async ({ session }) => {
        for (const db of databases) {
          await db.collection('records').insertOne(
            { key: 'committed' },
            { session }
          );
        }

        return true;
      });

      for (const db of databases) {
        assert.equal(
          await db.collection('records').countDocuments({
            key: 'committed',
          }),
          1
        );
      }

      console.log('PASS: cross-database transaction committed');

      await assert.rejects(
        runner.run(async ({ session }) => {
          for (const db of databases) {
            await db.collection('records').insertOne(
              { key: 'rollback' },
              { session }
            );
          }

          throw new Error('Expected rollback');
        }),
        /Expected rollback/
      );

      for (const db of databases) {
        assert.equal(
          await db.collection('records').countDocuments({
            key: 'rollback',
          }),
          0
        );
      }

      console.log('PASS: cross-database rollback is atomic');

      const Credential =
        createRecoveryCredentialModel(connection);

      await Credential.createCollection();
      await Credential.createIndexes();

      const expiry = new Date(Date.now() + 60000);

      const base = {
        tenantId: 'a'.repeat(24),
        identityId: 'b'.repeat(24),
        purpose: 'password-reset',
        version: 'c'.repeat(64),
        digest: 'd'.repeat(64),
        expiresAt: expiry,
        retentionUntil: new Date(
          expiry.getTime() + RECOVERY_RETENTION_MS
        ),
      };

      const credential = await Credential.create(base);

      const record = await Credential.findById(
        credential._id
      ).lean();

      assert.equal(record.state, 'pending');

      assert.equal(
        Object.hasOwn(record, 'digest'),
        false
      );

      await assert.rejects(
        Credential.create({
          ...base,
          digest: 'e'.repeat(64),
        }),
        { code: 11000 }
      );

      await assert.rejects(
        Credential.create({
          ...base,
          identityId: 'f'.repeat(24),
        }),
        { code: 11000 }
      );

      const indexes =
        await Credential.collection.listIndexes().toArray();

      assert.equal(
        indexes.some(
          index => index.expireAfterSeconds !== undefined
        ),
        false
      );

      console.log('PASS: digest excluded from normal queries');
      console.log('PASS: pending identity/purpose uniqueness');
      console.log('PASS: pending digest uniqueness');
      console.log('PASS: recovery TTL remains inactive');
    } finally {
      try {
        if (connection.readyState === 1) {
          const client = connection.getClient();

          for (const name of names) {
            await client.db(name).dropDatabase();
          }
        }
      } finally {
        await connection.close();
      }
    }
  }
);

test(
  'standalone MongoDB rejects transactional writes',
  {
    skip: process.env.TENANTOS_TEST_MONGODB_URI !==
      'mongodb://127.0.0.1:27018',
    timeout: 30000,
  },
  async () => {
    const connection = mongoose.createConnection(
      'mongodb://127.0.0.1:27018',
      {
        dbName: 'tenantos_tx_topology_probe',
        autoCreate: false,
        autoIndex: false,
        serverSelectionTimeoutMS: 10000,
      }
    );

    try {
      await connection.asPromise();

      const runner = createMasterTransactionRunner({
        masterConnection: connection,
      });

      let calls = 0;

      await assert.rejects(
        runner.run(async () => {
          calls++;
        }),
        { code: 'TRANSACTIONS_REQUIRED' }
      );

      assert.equal(calls, 0);

      console.log('PASS: standalone deployment fails closed');
    } finally {
      await connection.close();
    }
  }
);
