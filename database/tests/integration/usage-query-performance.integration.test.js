'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');

const database = require('../../src');

const uri = process.env.TENANTOS_TEST_MONGODB_BILLING_URI;

const INDEX_NAME = 'usage_pending_order';

function collectStages(value, stages = []) {
  if (!value || typeof value !== 'object') {
    return stages;
  }

  if (typeof value.stage === 'string') {
    stages.push(value.stage);
  }

  for (const child of Object.values(value)) {
    collectStages(child, stages);
  }

  return stages;
}

test(
  'Pending usage discovery uses an ordered tenant-scoped index',
  {
    skip: !uri,
    timeout: 120000,
  },
  async t => {
    assert.equal(
      uri,
      'mongodb://127.0.0.1:27018',
      'Performance fixtures require the dedicated local MongoDB'
    );

    const dbName =
      'tenantos_test_perf_' +
      randomUUID().replace(/-/g, '');

    const connection = await mongoose.createConnection(uri, {
      dbName,
      autoIndex: false,
      autoCreate: false,
      serverSelectionTimeoutMS: 10000,
    }).asPromise();

    try {
      const registry =
        database.createTenantBillingModelRegistry();

      const { UsageRecord } =
        registry.getModels(connection);

      await UsageRecord.createCollection();
      await UsageRecord.createIndexes();

      const collection = connection.db.collection(
        UsageRecord.collection.name
      );

      const tenantId = new mongoose.Types.ObjectId();

      const foreignTenantId =
        new mongoose.Types.ObjectId();

      const base =
        Math.floor(Date.now() / 1000) - 100000;

      const total = 6000;

      // Synthetic query-planning fixtures.
      // These intentionally bypass schema validation.

      for (let offset = 0; offset < total; offset += 500) {
        const records = [];

        for (
          let i = offset;
          i < Math.min(offset + 500, total);
          i++
        ) {
          const period = Math.floor(i / 1000);
          const start = base + period * 10000;

          records.push({
            tenantId,
            id: `historical_${i}`,
            metric: 'api_requests',
            quantity: 1,
            subscriptionId: `sub_fixture_${period}`,
            itemId: `si_fixture_${period}`,
            meterId: 'mtr_fixture',
            start,
            end: start + 10000,
            at: start + (i % 1000),
            batchId: `batch_fixture_${Math.floor(i / 100)}`,
          });
        }

        await collection.insertMany(records);
      }

      const pendingBase = {
        tenantId,
        metric: 'api_requests',
        quantity: 1,
        subscriptionId: 'sub_pending',
        itemId: 'si_pending',
        meterId: 'mtr_fixture',
        start: base,
        end: base + 10000,
        batchId: null,
      };

      await collection.insertMany([
        {
          ...pendingBase,
          id: 'pending_b',
          at: base + 100,
        },
        {
          ...pendingBase,
          id: 'pending_a',
          at: base + 100,
        },
        {
          ...pendingBase,
          id: 'pending_later',
          at: base + 200,
        },
        {
          ...pendingBase,
          tenantId: foreignTenantId,
          id: 'foreign_pending',
          at: base + 10,
        },
      ]);

      const filter = {
        tenantId,
        metric: 'api_requests',
        batchId: null,
      };

      function orderedQuery() {
        return collection.find(filter)
          .sort({ at: 1, id: 1 });
      }

      await t.test(
        'MongoDB installs the exact compound index',
        async () => {
          const indexes = await collection.indexes();

          const index = indexes.find(
            entry => entry.name === INDEX_NAME
          );

          assert.ok(index);

          assert.deepEqual(
            Object.entries(index.key),
            [
              ['tenantId', 1],
              ['metric', 1],
              ['batchId', 1],
              ['at', 1],
              ['id', 1],
            ]
          );
        }
      );

      await t.test(
        'Discovery preserves oldest-first ordering and deterministic ties',
        async () => {
          const rows = await orderedQuery().toArray();

          assert.deepEqual(
            rows.map(row => row.id),
            [
              'pending_a',
              'pending_b',
              'pending_later',
            ]
          );

          assert.ok(
            rows.every(
              row => String(row.tenantId) === String(tenantId)
            )
          );
        }
      );

      await t.test(
        'Ordered index avoids scanning historical usage records',
        async () => {
          const explanation = await orderedQuery()
            .hint(INDEX_NAME)
            .limit(1)
            .explain('executionStats');

          const stats = explanation.executionStats;

          const stages = collectStages(
            explanation.queryPlanner.winningPlan
          );

          assert.equal(stats.nReturned, 1);

          assert.ok(stages.includes('IXSCAN'));

          assert.ok(
            !stages.includes('SORT'),
            'Index must avoid a blocking sort'
          );

          assert.ok(
            stats.totalDocsExamined <= 1,
            `Unexpected document scan: ${stats.totalDocsExamined}`
          );

          console.log(
            'Index execution statistics:',
            {
              keysExamined: stats.totalKeysExamined,
              documentsExamined: stats.totalDocsExamined,
              recordsReturned: stats.nReturned,
            }
          );
        }
      );

      await t.test(
        'Optimized and natural-scan queries return the same event',
        async () => {
          const original = await orderedQuery()
            .hint({ $natural: 1 })
            .limit(1)
            .next();

          const optimized = await orderedQuery()
            .hint(INDEX_NAME)
            .limit(1)
            .next();

          const automatic = await orderedQuery()
            .limit(1)
            .next();

          assert.equal(original.id, 'pending_a');

          assert.equal(optimized.id, original.id);

          assert.equal(automatic.id, original.id);
        }
      );
    } finally {
      try {
        assert.match(
          dbName,
          /^tenantos_test_perf_[a-f0-9]{32}$/
        );

        await connection.dropDatabase();
      } finally {
        await connection.close();
      }
    }
  }
);
