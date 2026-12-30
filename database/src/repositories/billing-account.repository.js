'use strict';

const mongoose = require('mongoose');

const {
  randomUUID,
} = require('node:crypto');

const {
  isDeepStrictEqual,
} = require('node:util');

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function validInteger(value, min = 0) {
  return Number.isSafeInteger(value) &&
    value >= min;
}

function validId(value, prefix) {
  return typeof value === 'string' &&
    value.length <= 255 &&
    new RegExp(
      '^' + prefix + '[A-Za-z0-9]+$',
      'u'
    ).test(value);
}

function revision(value) {
  if (
    !validInteger(value) ||
    value >= Number.MAX_SAFE_INTEGER
  ) {
    fail('INVALID_BILLING_INPUT');
  }
}

function validateSubscription(input) {
  const fields = [
    'id',
    'itemId',
    'priceId',
    'planName',
    'interval',
    'intervalCount',
    'currency',
    'priceCents',
    'status',
    'cancelAtPeriodEnd',
    'start',
    'end',
    'meter',
  ];

  if (
    !input ||
    typeof input !== 'object' ||
    Object.keys(input).length !== fields.length ||
    fields.some(field => !Object.hasOwn(input, field))
  ) {
    fail('INVALID_BILLING_INPUT');
  }

  if (
    !validId(input.id, 'sub_') ||
    !validId(input.itemId, 'si_') ||
    !validId(input.priceId, 'price_') ||
    typeof input.planName !== 'string' ||
    !input.planName.trim() ||
    input.planName.length > 255 ||
    !['day', 'week', 'month', 'year'].includes(input.interval) ||
    !validInteger(input.intervalCount, 1) ||
    typeof input.currency !== 'string' ||
    !/^[A-Z]{3}$/u.test(input.currency) ||
    (
      input.priceCents !== null &&
      !validInteger(input.priceCents)
    ) ||
    ![
      'incomplete',
      'incomplete_expired',
      'trialing',
      'active',
      'past_due',
      'canceled',
      'unpaid',
      'paused',
    ].includes(input.status) ||
    typeof input.cancelAtPeriodEnd !== 'boolean' ||
    !validInteger(input.start, 1) ||
    !validInteger(input.end, 1) ||
    input.start >= input.end ||
    input.end >= 8640000000000
  ) {
    fail('INVALID_BILLING_INPUT');
  }

  if (input.meter !== null) {
    const meter = input.meter;

    const meterFields = [
      'id',
      'eventName',
      'customerKey',
      'valueKey',
    ];

    if (
      !meter ||
      typeof meter !== 'object' ||
      Object.keys(meter).length !== meterFields.length ||
      meterFields.some(key => !Object.hasOwn(meter, key)) ||
      !validId(meter.id, 'mtr_')
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    for (const key of meterFields.slice(1)) {
      if (
        typeof meter[key] !== 'string' ||
        !meter[key].trim() ||
        meter[key].length > 255
      ) {
        fail('INVALID_BILLING_INPUT');
      }
    }

    for (const key of ['customerKey', 'valueKey']) {
      if (
        meter[key].includes('.') ||
        meter[key].startsWith('$') ||
        ['__proto__', 'constructor', 'prototype']
          .includes(meter[key])
      ) {
        fail('INVALID_BILLING_INPUT');
      }
    }

    if (meter.customerKey === meter.valueKey) {
      fail('INVALID_BILLING_INPUT');
    }
  }

  // Fixed allowlist and stable field ordering.
  const normalized = {};

  for (const field of fields) {
    normalized[field] = input[field];
  }

  if (normalized.meter) {
    normalized.meter = {
      id: input.meter.id,
      eventName: input.meter.eventName,
      customerKey: input.meter.customerKey,
      valueKey: input.meter.valueKey,
    };
  }

  return normalized;
}

function createBillingAccountRepository({
  BillingAccountState,
  Subscription,
  SubscriptionPeriod,
  WebhookEvent,
  billingCustomerRepository,
  webhookIdempotencyRepository,
  tenantId,
  livemode,
} = {}) {
  if (
    typeof tenantId !== 'string' ||
    !/^[a-f0-9]{24}$/u.test(tenantId) ||
    typeof livemode !== 'boolean'
  ) {
    fail('INVALID_BILLING_INPUT');
  }

  const models = [
    BillingAccountState,
    Subscription,
    SubscriptionPeriod,
    WebhookEvent,
  ];

  if (
    models.some(model => !model?.collection) ||
    models.some(
      model => model.db !== BillingAccountState.db
    ) ||
    typeof billingCustomerRepository
      ?.createOrGet !== 'function' ||
    typeof webhookIdempotencyRepository
      ?.assertLease !== 'function'
  ) {
    throw new TypeError(
      'Valid tenant billing models and master repositories required'
    );
  }

  const scope = new mongoose.Types.ObjectId(tenantId);

  const accounts = BillingAccountState.collection;
  const subscriptions = Subscription.collection;
  const periods = SubscriptionPeriod.collection;
  const receipts = WebhookEvent.collection;

  function checkScope(input) {
    if (!input || input.tenantId !== tenantId) {
      fail('TENANT_SCOPE_VIOLATION');
    }
  }

  function project(row) {
    if (
      !row ||
      String(row.tenantId) !== tenantId ||
      !validInteger(row.revision) ||
      row.pendingCommit
    ) {
      fail('INVALID_BILLING_RECORD');
    }

    return {
      tenantId,
      revision: row.revision,
      customerId: row.customerId ?? null,
      subscription: row.subscription
        ? validateSubscription(row.subscription)
        : null,
    };
  }

  async function getState() {
    let row = await accounts.findOne({
      tenantId: scope,
    });

    if (row) {
      return row;
    }

    try {
      await BillingAccountState.create({
        tenantId: scope,
      });
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }
    }

    row = await accounts.findOne({
      tenantId: scope,
    });

    if (!row) {
      fail('DATABASE_OPERATION_FAILED');
    }

    return row;
  }

  async function persistSubscription({
    subscription,
    customerId,
    targetRevision,
    eventId,
  }) {
    const key = {
      tenantId: scope,
      id: subscription.id,
    };

    const existing =
      await subscriptions.findOne(key);

    if (
      existing &&
      existing.customerId !== customerId
    ) {
      fail('BILLING_CUSTOMER_CONFLICT');
    }

    if (
      existing &&
      existing.sourceRevision >= targetRevision
    ) {
      if (
        existing.sourceRevision === targetRevision &&
        !isDeepStrictEqual(
          validateSubscription(
            Object.fromEntries(
              Object.keys(subscription).map(
                field => [field, existing[field]]
              )
            )
          ),
          subscription
        )
      ) {
        fail('INVALID_BILLING_RECORD');
      }

      return;
    }

    try {
      await subscriptions.updateOne(
        {
          ...key,
          $or: [
            {
              sourceRevision: {
                $lt: targetRevision,
              },
            },
            {
              sourceRevision: {
                $exists: false,
              },
            },
          ],
        },
        {
          $set: {
            ...subscription,
            customerId,
            sourceRevision: targetRevision,
            lastEventId: eventId ?? null,
            updatedAt: new Date(),
          },

          $setOnInsert: {
            tenantId: scope,
            createdAt: new Date(),
          },
        },
        { upsert: true }
      );
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }

      const current =
        await subscriptions.findOne(key);

      if (
        !current ||
        current.customerId !== customerId ||
        current.sourceRevision < targetRevision
      ) {
        throw error;
      }

      if (current.sourceRevision === targetRevision) {
        const currentSnapshot = Object.fromEntries(
          Object.keys(subscription).map(
            field => [field, current[field]]
          )
        );

        if (
          !isDeepStrictEqual(
            validateSubscription(currentSnapshot),
            subscription
          )
        ) {
          fail('INVALID_BILLING_RECORD');
        }
      }
    }
  }

  async function persistHistoricalPeriod({
    subscription,
    targetRevision,
    observedAt,
  }) {
    const key = {
      tenantId: scope,
      sourceRevision: targetRevision,
    };

    const previous = await periods.find({
      tenantId: scope,
      sourceRevision: {
        $lt: targetRevision,
      },
    })
      .sort({ sourceRevision: -1 })
      .limit(1)
      .next();

    if (
      previous &&
      previous.effectiveFromAt >= observedAt
    ) {
      fail('BILLING_RECONCILE');
    }

    if (previous) {
      const closed = await periods.updateOne(
        {
          _id: previous._id,
          tenantId: scope,
          $or: [
            { effectiveToAt: null },
            { effectiveToAt: observedAt },
          ],
        },
        {
          $set: {
            effectiveToAt: observedAt,
          },
        }
      );

      if (closed.matchedCount !== 1) {
        fail('BILLING_RECONCILE');
      }
    }

    try {
      await SubscriptionPeriod.create({
        ...key,
        subscriptionId: subscription.id,
        itemId: subscription.itemId,
        meterId: subscription.meter?.id ?? null,
        start: subscription.start,
        end: subscription.end,
        effectiveFromAt: observedAt,
        effectiveToAt: null,
        snapshot: subscription,
      });
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }

      const current = await periods.findOne(key);

      if (
        !current ||
        current.effectiveFromAt !== observedAt ||
        !isDeepStrictEqual(
          validateSubscription(current.snapshot),
          subscription
        )
      ) {
        fail('INVALID_BILLING_RECORD');
      }
    }
  }

  async function persistReceipt({
    eventId,
    eventType,
    webhookFence,
    customerId,
    subscription,
    targetRevision,
  }) {
    if (!eventId) {
      return;
    }

    const key = {
      tenantId: scope,
      eventId,
    };

    try {
      await WebhookEvent.create({
        ...key,
        type: eventType,
        customerId,
        subscriptionId: subscription.id,
        fence: webhookFence,
        committedRevision: targetRevision,
        status: 'completed',
        completedAt: Date.now(),
      });
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }

      const current = await receipts.findOne(key);

      if (
        !current ||
        current.committedRevision !== targetRevision ||
        current.customerId !== customerId ||
        current.subscriptionId !== subscription.id ||
        current.status !== 'completed' ||
        current.fence !== webhookFence
      ) {
        fail('BILLING_RECONCILE');
      }
    }
  }

  async function reconcilePending(input = {}) {
    checkScope(input);

    for (let count = 0; count < 12; count++) {
      const state = await getState();

      const journal = state.pendingCommit;

      if (!journal) {
        return project(state);
      }

      if (
        journal.baseRevision !== state.revision ||
        journal.targetRevision !== state.revision + 1
      ) {
        fail('INVALID_BILLING_RECORD');
      }

      const patch = journal.patch;

      const customerId =
        patch.customerId ?? state.customerId;

      const subscription = patch.subscription
        ? validateSubscription(patch.subscription)
        : state.subscription;

      if (customerId) {
        await billingCustomerRepository.createOrGet({
          tenantId,
          customerId,
          livemode,
        });
      }

      if (patch.subscription) {
        if (!customerId) {
          fail('BILLING_CUSTOMER_CONFLICT');
        }

        await persistSubscription({
          subscription,
          customerId,
          targetRevision: journal.targetRevision,
          eventId: patch.eventId,
        });

        await persistHistoricalPeriod({
          subscription,
          targetRevision: journal.targetRevision,
          observedAt: journal.observedAt,
        });
      }

      if (patch.eventId) {
        await persistReceipt({
          eventId: patch.eventId,
          eventType: journal.eventType,
          webhookFence: journal.webhookFence,
          customerId,
          subscription,
          targetRevision: journal.targetRevision,
        });
      }

      const filter = {
        tenantId: scope,
        revision: journal.baseRevision,
        'pendingCommit.commitId': journal.commitId,
      };

      const changes = {
        revision: journal.targetRevision,
        pendingCommit: null,
        customerId: customerId ?? null,
        subscription: subscription ?? null,
        updatedAt: new Date(),
      };

      if (patch.operation) {
        filter[
          'openReservations.' + patch.operation + '.id'
        ] = patch.reservationId;

        changes[
          'openReservations.' + patch.operation
        ] = null;
      }

      const published = await accounts.findOneAndUpdate(
        filter,
        { $set: changes },
        {
          returnDocument: 'after',
          includeResultMetadata: false,
        }
      );

      if (published) {
        return project(published);
      }

      // A concurrent recovery worker may have published
      // the same journal first. Re-read before proceeding.
    }

    fail('BILLING_RECONCILE');
  }

  async function account(input = {}) {
    checkScope(input);
    return reconcilePending(input);
  }

  async function reserve(input = {}) {
    checkScope(input);

    const {
      kind,
      fingerprint,
      expectedRevision,
      now,
    } = input;

    revision(expectedRevision);

    if (
      !['customer', 'subscribe'].includes(kind) ||
      typeof fingerprint !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(fingerprint) ||
      !validInteger(now, 1)
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    await reconcilePending(input);

    const slot = 'openReservations.' + kind;

    for (let count = 0; count < 12; count++) {
      const state = await getState();

      if (state.pendingCommit) {
        await reconcilePending(input);
        continue;
      }

      const current =
        state.openReservations?.[kind];

      if (current) {
        if (current.fingerprint !== fingerprint) {
          fail('BILLING_REVISION_CONFLICT');
        }

        return {
          tenantId,
          id: current.id,
          startedAt: current.startedAt,
          fingerprint: current.fingerprint,
        };
      }

      if (state.revision !== expectedRevision) {
        fail('BILLING_REVISION_CONFLICT');
      }

      const reservation = {
        id: randomUUID(),
        fingerprint,
        startedAt: now,
      };

      const result = await accounts.updateOne(
        {
          tenantId: scope,
          revision: expectedRevision,
          pendingCommit: null,
          [slot]: null,
        },
        {
          $set: {
            [slot]: reservation,
            updatedAt: new Date(),
          },
        }
      );

      if (result.modifiedCount === 1) {
        return {
          tenantId,
          ...reservation,
        };
      }
    }

    fail('BILLING_REVISION_CONFLICT');
  }

  async function received(input = {}) {
    checkScope(input);

    if (!validId(input.eventId, 'evt_')) {
      fail('INVALID_BILLING_INPUT');
    }

    for (let count = 0; count < 12; count++) {
      const before = await reconcilePending(input);

      const receipt = await receipts.findOne({
        tenantId: scope,
        eventId: input.eventId,
        status: 'completed',
        committedRevision: {
          $lte: before.revision,
        },
      });

      const after = await getState();

      if (
        !after.pendingCommit &&
        after.revision === before.revision
      ) {
        return Boolean(receipt);
      }
    }

    fail('BILLING_RECONCILE');
  }

  async function commit(input = {}) {
    checkScope(input);

    revision(input.expectedRevision);

    const allowed = new Set([
      'tenantId',
      'expectedRevision',
      'customerId',
      'subscription',
      'operation',
      'reservationId',
      'eventId',
      'webhookClaim',
    ]);

    if (
      Object.keys(input).some(
        key => !allowed.has(key)
      )
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    const patch = {};

    if (input.customerId !== undefined) {
      if (!validId(input.customerId, 'cus_')) {
        fail('INVALID_BILLING_INPUT');
      }

      patch.customerId = input.customerId;
    }

    if (input.subscription !== undefined) {
      patch.subscription =
        validateSubscription(input.subscription);
    }

    if (
      !patch.customerId &&
      !patch.subscription
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    await reconcilePending(input);

    let lease = null;

    if (input.eventId !== undefined) {
      if (
        !validId(input.eventId, 'evt_') ||
        !patch.subscription ||
        input.operation !== undefined ||
        !input.webhookClaim
      ) {
        fail('INVALID_BILLING_INPUT');
      }

      // Master claim context must be supplied by the
      // trusted M2 webhook processing path.
      lease = await webhookIdempotencyRepository.assertLease({
        eventId: input.eventId,
        leaseOwner: input.webhookClaim.owner,
        leaseToken: input.webhookClaim.token,
        fence: input.webhookClaim.fence,
      });

      if (
        lease.tenantId !== tenantId ||
        lease.subscriptionId !== patch.subscription.id ||
        lease.livemode !== livemode
      ) {
        fail('TENANT_SCOPE_VIOLATION');
      }

      patch.eventId = input.eventId;

      if (await received(input)) {
        return {
          tenantId,
          duplicate: true,
        };
      }
    }

    const state = await getState();

    if (
      state.pendingCommit ||
      state.revision !== input.expectedRevision
    ) {
      return {
        tenantId,
        applied: false,
      };
    }

    if (
      patch.customerId &&
      state.customerId &&
      state.customerId !== patch.customerId
    ) {
      fail('BILLING_CUSTOMER_CONFLICT');
    }

    const customerId =
      patch.customerId ?? state.customerId;

    if (patch.subscription && !customerId) {
      fail('BILLING_CUSTOMER_CONFLICT');
    }

    if (lease && lease.customerId !== customerId) {
      fail('BILLING_CUSTOMER_CONFLICT');
    }

    const filter = {
      tenantId: scope,
      revision: input.expectedRevision,
      pendingCommit: null,
    };

    if (input.operation !== undefined) {
      if (
        !['customer', 'subscribe'].includes(
          input.operation
        )
      ) {
        fail('INVALID_BILLING_INPUT');
      }

      const slot =
        state.openReservations?.[input.operation];

      if (
        !slot ||
        (
          input.reservationId !== undefined &&
          slot.id !== input.reservationId
        ) ||
        (
          input.operation === 'customer' &&
          !patch.customerId
        ) ||
        (
          input.operation === 'subscribe' &&
          !patch.subscription
        )
      ) {
        fail('BILLING_REVISION_CONFLICT');
      }

      patch.operation = input.operation;
      patch.reservationId = slot.id;

      filter[
        'openReservations.' + input.operation + '.id'
      ] = slot.id;
    }

    const previous = await periods.find({
      tenantId: scope,
      sourceRevision: {
        $lte: state.revision,
      },
    })
      .sort({ sourceRevision: -1 })
      .limit(1)
      .next();

    const journal = {
      commitId: randomUUID(),
      baseRevision: state.revision,
      targetRevision: state.revision + 1,
      patch,
      eventType: lease?.type ?? null,
      webhookFence: lease?.fence ?? null,
    };

    // A fresh lease check narrows, but cannot eliminate,
    // the cross-database stale-worker interval.
    if (lease) {
      await webhookIdempotencyRepository.assertLease({
        eventId: input.eventId,
        leaseOwner: input.webhookClaim.owner,
        leaseToken: input.webhookClaim.token,
        fence: input.webhookClaim.fence,
      });
    }

    const accepted = await accounts.findOneAndUpdate(
      filter,
      [
        {
          $set: {
            pendingCommit: {
              $mergeObjects: [
                { $literal: journal },
                {
                  observedAt: {
                    $max: [
                      { $toLong: '$$NOW' },
                      previous
                        ? previous.effectiveFromAt + 1
                        : 0,
                    ],
                  },
                },
              ],
            },
            updatedAt: '$$NOW',
          },
        },
      ],
      {
        returnDocument: 'after',
        includeResultMetadata: false,
      }
    );

    if (!accepted) {
      if (
        input.eventId &&
        await received(input)
      ) {
        return {
          tenantId,
          duplicate: true,
        };
      }

      return {
        tenantId,
        applied: false,
      };
    }

    await reconcilePending(input);

    return {
      tenantId,
      applied: true,
    };
  }

  async function periodAt(input = {}) {
    checkScope(input);

    if (
      !validInteger(input.at, 1) ||
      input.at >= 8640000000000
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    const timestamp = input.at * 1000;

    for (let count = 0; count < 12; count++) {
      const before = await reconcilePending(input);

      const found = await periods.find({
        tenantId: scope,

        sourceRevision: {
          $lte: before.revision,
        },

        start: {
          $lte: input.at,
        },

        end: {
          $gt: input.at,
        },

        effectiveFromAt: {
          $lte: timestamp,
        },

        $or: [
          { effectiveToAt: null },
          {
            effectiveToAt: {
              $gt: timestamp,
            },
          },
        ],
      })
        .limit(2)
        .toArray();

      const after = await getState();

      if (
        after.pendingCommit ||
        after.revision !== before.revision
      ) {
        continue;
      }

      if (found.length > 1) {
        fail('BILLING_RECONCILE');
      }

      if (found.length === 0) {
        return null;
      }

      return {
        tenantId,
        subscription:
          validateSubscription(found[0].snapshot),
      };
    }

    fail('BILLING_RECONCILE');
  }

  return {
    account,
    reserve,
    commit,
    received,
    periodAt,
    reconcilePending,
  };
}

module.exports = {
  createBillingAccountRepository,
};
