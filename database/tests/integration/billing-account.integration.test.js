'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  randomUUID,
} = require('node:crypto');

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

const uri =
  process.env.TENANTOS_TEST_MONGODB_BILLING_URI;

test(
  'Billing account persistence, recovery and tenant isolation',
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

    const masterName =
      'tenantos_it_account_master_' + suffix;

    const tenantAName =
      'tenantos_it_account_a_' + suffix;

    const tenantBName =
      'tenantos_it_account_b_' + suffix;

    const names = [
      masterName,
      tenantAName,
      tenantBName,
    ];

    const master = mongoose.createConnection(
      uri,
      {
        dbName: masterName,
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

      async function createTenant(name) {
        const tenantId =
          new mongoose.Types.ObjectId().toString();

        const connection =
          master.useDb(name, {
            useCache: true,
          });

        const models =
          registry.getModels(connection);

        await Promise.all(
          Object.values(models).map(
            model => model.createIndexes()
          )
        );

        const repo =
          createBillingAccountRepository({
            ...models,
            tenantId,
            livemode: false,

            billingCustomerRepository:
              masterProvider.billingCustomerRepository,

            webhookIdempotencyRepository:
              masterProvider.webhookIdempotencyRepository,
          });

        return {
          tenantId,
          models,
          repo,
          scope: { tenantId },
        };
      }

      const a = await createTenant(tenantAName);
      const b = await createTenant(tenantBName);

      const webhooks =
        masterProvider.webhookIdempotencyRepository;

      const periodStart =
        Math.floor(Date.now() / 1000) - 86400;

      const periodEnd =
        periodStart + 30 * 86400;

      function subscription(overrides = {}) {
        return {
          id: 'sub_accounta',
          itemId: 'si_accounta',
          priceId: 'price_accounta',
          planName: 'Integration plan',
          interval: 'month',
          intervalCount: 1,
          currency: 'USD',
          priceCents: 1000,
          status: 'active',
          cancelAtPeriodEnd: false,
          start: periodStart,
          end: periodEnd,
          meter: {
            id: 'mtr_accounta',
            eventName: 'api_requests',
            customerKey: 'stripe_customer_id',
            valueKey: 'value',
          },
          ...overrides,
        };
      }

      let eventSequence = 0;

      async function claimWebhook() {
        const event = {
          eventId: 'evt_account' + (++eventSequence),
          type: 'customer.subscription.updated',
          customerId: 'cus_accounta',
          subscriptionId: 'sub_accounta',
          livemode: false,
          providerCreatedAt:
            Math.floor(Date.now() / 1000),
        };

        const claimed = await webhooks.claim({
          event,
          leaseOwner: 'account-worker',
        });

        assert.equal(
          claimed.outcome,
          'claimed'
        );

        const context = {
          eventId: event.eventId,
          leaseOwner: claimed.lease.owner,
          leaseToken: claimed.lease.token,
          fence: claimed.lease.fence,
        };

        await webhooks.bindTenant({
          ...context,
          tenantId: a.tenantId,
          customerId: event.customerId,
        });

        return {
          event,
          context,
          webhookClaim: claimed.lease,
        };
      }

      await t.test(
        'New tenant account starts with revision zero',
        async () => {
          assert.deepEqual(
            await a.repo.account(a.scope),
            {
              tenantId: a.tenantId,
              revision: 0,
              customerId: null,
              subscription: null,
            }
          );
        }
      );

      await t.test(
        'Concurrent reservations share one durable operation identity',
        async () => {
          const input = {
            ...a.scope,
            kind: 'customer',
            fingerprint: 'a'.repeat(64),
            expectedRevision: 0,
            now: Date.now(),
          };

          const results = await Promise.all(
            Array.from(
              { length: 12 },
              () => a.repo.reserve(input)
            )
          );

          assert.equal(
            new Set(
              results.map(result => result.id)
            ).size,
            1
          );

          assert.equal(
            new Set(
              results.map(result => result.startedAt)
            ).size,
            1
          );

          const state =
            await a.repo.account(a.scope);

          assert.equal(state.revision, 0);
        }
      );

      await t.test(
        'Conflicting reservation fingerprint is rejected',
        async () => {
          await assert.rejects(
            a.repo.reserve({
              ...a.scope,
              kind: 'customer',
              fingerprint: 'b'.repeat(64),
              expectedRevision: 0,
              now: Date.now(),
            }),
            {
              code: 'BILLING_REVISION_CONFLICT',
            }
          );
        }
      );

      await t.test(
        'Customer commit publishes mapping and account revision',
        async () => {
          const reservation = await a.repo.reserve({
            ...a.scope,
            kind: 'customer',
            fingerprint: 'a'.repeat(64),
            expectedRevision: 0,
            now: Date.now(),
          });

          const result = await a.repo.commit({
            ...a.scope,
            expectedRevision: 0,
            customerId: 'cus_accounta',
            operation: 'customer',
            reservationId: reservation.id,
          });

          assert.equal(result.applied, true);

          const current =
            await a.repo.account(a.scope);

          assert.equal(current.revision, 1);

          assert.equal(
            current.customerId,
            'cus_accounta'
          );

          const mapping =
            await masterProvider.billingCustomerRepository
              .findByTenantId(a.scope);

          assert.equal(
            mapping.customerId,
            'cus_accounta'
          );

          const raw =
            await a.models.BillingAccountState.findOne({});

          assert.equal(raw.pendingCommit, null);

          assert.equal(
            raw.openReservations.customer,
            null
          );
        }
      );

      await t.test(
        'Stale revisions cannot update the billing account',
        async () => {
          const result = await a.repo.commit({
            ...a.scope,
            expectedRevision: 0,
            customerId: 'cus_accounta',
          });

          assert.equal(result.applied, false);

          assert.equal(
            (await a.repo.account(a.scope)).revision,
            1
          );
        }
      );

      await t.test(
        'Existing customer ownership cannot be overwritten',
        async () => {
          await assert.rejects(
            a.repo.commit({
              ...a.scope,
              expectedRevision: 1,
              customerId: 'cus_different',
            }),
            {
              code: 'BILLING_CUSTOMER_CONFLICT',
            }
          );
        }
      );

      await t.test(
        'Subscription commit creates historical binding',
        async () => {
          const reservation = await a.repo.reserve({
            ...a.scope,
            kind: 'subscribe',
            fingerprint: 'c'.repeat(64),
            expectedRevision: 1,
            now: Date.now(),
          });

          const result = await a.repo.commit({
            ...a.scope,
            expectedRevision: 1,
            subscription: subscription(),
            operation: 'subscribe',
            reservationId: reservation.id,
          });

          assert.equal(result.applied, true);

          const current =
            await a.repo.account(a.scope);

          assert.equal(current.revision, 2);

          assert.deepEqual(
            current.subscription,
            subscription()
          );

          assert.equal(
            await a.models.Subscription.countDocuments(),
            1
          );

          assert.equal(
            await a.models.SubscriptionPeriod.countDocuments(),
            1
          );
        }
      );

      await t.test(
        'Historical period lookup returns the correct snapshot',
        async () => {
          const row =
            await a.models.SubscriptionPeriod.findOne({}).lean();

          const at =
            Math.ceil(row.effectiveFromAt / 1000);

          const result = await a.repo.periodAt({
            ...a.scope,
            at,
          });

          assert.equal(
            result.subscription.id,
            'sub_accounta'
          );

          assert.equal(
            result.subscription.meter.id,
            'mtr_accounta'
          );

          assert.equal(
            await a.repo.periodAt({
              ...a.scope,
              at: periodEnd,
            }),
            null
          );
        }
      );

      await t.test(
        'Historical lookup does not invent pre-observation coverage',
        async () => {
          const result = await a.repo.periodAt({
            ...a.scope,
            at: periodStart,
          });

          assert.equal(result, null);
        }
      );

      await t.test(
        'Tenant account cannot be accessed through another tenant repository',
        async () => {
          await assert.rejects(
            a.repo.account(b.scope),
            {
              code: 'TENANT_SCOPE_VIOLATION',
            }
          );

          const other =
            await b.repo.account(b.scope);

          assert.equal(other.revision, 0);
          assert.equal(other.subscription, null);
        }
      );

      await t.test(
        'Webhook commit requires trusted lease context',
        async () => {
          await assert.rejects(
            a.repo.commit({
              ...a.scope,
              expectedRevision: 2,
              eventId: 'evt_untrusted',
              subscription: subscription(),
            }),
            {
              code: 'INVALID_BILLING_INPUT',
            }
          );
        }
      );

      await t.test(
        'Interrupted journal blocks partial account visibility and recovers',
        async () => {
          const issued = await claimWebhook();

          const originalCreate =
            a.models.SubscriptionPeriod.create;

          a.models.SubscriptionPeriod.create =
            async function () {
              throw new Error(
                'SIMULATED_HISTORY_WRITE_FAILURE'
              );
            };

          try {
            await assert.rejects(
              a.repo.commit({
                ...a.scope,
                expectedRevision: 2,
                subscription: subscription({
                  cancelAtPeriodEnd: true,
                }),
                eventId: issued.event.eventId,
                webhookClaim: issued.webhookClaim,
              }),
              /SIMULATED_HISTORY_WRITE_FAILURE/u
            );

            const raw =
              await a.models.BillingAccountState
                .findOne({})
                .lean();

            assert.equal(raw.revision, 2);
            assert.ok(raw.pendingCommit);

            assert.equal(
              raw.pendingCommit.targetRevision,
              3
            );

            assert.equal(
              raw.subscription.cancelAtPeriodEnd,
              false
            );

            // The public repository must not expose
            // a partially published account.
            await assert.rejects(
              a.repo.account(a.scope),
              /SIMULATED_HISTORY_WRITE_FAILURE/u
            );

            assert.equal(
              await a.models.WebhookEvent.countDocuments({
                eventId: issued.event.eventId,
              }),
              0
            );
          } finally {
            a.models.SubscriptionPeriod.create =
              originalCreate;
          }

          const recovered =
            await a.repo.reconcilePending(a.scope);

          assert.equal(recovered.revision, 3);

          assert.equal(
            recovered.subscription.cancelAtPeriodEnd,
            true
          );

          assert.equal(
            await a.repo.received({
              ...a.scope,
              eventId: issued.event.eventId,
            }),
            true
          );

          assert.equal(
            await a.models.SubscriptionPeriod.countDocuments(),
            2
          );

          assert.equal(
            await a.models.WebhookEvent.countDocuments({
              eventId: issued.event.eventId,
            }),
            1
          );

          // Replaying the same committed event does not
          // increment the account revision.
          const duplicate = await a.repo.commit({
            ...a.scope,
            expectedRevision: 2,
            subscription: subscription({
              cancelAtPeriodEnd: true,
            }),
            eventId: issued.event.eventId,
            webhookClaim: issued.webhookClaim,
          });

          assert.equal(duplicate.duplicate, true);

          assert.equal(
            (await a.repo.account(a.scope)).revision,
            3
          );

          await webhooks.complete(issued.context);
        }
      );

      await t.test(
        'Historical versions remain ordered and nonoverlapping',
        async () => {
          const rows =
            await a.models.SubscriptionPeriod.find({})
              .sort({ sourceRevision: 1 })
              .lean();

          assert.equal(rows.length, 2);

          assert.equal(
            rows[0].effectiveToAt,
            rows[1].effectiveFromAt
          );

          assert.equal(
            rows[1].effectiveToAt,
            null
          );

          assert.equal(
            rows[0].snapshot.cancelAtPeriodEnd,
            false
          );

          assert.equal(
            rows[1].snapshot.cancelAtPeriodEnd,
            true
          );
        }
      );

      await t.test(
        'Concurrent account commits accept only one expected revision',
        async () => {
          const results = await Promise.all([
            a.repo.commit({
              ...a.scope,
              expectedRevision: 3,
              subscription: subscription({
                planName: 'Concurrent plan A',
              }),
            }),

            a.repo.commit({
              ...a.scope,
              expectedRevision: 3,
              subscription: subscription({
                planName: 'Concurrent plan B',
              }),
            }),
          ]);

          assert.equal(
            results.filter(
              result => result.applied === true
            ).length,
            1
          );

          const final =
            await a.repo.account(a.scope);

          assert.equal(final.revision, 4);
        }
      );

      await t.test(
        'Other tenant remains unaffected after all billing operations',
        async () => {
          const other =
            await b.repo.account(b.scope);

          assert.equal(other.revision, 0);
          assert.equal(other.customerId, null);
          assert.equal(other.subscription, null);

          assert.equal(
            await b.models.Subscription.countDocuments(),
            0
          );

          assert.equal(
            await b.models.WebhookEvent.countDocuments(),
            0
          );
        }
      );
    } finally {
      try {
        if (master.readyState === 1) {
          const client = master.getClient();

          for (const name of names) {
            assert.match(
              name,
              /^tenantos_it_account_(master|a|b)_[a-f0-9]{32}$/u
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
