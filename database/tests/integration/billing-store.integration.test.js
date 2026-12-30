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
  createMasterDatabaseProvider,
} = require('../../src/database/master-database-provider');

const {
  createTenantConnectionManager,
} = require('../../src/database/tenant-connection-manager');

const {
  createTenantDatabaseProvider,
} = require('../../src/database/tenant-database-provider');

const {
  createBillingStore,
  createBillingPersistence,
  createBillingTenantModelRegistry,
} = require('../../src/database/billing-store');

const {
  reportingIdentifier,
} = require('../../src/repositories/usage.repository');

const uri =
  process.env.TENANTOS_TEST_MONGODB_BILLING_URI;

test(
  'Integrated billing store and tenant provider compatibility',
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
      'tenantos_it_store_master_' + suffix,
      'tenantos_it_store_a_' + suffix,
      'tenantos_it_store_b_' + suffix,
    ];

    const masterConnection =
      mongoose.createConnection(uri, {
        dbName: names[0],
        autoIndex: false,
        autoCreate: false,
        maxPoolSize: 5,
        serverSelectionTimeoutMS: 10000,
      });

    let provider = null;

    try {
      await masterConnection.asPromise();

      const master =
        createMasterDatabaseProvider({
          masterConnection,
        });

      master.billingPersistence =
        createBillingPersistence({
          masterConnection,
          livemode: false,

          maxClockSkewMs: 30000,

          webhookPolicy: {
            leaseDurationMs: 60000,
            maxAttempts: 5,
            baseRetryDelayMs: 1000,
            maxRetryDelayMs: 10000,
          },
        });

      const connectionManager =
        createTenantConnectionManager({
          uri,
          maxCachedConnections: 5,
          maxPoolSize: 5,
        });

      provider = createTenantDatabaseProvider({
        connectionManager,

        modelRegistry:
          createBillingTenantModelRegistry(),
      });

      const store = createBillingStore({
        masterConnection,
        master,
        provider,
      });

      const tenantA =
        new mongoose.Types.ObjectId();

      const tenantB =
        new mongoose.Types.ObjectId();

      const aId = String(tenantA);
      const bId = String(tenantB);

      await master.Tenant.collection.insertMany([
        {
          _id: tenantA,
          slug: 'billing-store-a',
          name: 'Billing Store A',
          status: 'active',

          _internal: {
            database: names[1],
          },
        },

        {
          _id: tenantB,
          slug: 'billing-store-b',
          name: 'Billing Store B',
          status: 'active',

          _internal: {
            database: names[2],
          },
        },
      ]);

      const start =
        Math.floor(Date.now() / 1000) - 3600;

      const end = start + 30 * 86400;

      function snapshot(label) {
        return {
          id: 'sub_' + label,
          itemId: 'si_' + label,
          priceId: 'price_' + label,
          planName: 'Integrated billing plan',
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
      }

      async function prepareTenant(
        tenantId,
        label
      ) {
        const repo = await store.forTenant({
          tenantId,
        });

        const sub = snapshot(label);

        const saved = await repo.commit({
          tenantId,
          expectedRevision: 0,
          customerId: 'cus_' + label,
          subscription: sub,
        });

        assert.equal(saved.applied, true);

        const tenant =
          await master.tenantRepository.findById({
            tenantId,
          });

        const models =
          await provider.getTenantModels(tenant);

        const period =
          await models.SubscriptionPeriod
            .findOne({})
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

        return {
          repo,
          models,
          tenantId,
          scope: { tenantId },

          span: {
            subscriptionId: sub.id,
            itemId: sub.itemId,
            meterId: sub.meter.id,
            start,
            end,
          },

          at,
        };
      }

      await t.test(
        'Master store exposes exactly three M2 operations',
        () => {
          assert.deepEqual(
            Object.keys(store).sort(),
            [
              'dueTenants',
              'forTenant',
              'tenantForCustomer',
            ]
          );
        }
      );

      const a = await prepareTenant(
        aId,
        'storea'
      );

      const b = await prepareTenant(
        bId,
        'storeb'
      );

      await t.test(
        'Tenant store exposes exactly ten required operations',
        () => {
          const actual = Object.keys(a.repo)
            .filter(key => key !== 'tenantId')
            .sort();

          assert.deepEqual(actual, [
            'account',
            'claim',
            'commit',
            'complete',
            'periodAt',
            'received',
            'record',
            'reject',
            'reserve',
            'usage',
          ]);

          assert.equal(a.repo.tenantId, aId);

          for (const method of actual) {
            assert.equal(
              typeof a.repo[method],
              'function'
            );
          }
        }
      );

      await t.test(
        'Composite registry preserves authentication, RBAC and all billing models',
        () => {
          assert.equal(
            Object.keys(a.models).length,
            13
          );

          for (const name of [
            'Membership',
            'Session',
            'Role',
            'Permission',
            'RolePermission',
            'BillingAccountState',
            'Subscription',
            'SubscriptionPeriod',
            'UsageRecord',
            'UsageBatch',
            'WebhookEvent',
            'Invoice',
            'Payment',
          ]) {
            assert.ok(a.models[name], name);

            assert.equal(
              a.models[name].db.name,
              names[1]
            );

            assert.equal(
              b.models[name].db.name,
              names[2]
            );

            assert.notEqual(
              a.models[name],
              b.models[name]
            );
          }
        }
      );

      await t.test(
        'Master customer lookup resolves trusted tenant ownership',
        async () => {
          assert.equal(
            await store.tenantForCustomer({
              customerId: 'cus_storea',
            }),
            aId
          );

          assert.equal(
            await store.tenantForCustomer({
              customerId: 'cus_storeb',
            }),
            bId
          );

          assert.equal(
            await store.tenantForCustomer({
              customerId: 'cus_missing',
            }),
            null
          );
        }
      );

      await t.test(
        'Unknown tenants are rejected',
        async () => {
          await assert.rejects(
            store.forTenant({
              tenantId: String(
                new mongoose.Types.ObjectId()
              ),
            }),
            {
              code: 'TENANT_NOT_ACTIVE',
            }
          );
        }
      );

      await t.test(
        'Bound store rejects another tenant scope',
        async () => {
          await assert.rejects(
            a.repo.account({
              tenantId: bId,
            }),
            {
              code: 'TENANT_SCOPE_VIOLATION',
            }
          );
        }
      );

      await t.test(
        'Store rejects a provider returning the wrong database models',
        async () => {
          const wrongStore = createBillingStore({
            masterConnection,
            master,

            provider: {
              async getTenantModels() {
                return b.models;
              },
            },
          });

          await assert.rejects(
            wrongStore.forTenant({
              tenantId: aId,
            }),
            {
              code: 'TENANT_SCOPE_VIOLATION',
            }
          );
        }
      );

      await t.test(
        'Existing bound repository rejects suspended tenant access',
        async () => {
          await master.Tenant.collection.updateOne(
            { _id: tenantA },

            {
              $set: {
                status: 'suspended',
              },
            }
          );

          try {
            await assert.rejects(
              a.repo.account(a.scope),
              {
                code: 'TENANT_NOT_ACTIVE',
              }
            );

            await assert.rejects(
              store.forTenant(a.scope),
              {
                code: 'TENANT_NOT_ACTIVE',
              }
            );

            const other =
              await b.repo.account(b.scope);

            assert.equal(
              other.customerId,
              'cus_storeb'
            );
          } finally {
            await master.Tenant.collection.updateOne(
              { _id: tenantA },

              {
                $set: {
                  status: 'active',
                },
              }
            );
          }
        }
      );

      await t.test(
        'Bound store rejects tenant database reassignment',
        async () => {
          await master.Tenant.collection.updateOne(
            { _id: tenantA },

            {
              $set: {
                '_internal.database':
                  'tenantos_test_reassigned',
              },
            }
          );

          try {
            await assert.rejects(
              a.repo.account(a.scope),
              {
                code: 'TENANT_SCOPE_VIOLATION',
              }
            );
          } finally {
            await master.Tenant.collection.updateOne(
              { _id: tenantA },

              {
                $set: {
                  '_internal.database': names[1],
                },
              }
            );
          }
        }
      );

      await t.test(
        'No pending usage produces no due tenants',
        async () => {
          const due = await store.dueTenants({
            now: Date.now(),
            limit: 100,
          });

          assert.deepEqual(due, []);
        }
      );

      await t.test(
        'Usage recording through the store becomes discoverable',
        async () => {
          for (const tenant of [a, b]) {
            const result = await tenant.repo.record({
              ...tenant.scope,
              ...tenant.span,
              metric: 'api_requests',
              id: 'integrated-request-one',
              quantity: 1,
              at: tenant.at,
              method: 'GET',
              path: '/api/v1/projects',
            });

            assert.equal(result.duplicate, false);
          }

          const due = await store.dueTenants({
            now: Date.now(),
            limit: 100,
          });

          assert.deepEqual(
            [...due].sort(),
            [aId, bId].sort()
          );
        }
      );

      await t.test(
        'Bounded discovery rotates between tenants',
        async () => {
          const first =
            await store.dueTenants({
              now: Date.now(),
              limit: 1,
            });

          const second =
            await store.dueTenants({
              now: Date.now(),
              limit: 1,
            });

          assert.equal(first.length, 1);
          assert.equal(second.length, 1);

          assert.notEqual(
            first[0],
            second[0]
          );
        }
      );

      await t.test(
        'Store discovers and synchronizes independent tenant batches',
        async () => {
          for (const tenant of [a, b]) {
            const now = Date.now();

            const batch = await tenant.repo.claim({
              ...tenant.scope,
              metric: 'api_requests',
              token: randomUUID(),
              now,
              leaseUntil: now + 120000,
              limit: 500,
            });

            assert.ok(batch);

            assert.equal(
              batch.tenantId,
              tenant.tenantId
            );

            assert.equal(
              batch.events.length,
              1
            );

            assert.equal(
              await tenant.repo.complete({
                ...tenant.scope,
                id: batch.id,
                token: batch.token,

                identifier: reportingIdentifier(
                  tenant.tenantId,
                  batch.id
                ),

                syncedAt: Date.now(),
              }),
              true
            );

            const summary = await tenant.repo.usage({
              ...tenant.scope,
              ...tenant.span,
              metric: 'api_requests',
            });

            assert.equal(
              summary.events.length,
              1
            );

            assert.equal(
              summary.syncStatus,
              'synced'
            );
          }
        }
      );

      await t.test(
        'Completed usage no longer appears as due synchronization work',
        async () => {
          const due = await store.dueTenants({
            now: Date.now(),
            limit: 100,
          });

          assert.deepEqual(due, []);
        }
      );

      await t.test(
        'Both tenant stores preserve independent customer bindings',
        async () => {
          const first =
            await a.repo.account(a.scope);

          const second =
            await b.repo.account(b.scope);

          assert.equal(
            first.customerId,
            'cus_storea'
          );

          assert.equal(
            second.customerId,
            'cus_storeb'
          );
        }
      );

      await t.test(
        'Restarted store can resolve previously persisted billing state',
        async () => {
          const restarted = createBillingStore({
            masterConnection,
            master,
            provider,
          });

          const repo = await restarted.forTenant({
            tenantId: aId,
          });

          const state = await repo.account({
            tenantId: aId,
          });

          assert.equal(state.revision, 1);

          assert.equal(
            state.customerId,
            'cus_storea'
          );
        }
      );
    } finally {
      try {
        if (provider) {
          await provider.closeAll();
        }
      } finally {
        try {
          if (masterConnection.readyState === 1) {
            const client =
              masterConnection.getClient();

            for (const name of names) {
              assert.match(
                name,
                /^tenantos_it_store_(master|a|b)_[a-f0-9]{32}$/u
              );

              await client.db(name).dropDatabase();
            }
          }
        } finally {
          await masterConnection.destroy();
        }
      }
    }
  }
);
