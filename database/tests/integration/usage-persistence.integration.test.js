'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  randomUUID,
} = require('node:crypto');

const {
  setTimeout: delay,
} = require('node:timers/promises');

const mongoose = require('mongoose');

const {
  createMasterBillingPersistenceProvider,
} = require('../../src/database/master-billing-persistence-provider');

const {
  createTenantBillingModelRegistry,
} = require('../../src/models/tenant-billing-model-registry');

const {
  createBillingAccountRepository,
} = require('../../src/repositories/billing-account.repository');

const {
  createUsageRepository,
  reportingIdentifier,
  LEASE_MS,
  MAX_ATTEMPTS,
} = require('../../src/repositories/usage.repository');

const uri =
  process.env.TENANTOS_TEST_MONGODB_BILLING_URI;

test(
  'Usage persistence, immutable batches and synchronization recovery',
  {
    skip: !uri,
    timeout: 120000,
  },
  async (t) => {
    assert.equal(
      uri,
      'mongodb://127.0.0.1:27018'
    );

    const suffix =
      randomUUID().replaceAll('-', '');

    const names = [
      'tenantos_it_usage_master_' + suffix,
      'tenantos_it_usage_a_' + suffix,
      'tenantos_it_usage_b_' + suffix,
    ];

    const master = mongoose.createConnection(
      uri,
      {
        dbName: names[0],
        autoIndex: false,
        autoCreate: false,
        serverSelectionTimeoutMS: 10000,
        maxPoolSize: 10,
      }
    );

    try {
      await master.asPromise();

      const masterProvider =
        createMasterBillingPersistenceProvider({
          masterConnection: master,
          livemode: false,

          policy: {
            leaseDurationMs: 60000,
            maxAttempts: 5,
            baseRetryDelayMs: 1000,
            maxRetryDelayMs: 10000,
          },
        });

      await masterProvider.initializeIndexes();

      const registry =
        createTenantBillingModelRegistry();

      const start =
        Math.floor(Date.now() / 1000) - 3600;

      const end = start + 30 * 86400;

      async function createTenant(name, label) {
        const tenantId =
          new mongoose.Types.ObjectId().toString();

        const connection = master.useDb(name, {
          useCache: true,
        });

        const models = registry.getModels(connection);

        await Promise.all(
          Object.values(models).map(
            model => model.createIndexes()
          )
        );

        const accountRepository =
          createBillingAccountRepository({
            ...models,
            tenantId,
            livemode: false,

            billingCustomerRepository:
              masterProvider.billingCustomerRepository,

            webhookIdempotencyRepository:
              masterProvider.webhookIdempotencyRepository,
          });

        const customerId = 'cus_' + label;

        const snapshot = {
          id: 'sub_' + label,
          itemId: 'si_' + label,
          priceId: 'price_' + label,
          planName: 'Usage integration plan',
          interval: 'month',
          intervalCount: 1,
          currency: 'USD',
          priceCents: null,
          status: 'active',
          cancelAtPeriodEnd: false,
          start,
          end,
          meter: {
            id: 'mtr_' + label,
            eventName: 'api_requests',
            customerKey: 'stripe_customer_id',
            valueKey: 'value',
          },
        };

        const saved = await accountRepository.commit({
          tenantId,
          expectedRevision: 0,
          customerId,
          subscription: snapshot,
        });

        assert.equal(saved.applied, true);

        const period =
          await models.SubscriptionPeriod.findOne({})
            .lean();

        const at =
          Math.ceil(period.effectiveFromAt / 1000);

        const waitMs = Math.max(
          0,
          at * 1000 - Date.now()
        );

        if (waitMs > 0) {
          await delay(waitMs + 10);
        }

        const repo = createUsageRepository({
          ...models,
          tenantId,
          accountRepository,
          maxClockSkewMs: 30000,
        });

        const scope = {
          tenantId,
          metric: 'api_requests',
        };

        const span = {
          subscriptionId: snapshot.id,
          itemId: snapshot.itemId,
          meterId: snapshot.meter.id,
          start,
          end,
        };

        return {
          tenantId,
          models,
          repo,
          accountRepository,
          snapshot,
          customerId,
          scope,
          span,
          at,
        };
      }

      const a = await createTenant(
        names[1],
        'usagea'
      );

      const b = await createTenant(
        names[2],
        'usageb'
      );

      function event(tenant, id, overrides = {}) {
        return {
          ...tenant.scope,
          ...tenant.span,
          id,
          quantity: 1,
          at: tenant.at,
          method: 'GET',
          path: '/api/v1/projects',
          ...overrides,
        };
      }

      function claimInput(tenant, overrides = {}) {
        const now = Date.now();

        return {
          ...tenant.scope,
          token: randomUUID(),
          now,
          leaseUntil: now + LEASE_MS,
          limit: 500,
          ...overrides,
        };
      }

      function leaseContext(tenant, batch) {
        return {
          tenantId: tenant.tenantId,
          id: batch.id,
          token: batch.token,
        };
      }

      async function finish(tenant, batch) {
        return tenant.repo.complete({
          ...leaseContext(tenant, batch),

          identifier: reportingIdentifier(
            tenant.tenantId,
            batch.id
          ),

          syncedAt: Date.now(),
        });
      }

      async function expireBatch(tenant, batchId) {
        const result =
          await tenant.models.UsageBatch.collection
            .updateOne(
              {
                id: batchId,
                status: 'leased',
              },
              [
                {
                  $set: {
                    leaseUntil: {
                      $subtract: [
                        { $toLong: '$$NOW' },
                        1,
                      ],
                    },
                  },
                },
              ]
            );

        assert.equal(result.matchedCount, 1);
      }

      function summary(tenant) {
        return tenant.repo.usage({
          ...tenant.scope,
          ...tenant.span,
        });
      }

      await t.test(
        'New tenant starts with empty usage',
        async () => {
          const result = await summary(a);

          assert.deepEqual(result.events, []);
          assert.equal(result.syncStatus, 'pending');
          assert.equal(result.lastSyncedAt, null);
        }
      );

      await t.test(
        'Concurrent identical API completions produce one usage record',
        async () => {
          const input = event(a, 'request-one');

          const results = await Promise.all(
            Array.from(
              { length: 12 },
              () => a.repo.record(input)
            )
          );

          assert.equal(
            results.filter(
              result => !result.duplicate
            ).length,
            1
          );

          assert.equal(
            results.filter(
              result => result.duplicate
            ).length,
            11
          );

          assert.equal(
            await a.models.UsageRecord.countDocuments(),
            1
          );
        }
      );

      await t.test(
        'Conflicting usage replay cannot overwrite original event',
        async () => {
          await assert.rejects(
            a.repo.record(event(
              a,
              'request-one',
              { path: '/api/v1/users' }
            )),
            {
              code: 'IDEMPOTENCY_CONFLICT',
            }
          );

          const result = await summary(a);

          assert.equal(
            result.events[0].path,
            '/api/v1/projects'
          );
        }
      );

      await t.test(
        'Usage repository rejects cross-tenant operations',
        async () => {
          await assert.rejects(
            a.repo.record(
              event(b, 'foreign-request')
            ),
            {
              code: 'TENANT_SCOPE_VIOLATION',
            }
          );
        }
      );

      await t.test(
        'Identical request IDs are independent across tenants',
        async () => {
          const result = await b.repo.record(
            event(b, 'request-one')
          );

          assert.equal(result.duplicate, false);

          assert.equal(
            (await summary(a)).events.length,
            1
          );

          assert.equal(
            (await summary(b)).events.length,
            1
          );
        }
      );

      await t.test(
        'Usage recording rejects forged billing quantities',
        async () => {
          await assert.rejects(
            a.repo.record(event(
              a,
              'invalid-quantity',
              { quantity: 1000 }
            )),
            {
              code: 'INVALID_BILLING_INPUT',
            }
          );
        }
      );

      let firstBatch;

      await t.test(
        'Concurrent batch claims grant exactly one worker ownership',
        async () => {
          await a.repo.record(
            event(a, 'request-two')
          );

          const claims = await Promise.all(
            Array.from(
              { length: 8 },
              () => a.repo.claim(
                claimInput(a)
              )
            )
          );

          const owned =
            claims.filter(Boolean);

          assert.equal(owned.length, 1);

          firstBatch = owned[0];

          assert.equal(firstBatch.events.length, 2);
          assert.equal(firstBatch.attempt, 1);

          const rows =
            await a.models.UsageRecord.find({})
              .lean();

          for (const row of rows) {
            assert.equal(
              row.batchId,
              firstBatch.id
            );
          }

          assert.equal(
            (await summary(a)).syncStatus,
            'syncing'
          );
        }
      );

      await t.test(
        'Late usage cannot enter an already frozen batch',
        async () => {
          await a.repo.record(
            event(a, 'request-late')
          );

          const saved =
            await a.models.UsageBatch.findOne({
              id: firstBatch.id,
            }).lean();

          assert.equal(saved.events.length, 2);

          assert.ok(
            saved.events.every(
              row => row.id !== 'request-late'
            )
          );
        }
      );

      await t.test(
        'Expired claim recovers identical batch and Stripe identifier',
        async () => {
          await expireBatch(a, firstBatch.id);

          const recovered = await a.repo.claim(
            claimInput(a)
          );

          assert.equal(
            recovered.id,
            firstBatch.id
          );

          assert.equal(
            recovered.firstAttemptAt,
            firstBatch.firstAttemptAt
          );

          assert.equal(recovered.attempt, 2);

          assert.notEqual(
            recovered.token,
            firstBatch.token
          );

          assert.deepEqual(
            recovered.events,
            firstBatch.events
          );

          assert.equal(
            await finish(a, firstBatch),
            false
          );

          assert.equal(
            await a.repo.reject({
              ...leaseContext(a, firstBatch),
              status: 'failed',
              reason: 'reconcile',
              failedAt: Date.now(),
              nextRetryAt: null,
            }),
            false
          );

          assert.equal(
            await finish(a, recovered),
            true
          );
        }
      );

      await t.test(
        'Synchronized events remain included in usage summaries',
        async () => {
          const result = await summary(a);

          assert.equal(result.events.length, 3);
          assert.ok(result.lastSyncedAt);

          // The late event is still waiting for its batch.
          assert.equal(
            result.syncStatus,
            'pending'
          );
        }
      );

      await t.test(
        'Late usage receives its own independent batch',
        async () => {
          const late = await a.repo.claim(
            claimInput(a)
          );

          assert.ok(late);

          assert.notEqual(
            late.id,
            firstBatch.id
          );

          assert.equal(late.events.length, 1);

          assert.equal(
            late.events[0].id,
            'request-late'
          );

          assert.equal(await finish(a, late), true);

          assert.equal(
            (await summary(a)).syncStatus,
            'synced'
          );

          assert.equal(
            await a.repo.claim(claimInput(a)),
            null
          );
        }
      );

      await t.test(
        'Retryable failure preserves immutable batch membership',
        async () => {
          await a.repo.record(
            event(a, 'request-retry')
          );

          const claimed = await a.repo.claim(
            claimInput(a)
          );

          const failedAt = Date.now();

          const rejected = await a.repo.reject({
            ...leaseContext(a, claimed),
            status: 'retrying',
            reason: 'network',
            failedAt,
            nextRetryAt: failedAt + 60000,
          });

          assert.equal(rejected, true);

          assert.equal(
            (await summary(a)).syncStatus,
            'retrying'
          );

          assert.equal(
            await a.repo.claim(claimInput(a)),
            null
          );

          await a.models.UsageBatch.collection.updateOne(
            {
              id: claimed.id,
            },
            [
              {
                $set: {
                  nextRetryAt: {
                    $subtract: [
                      { $toLong: '$$NOW' },
                      1,
                    ],
                  },
                },
              },
            ]
          );

          const retry = await a.repo.claim(
            claimInput(a)
          );

          assert.equal(retry.id, claimed.id);

          assert.deepEqual(
            retry.events,
            claimed.events
          );

          assert.equal(
            retry.firstAttemptAt,
            claimed.firstAttemptAt
          );

          assert.equal(await finish(a, retry), true);
        }
      );

      await t.test(
        'Exhausted final-attempt lease cannot be reclaimed for another send',
        async () => {
          await a.repo.record(
            event(a, 'request-exhausted')
          );

          const claimed = await a.repo.claim(
            claimInput(a)
          );

          // Simulate reaching the final attempt.
          await a.models.UsageBatch.collection.updateOne(
            {
              id: claimed.id,
            },
            {
              $set: {
                attempt: MAX_ATTEMPTS,
              },
            }
          );

          await expireBatch(a, claimed.id);

          assert.equal(
            await a.repo.claim(claimInput(a)),
            null
          );

          const saved =
            await a.models.UsageBatch.findOne({
              id: claimed.id,
            }).lean();

          assert.equal(saved.status, 'failed');
          assert.equal(saved.reason, 'reconcile');

          assert.equal(
            saved.attempt,
            MAX_ATTEMPTS
          );
        }
      );

      await t.test(
        'Clock skew is rejected rather than silently changing lease timing',
        async () => {
          const now = Date.now() - 120000;

          await assert.rejects(
            a.repo.claim(
              claimInput(a, {
                now,
                leaseUntil: now + LEASE_MS,
              })
            ),
            {
              code: 'BILLING_CLOCK_SKEW',
            }
          );
        }
      );

      await t.test(
        'Partial batch construction recovers the original source set',
        async () => {
          await a.repo.record(
            event(a, 'request-crash-one')
          );

          await a.repo.record(
            event(a, 'request-crash-two')
          );

          const collection =
            a.models.UsageRecord.collection;

          const originalUpdate =
            collection.updateOne;

          let updates = 0;

          collection.updateOne =
            async function (...args) {
              updates++;

              if (updates === 2) {
                throw new Error(
                  'SIMULATED_BATCH_BUILD_FAILURE'
                );
              }

              return originalUpdate.apply(
                this,
                args
              );
            };

          try {
            await assert.rejects(
              a.repo.claim(claimInput(a)),
              /SIMULATED_BATCH_BUILD_FAILURE/u
            );
          } finally {
            collection.updateOne = originalUpdate;
          }

          const building =
            await a.models.UsageBatch.findOne({
              status: 'building',
            }).lean();

          assert.ok(building);

          assert.equal(
            building.candidateIds.length,
            2
          );

          await a.repo.record(
            event(a, 'request-after-crash')
          );

          const recovered = await a.repo.claim(
            claimInput(a)
          );

          assert.equal(
            recovered.id,
            building.id
          );

          assert.deepEqual(
            recovered.events.map(row => row.id).sort(),
            [
              'request-crash-one',
              'request-crash-two',
            ]
          );

          assert.equal(
            await finish(a, recovered),
            true
          );

          const late = await a.repo.claim(
            claimInput(a)
          );

          assert.equal(late.events.length, 1);

          assert.equal(
            late.events[0].id,
            'request-after-crash'
          );

          assert.equal(await finish(a, late), true);
        }
      );

      await t.test(
        'Usage synchronization remains isolated between tenants',
        async () => {
          const batch = await b.repo.claim(
            claimInput(b)
          );

          assert.ok(batch);

          assert.equal(
            batch.customerId,
            b.customerId
          );

          assert.equal(batch.events.length, 1);

          await assert.rejects(
            a.repo.complete({
              ...leaseContext(b, batch),
              identifier: reportingIdentifier(
                b.tenantId,
                batch.id
              ),
              syncedAt: Date.now(),
            }),
            {
              code: 'TENANT_SCOPE_VIOLATION',
            }
          );

          assert.equal(
            await finish(b, batch),
            true
          );

          assert.equal(
            (await summary(b)).syncStatus,
            'synced'
          );

          assert.equal(
            (await summary(a)).syncStatus,
            'failed'
          );
        }
      );

      await t.test(
        'Changed meter mapping prevents automatic replay of frozen batch',
        async () => {
          await a.repo.record(
            event(a, 'request-meter-change')
          );

          const claimed = await a.repo.claim(
            claimInput(a)
          );

          await expireBatch(a, claimed.id);

          const account =
            await a.accountRepository.account({
              tenantId: a.tenantId,
            });

          const changed =
            await a.accountRepository.commit({
              tenantId: a.tenantId,
              expectedRevision: account.revision,

              subscription: {
                ...account.subscription,

                meter: {
                  ...account.subscription.meter,
                  valueKey: 'different_value',
                },
              },
            });

          assert.equal(changed.applied, true);

          await assert.rejects(
            a.repo.claim(claimInput(a)),
            {
              code: 'BILLING_RECONCILE',
            }
          );

          const original =
            await a.models.UsageBatch.findOne({
              id: claimed.id,
            }).lean();

          assert.equal(
            original.outboundMeter.meter.valueKey,
            'value'
          );

          assert.equal(original.attempt, 1);
        }
      );
    } finally {
      try {
        if (master.readyState === 1) {
          const client = master.getClient();

          for (const name of names) {
            assert.match(
              name,
              /^tenantos_it_usage_(master|a|b)_[a-f0-9]{32}$/u
            );

            await client.db(name).dropDatabase();
          }
        }
      } finally {
        await master.destroy();
      }
    }
  }
);
