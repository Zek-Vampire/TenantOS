'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const {
  createTenantModel,
} = require('../../src/models/tenant.model');

const {
  createTenantRepository,
} = require('../../src/repositories/tenant.repository');

const uri = process.env.TENANTOS_TEST_MONGODB_URI;

test(
  'frontend origin writes require an unchanged active tenant binding',
  {
    skip: uri !== 'mongodb://127.0.0.1:27018',
    timeout: 60000,
  },
  async () => {
    const database =
      'tenantos_active_write_' +
      randomUUID().replace(/-/g, '');

    const connection = mongoose.createConnection(uri, {
      dbName: database,
      autoIndex: false,
      autoCreate: false,
      serverSelectionTimeoutMS: 10000,
    });

    try {
      await connection.asPromise();

      const Tenant = createTenantModel(connection);

      await Tenant.createCollection();
      await Tenant.createIndexes();

      const acmeId = new mongoose.Types.ObjectId();
      const globexId = new mongoose.Types.ObjectId();

      await Tenant.collection.insertMany([
        {
          _id: acmeId,
          slug: 'acme',
          name: 'Acme',
          status: 'active',
          frontendOrigin: 'https://acme.example',
          _internal: { database: 'db_acme' },
        },
        {
          _id: globexId,
          slug: 'globex',
          name: 'Globex',
          status: 'active',
          frontendOrigin: 'https://globex.example',
          _internal: { database: 'db_globex' },
        },
      ]);

      const repository = createTenantRepository({ Tenant });

      const request = {
        tenantId: String(acmeId),
        frontendOrigin: 'https://new.acme.example',
      };

      const updated =
        await repository.updateFrontendOrigin(request);

      assert.equal(
        updated.frontendOrigin,
        request.frontendOrigin
      );

      assert.equal(updated.status, 'active');

      assert.equal(
        (
          await Tenant.collection.findOne({ _id: globexId })
        ).frontendOrigin,
        'https://globex.example'
      );

      console.log('PASS: active tenant update is isolated');

      async function reset() {
        await Tenant.collection.updateOne(
          { _id: acmeId },
          {
            $set: {
              status: 'active',
              frontendOrigin: 'https://acme.example',
              '_internal.database': 'db_acme',
            },
          }
        );
      }

      async function verifyRace(change) {
        await reset();

        let writeCalls = 0;

        const proxy = {
          findOne(filter) {
            return Tenant.findOne(filter);
          },

          findOneAndUpdate(filter, update, options) {
            writeCalls++;

            return {
              select(selection) {
                return {
                  async lean() {
                    await Tenant.collection.updateOne(
                      { _id: acmeId },
                      change
                    );

                    return Tenant.findOneAndUpdate(
                      filter,
                      update,
                      options
                    ).select(selection).lean();
                  },
                };
              },
            };
          },
        };

        const guarded = createTenantRepository({
          Tenant: proxy,
        });

        assert.equal(
          await guarded.updateFrontendOrigin(request),
          null
        );

        assert.equal(writeCalls, 1);

        const persisted =
          await Tenant.collection.findOne({ _id: acmeId });

        assert.equal(
          persisted.frontendOrigin,
          'https://acme.example'
        );

        return persisted;
      }

      const suspended = await verifyRace({
        $set: { status: 'suspended' },
      });

      assert.equal(suspended.status, 'suspended');

      console.log('PASS: concurrent suspension blocks write');

      const reassigned = await verifyRace({
        $set: { '_internal.database': 'db_reassigned' },
      });

      assert.equal(
        reassigned._internal.database,
        'db_reassigned'
      );

      console.log('PASS: concurrent reassignment blocks write');

      await verifyRace({
        $unset: { '_internal.database': '' },
      });

      console.log('PASS: concurrent binding removal blocks write');

      for (const status of ['suspended', 'provisioning']) {
        await reset();

        await Tenant.collection.updateOne(
          { _id: acmeId },
          { $set: { status } }
        );

        assert.equal(
          await repository.updateFrontendOrigin(request),
          null
        );

        console.log(`PASS: ${status} tenant cannot update origin`);
      }

      await reset();

      await Tenant.collection.updateOne(
        { _id: acmeId },
        { $unset: { '_internal.database': '' } }
      );

      assert.equal(
        await repository.updateFrontendOrigin(request),
        null
      );

      console.log('PASS: unbound tenant cannot update origin');

      assert.equal(
        (
          await Tenant.collection.findOne({ _id: globexId })
        ).frontendOrigin,
        'https://globex.example'
      );

      console.log('PASS: unrelated tenant remains unchanged');
    } finally {
      try {
        if (connection.readyState === 1) {
          await connection.dropDatabase();
        }
      } finally {
        await connection.close();
      }
    }
  }
);
