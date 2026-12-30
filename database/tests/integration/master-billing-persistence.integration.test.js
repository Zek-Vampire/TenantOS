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

const uri =
  process.env.TENANTOS_TEST_MONGODB_BILLING_URI;

test(
  'Master billing persistence and webhook lease integrity',
  {
    skip: !uri,
    timeout: 120000,
  },
  async (t) => {
    // Never use an arbitrary or production MongoDB URI.
    assert.equal(
      uri,
      'mongodb://127.0.0.1:27018',
      'Expected the dedicated local billing test MongoDB'
    );

    const dbName =
      'tenantos_it_billing_' +
      randomUUID().replaceAll('-', '');

    const connection = mongoose.createConnection(
      uri,
      {
        dbName,
        autoIndex: false,
        autoCreate: false,
        serverSelectionTimeoutMS: 10000,
        maxPoolSize: 10,
      }
    );

    try {
      await connection.asPromise();

      assert.equal(connection.name, dbName);

      const policy = {
        leaseDurationMs: 60000,
        maxAttempts: 2,
        baseRetryDelayMs: 1000,
        maxRetryDelayMs: 10000,
      };

      const provider =
        createMasterBillingPersistenceProvider({
          masterConnection: connection,
          livemode: false,
          policy,
        });

      await provider.initializeIndexes();

      const {
        BillingCustomer,
        WebhookIdempotency,
      } = provider.models;

      const customers =
        provider.billingCustomerRepository;

      const webhooks =
        provider.webhookIdempotencyRepository;

      const tenantA =
        new mongoose.Types.ObjectId().toString();

      const tenantB =
        new mongoose.Types.ObjectId().toString();

      let eventSequence = 0;

      function event(overrides = {}) {
        return {
          eventId: 'evt_test' + (++eventSequence),
          type: 'customer.subscription.updated',
          customerId: 'cus_tenanta',
          subscriptionId: 'sub_tenanta',
          livemode: false,
          providerCreatedAt:
            Math.floor(Date.now() / 1000),
          ...overrides,
        };
      }

      function claimContext(sourceEvent, result) {
        return {
          eventId: sourceEvent.eventId,
          leaseOwner: result.lease.owner,
          leaseToken: result.lease.token,
          fence: result.lease.fence,
        };
      }

      async function expireLease(eventId) {
        // Test-only fault injection using authoritative DB time.
        const result =
          await WebhookIdempotency.collection.updateOne(
            {
              eventId,
              status: 'processing',
            },
            [
              {
                $set: {
                  leaseExpiresAt: {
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

      async function makeRetryDue(eventId) {
        const result =
          await WebhookIdempotency.collection.updateOne(
            {
              eventId,
              status: 'failed',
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

        assert.equal(result.matchedCount, 1);
      }

      await t.test(
        'MongoDB creates actual unique customer and event indexes',
        async () => {
          const customerIndexes =
            await BillingCustomer.collection
              .listIndexes()
              .toArray();

          const webhookIndexes =
            await WebhookIdempotency.collection
              .listIndexes()
              .toArray();

          assert.ok(customerIndexes.some(index =>
            index.name ===
              'billing_customer_tenant_unique' &&
            index.unique === true
          ));

          assert.ok(customerIndexes.some(index =>
            index.name ===
              'billing_customer_stripe_id_unique' &&
            index.unique === true
          ));

          assert.ok(webhookIndexes.some(index =>
            index.name === 'webhook_event_id_unique' &&
            index.unique === true
          ));
        }
      );

      await t.test(
        'Concurrent customer mapping creates exactly one record',
        async () => {
          const mapping = {
            tenantId: tenantA,
            customerId: 'cus_tenanta',
            livemode: false,
          };

          const results = await Promise.all(
            Array.from(
              { length: 10 },
              () => customers.createOrGet(mapping)
            )
          );

          assert.equal(
            results.filter(result => result.created).length,
            1
          );

          for (const result of results) {
            assert.equal(
              result.record.tenantId,
              tenantA
            );

            assert.equal(
              result.record.customerId,
              'cus_tenanta'
            );
          }

          assert.equal(
            await BillingCustomer.countDocuments(),
            1
          );
        }
      );

      await t.test(
        'Customer ownership cannot be reassigned to another tenant',
        async () => {
          await assert.rejects(
            customers.createOrGet({
              tenantId: tenantB,
              customerId: 'cus_tenanta',
              livemode: false,
            }),
            {
              code: 'BILLING_CUSTOMER_CONFLICT',
            }
          );
        }
      );

      await t.test(
        'Tenant cannot replace its existing customer mapping',
        async () => {
          await assert.rejects(
            customers.createOrGet({
              tenantId: tenantA,
              customerId: 'cus_different',
              livemode: false,
            }),
            {
              code: 'BILLING_CUSTOMER_CONFLICT',
            }
          );

          const saved =
            await customers.findByTenantId({
              tenantId: tenantA,
            });

          assert.equal(
            saved.customerId,
            'cus_tenanta'
          );
        }
      );

      await t.test(
        'Master lookup returns independent tenant ownership',
        async () => {
          await customers.createOrGet({
            tenantId: tenantB,
            customerId: 'cus_tenantb',
            livemode: false,
          });

          const a =
            await customers.findByStripeCustomerId({
              customerId: 'cus_tenanta',
            });

          const b =
            await customers.findByStripeCustomerId({
              customerId: 'cus_tenantb',
            });

          assert.equal(a.tenantId, tenantA);
          assert.equal(b.tenantId, tenantB);
        }
      );

      await t.test(
        'Customer repository rejects mismatched Stripe mode',
        async () => {
          await assert.rejects(
            customers.createOrGet({
              tenantId: tenantA,
              customerId: 'cus_tenanta',
              livemode: true,
            }),
            {
              code: 'BILLING_CUSTOMER_CONFLICT',
            }
          );
        }
      );

      await t.test(
        'Concurrent webhook deliveries produce exactly one lease owner',
        async () => {
          const sourceEvent = event();

          const results = await Promise.all(
            Array.from(
              { length: 12 },
              (_, index) => webhooks.claim({
                event: sourceEvent,
                leaseOwner: 'worker-' + index,
              })
            )
          );

          const claims = results.filter(
            result => result.outcome === 'claimed'
          );

          assert.equal(claims.length, 1);

          assert.equal(
            results.filter(
              result => result.outcome === 'busy'
            ).length,
            11
          );

          assert.equal(claims[0].lease.fence, 1);

          assert.equal(
            await WebhookIdempotency.countDocuments({
              eventId: sourceEvent.eventId,
            }),
            1
          );
        }
      );

      await t.test(
        'Conflicting webhook event identity is rejected',
        async () => {
          const sourceEvent = event();

          await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          await assert.rejects(
            webhooks.claim({
              event: {
                ...sourceEvent,
                subscriptionId: 'sub_different',
              },
              leaseOwner: 'worker-two',
            }),
            {
              code: 'WEBHOOK_EVENT_CONFLICT',
            }
          );
        }
      );

      await t.test(
        'Webhook tenant binding depends on trusted customer ownership',
        async () => {
          const sourceEvent = event();

          const claim = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          const context =
            claimContext(sourceEvent, claim);

          await assert.rejects(
            webhooks.bindTenant({
              ...context,
              tenantId: tenantB,
              customerId: 'cus_tenanta',
            }),
            {
              code: 'BILLING_CUSTOMER_CONFLICT',
            }
          );

          const bound = await webhooks.bindTenant({
            ...context,
            tenantId: tenantA,
            customerId: 'cus_tenanta',
          });

          assert.equal(bound.tenantId, tenantA);

          await assert.rejects(
            webhooks.bindTenant({
              ...context,
              tenantId: tenantB,
              customerId: 'cus_tenantb',
            }),
            {
              code: 'LEASE_LOST',
            }
          );

          const current =
            await webhooks.findByEventId({
              eventId: sourceEvent.eventId,
            });

          assert.equal(current.tenantId, tenantA);
        }
      );

      await t.test(
        'An expired lease is reclaimed with a new token and higher fence',
        async () => {
          const sourceEvent = event();

          const first = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          const stale =
            claimContext(sourceEvent, first);

          await expireLease(sourceEvent.eventId);

          await assert.rejects(
            webhooks.renewLease(stale),
            { code: 'LEASE_LOST' }
          );

          const second = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-two',
          });

          assert.equal(second.outcome, 'claimed');
          assert.equal(
            second.lease.fence,
            first.lease.fence + 1
          );

          assert.notEqual(
            second.lease.token,
            first.lease.token
          );

          assert.equal(second.record.attempts, 2);

          await assert.rejects(
            webhooks.assertLease(stale),
            { code: 'LEASE_LOST' }
          );

          await assert.rejects(
            webhooks.complete(stale),
            { code: 'LEASE_LOST' }
          );

          await assert.rejects(
            webhooks.markFailed({
              ...stale,
              retryable: true,
              errorCode: 'TEMPORARY_FAILURE',
            }),
            { code: 'LEASE_LOST' }
          );

          await webhooks.assertLease(
            claimContext(sourceEvent, second)
          );
        }
      );

      await t.test(
        'Renewal retains the same lease token and fence',
        async () => {
          const sourceEvent = event();

          const claim = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          const context =
            claimContext(sourceEvent, claim);

          const renewed =
            await webhooks.renewLease(context);

          assert.ok(
            renewed.expiresAt >= claim.lease.expiresAt
          );

          const current =
            await webhooks.assertLease(context);

          assert.equal(current.fence, 1);
          assert.equal(current.attempts, 1);
        }
      );

      await t.test(
        'Temporary failure is recoverable only after its retry deadline',
        async () => {
          const sourceEvent = event();

          const claim = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          const failed = await webhooks.markFailed({
            ...claimContext(sourceEvent, claim),
            retryable: true,
            errorCode: 'TEMPORARY_FAILURE',
          });

          assert.equal(failed.status, 'failed');

          const pending = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-two',
          });

          assert.equal(
            pending.outcome,
            'retry_not_due'
          );

          await makeRetryDue(sourceEvent.eventId);

          const recoverable =
            await webhooks.findRecoverable({
              limit: 100,
            });

          assert.ok(recoverable.some(row =>
            row.eventId === sourceEvent.eventId
          ));

          const retry = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-two',
          });

          assert.equal(retry.outcome, 'claimed');
          assert.equal(retry.record.attempts, 2);
        }
      );

      await t.test(
        'Final-attempt expiration transitions to terminal failure',
        async () => {
          const sourceEvent = event();

          await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          await expireLease(sourceEvent.eventId);

          await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-two',
          });

          await expireLease(sourceEvent.eventId);

          const terminal = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-three',
          });

          assert.equal(
            terminal.outcome,
            'terminal_failure'
          );

          assert.equal(terminal.record.status, 'dead');
          assert.equal(terminal.record.attempts, 2);
          assert.ok(terminal.record.terminalAt);
        }
      );

      await t.test(
        'Non-retryable webhook failures remain terminal',
        async () => {
          const sourceEvent = event();

          const claim = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          const terminal =
            await webhooks.markFailed({
              ...claimContext(sourceEvent, claim),
              retryable: false,
              errorCode: 'PERMANENT_FAILURE',
            });

          assert.equal(terminal.status, 'dead');

          const replay = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-two',
          });

          assert.equal(
            replay.outcome,
            'terminal_failure'
          );
        }
      );

      await t.test(
        'Unbound webhook cannot be marked completed',
        async () => {
          const sourceEvent = event();

          const claim = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          await assert.rejects(
            webhooks.complete(
              claimContext(sourceEvent, claim)
            ),
            { code: 'LEASE_LOST' }
          );
        }
      );

      await t.test(
        'Completed master webhook remains idempotent on replay',
        async () => {
          const sourceEvent = event();

          const claim = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          const context =
            claimContext(sourceEvent, claim);

          await webhooks.bindTenant({
            ...context,
            tenantId: tenantA,
            customerId: 'cus_tenanta',
          });

          // Master transition tested here in isolation.
          // Production M2 must verify the tenant receipt first.
          const completed =
            await webhooks.complete(context);

          assert.equal(completed.status, 'completed');
          assert.ok(completed.completedAt);

          const replay = await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-two',
          });

          assert.equal(replay.outcome, 'completed');
          assert.equal(replay.record.attempts, 1);

          await assert.rejects(
            webhooks.renewLease(context),
            { code: 'LEASE_LOST' }
          );
        }
      );

      await t.test(
        'Ordinary webhook reads do not expose lease credentials',
        async () => {
          const sourceEvent = event();

          await webhooks.claim({
            event: sourceEvent,
            leaseOwner: 'worker-one',
          });

          const row = await webhooks.findByEventId({
            eventId: sourceEvent.eventId,
          });

          assert.equal(
            Object.hasOwn(row, 'leaseToken'),
            false
          );

          assert.equal(
            Object.hasOwn(row, 'leaseOwner'),
            false
          );
        }
      );

      await t.test(
        'Wrong mode and unsupported webhook events fail closed',
        async () => {
          await assert.rejects(
            webhooks.claim({
              event: event({ livemode: true }),
              leaseOwner: 'worker-one',
            }),
            { code: 'INVALID_BILLING_INPUT' }
          );

          await assert.rejects(
            webhooks.claim({
              event: event({ type: 'invoice.paid' }),
              leaseOwner: 'worker-one',
            }),
            { code: 'INVALID_BILLING_INPUT' }
          );
        }
      );
    } finally {
      try {
        if (connection.readyState === 1) {
          assert.equal(connection.name, dbName);

          assert.match(
            dbName,
            /^tenantos_it_billing_[a-f0-9]{32}$/u
          );

          await connection.dropDatabase();
        }
      } finally {
        await connection.destroy();
      }
    }
  }
);
