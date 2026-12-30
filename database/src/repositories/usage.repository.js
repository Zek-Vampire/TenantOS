'use strict';

const mongoose = require('mongoose');

const {
  randomUUID,
  createHash,
} = require('node:crypto');

const {
  isDeepStrictEqual,
} = require('node:util');

const METRIC = 'api_requests';
const LEASE_MS = 120000;
const MAX_ATTEMPTS = 8;
const MAX_BATCH_SIZE = 500;
const HORIZON_MS = 23 * 60 * 60 * 1000;

const ID_PATTERN = /^[A-Za-z0-9_-]{1,160}$/u;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

const NOW_MS = { $toLong: '$$NOW' };

const SPAN_FIELDS = [
  'subscriptionId',
  'itemId',
  'meterId',
  'start',
  'end',
];

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function integer(value, min = 0) {
  return Number.isSafeInteger(value) &&
    value >= min;
}

function validId(value) {
  return typeof value === 'string' &&
    ID_PATTERN.test(value);
}

function validStripeId(value, prefix) {
  return typeof value === 'string' &&
    value.length <= 255 &&
    new RegExp(
      '^' + prefix + '[A-Za-z0-9]+$',
      'u'
    ).test(value);
}

function validateSpan(input) {
  if (
    !validStripeId(input.subscriptionId, 'sub_') ||
    !validStripeId(input.itemId, 'si_') ||
    !validStripeId(input.meterId, 'mtr_') ||
    !integer(input.start, 1) ||
    !integer(input.end, 1) ||
    input.start >= input.end ||
    input.end >= 8640000000000
  ) {
    fail('INVALID_BILLING_INPUT');
  }

  return Object.fromEntries(
    SPAN_FIELDS.map(
      field => [field, input[field]]
    )
  );
}

function equalSpan(a, b) {
  return SPAN_FIELDS.every(
    field => a[field] === b[field]
  );
}

function snapshotSpan(subscription) {
  if (!subscription?.meter?.id) {
    fail('BILLING_RECONCILE');
  }

  return {
    subscriptionId: subscription.id,
    itemId: subscription.itemId,
    meterId: subscription.meter.id,
    start: subscription.start,
    end: subscription.end,
  };
}

function reportingIdentifier(tenantId, batchId) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        'usage',
        tenantId,
        batchId,
      ])
    )
    .digest('hex');
}

function createUsageRepository({
  UsageRecord,
  UsageBatch,
  accountRepository,
  tenantId,
  maxClockSkewMs,
} = {}) {
  if (
    typeof tenantId !== 'string' ||
    !/^[a-f0-9]{24}$/u.test(tenantId) ||
    !UsageRecord?.collection ||
    !UsageBatch?.collection ||
    UsageRecord.db !== UsageBatch.db ||
    typeof accountRepository?.account !== 'function' ||
    typeof accountRepository?.periodAt !== 'function' ||
    !integer(maxClockSkewMs, 1) ||
    maxClockSkewMs > 30000
  ) {
    throw new TypeError(
      'Tenant usage models, account repository and clock policy are required'
    );
  }

  const scope =
    new mongoose.Types.ObjectId(tenantId);

  const records = UsageRecord.collection;
  const batches = UsageBatch.collection;

  function checkScope(input) {
    if (!input || input.tenantId !== tenantId) {
      fail('TENANT_SCOPE_VIOLATION');
    }
  }

  function checkMetric(metric) {
    if (metric !== METRIC) {
      fail('INVALID_BILLING_INPUT');
    }
  }

  async function checkClock(now) {
    if (!integer(now, 1)) {
      fail('INVALID_BILLING_INPUT');
    }

    const hello = await UsageBatch.db.db.command({
      hello: 1,
    });

    const serverTime =
      hello.localTime?.getTime();

    if (
      !integer(serverTime, 1) ||
      Math.abs(now - serverTime) > maxClockSkewMs
    ) {
      fail('BILLING_CLOCK_SKEW');
    }
  }

  function validateEvent(input) {
    checkScope(input);
    checkMetric(input.metric);

    const span = validateSpan(input);

    if (
      !validId(input.id) ||
      input.quantity !== 1 ||
      !integer(input.at, 1) ||
      input.at < span.start ||
      input.at >= span.end ||
      ![
        'GET',
        'POST',
        'PUT',
        'PATCH',
        'DELETE',
      ].includes(input.method) ||
      typeof input.path !== 'string' ||
      !/^\/api\/v1\/[A-Za-z0-9_:/-]{1,200}$/u.test(input.path) ||
      /\/(health|ready|webhooks?|static|assets|internal|jobs|billing|auth)(\/|$)/iu.test(input.path)
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    return {
      tenantId,
      ...span,
      id: input.id,
      metric: input.metric,
      quantity: input.quantity,
      at: input.at,
      method: input.method,
      path: input.path,
    };
  }

  function projectEvent(row) {
    return validateEvent({
      tenantId: String(row.tenantId),
      ...Object.fromEntries(
        SPAN_FIELDS.map(
          field => [field, row[field]]
        )
      ),
      id: row.id,
      metric: row.metric,
      quantity: row.quantity,
      at: row.at,
      method: row.method,
      path: row.path,
    });
  }

  async function record(input = {}) {
    const event = validateEvent(input);

    const key = {
      tenantId: scope,
      id: event.id,
    };

    const existing =
      await records.findOne(key);

    if (existing) {
      if (
        !isDeepStrictEqual(
          projectEvent(existing),
          event
        )
      ) {
        fail('IDEMPOTENCY_CONFLICT');
      }

      return {
        tenantId,
        id: event.id,
        duplicate: true,
      };
    }

    const binding =
      await accountRepository.periodAt({
        tenantId,
        at: event.at,
      });

    if (
      !binding ||
      binding.tenantId !== tenantId ||
      !['active', 'trialing'].includes(
        binding.subscription?.status
      ) ||
      !equalSpan(
        snapshotSpan(binding.subscription),
        event
      )
    ) {
      fail('BILLING_RECONCILE');
    }

    try {
      await UsageRecord.create({
        ...event,
        tenantId: scope,
      });

      return {
        tenantId,
        id: event.id,
        duplicate: false,
      };
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }
    }

    const duplicate =
      await records.findOne(key);

    if (
      !duplicate ||
      !isDeepStrictEqual(
        projectEvent(duplicate),
        event
      )
    ) {
      fail('IDEMPOTENCY_CONFLICT');
    }

    return {
      tenantId,
      id: event.id,
      duplicate: true,
    };
  }

  async function usage(input = {}) {
    checkScope(input);
    checkMetric(input.metric);

    const span = validateSpan(input);

    const rows = await records.find({
      tenantId: scope,
      metric: METRIC,
      ...span,
    })
      .sort({ at: 1, id: 1 })
      .toArray();

    const ids = [
      ...new Set(
        rows
          .map(row => row.batchId)
          .filter(Boolean)
      ),
    ];

    const linked = ids.length
      ? await batches.find({
          tenantId: scope,
          id: { $in: ids },
        }).toArray()
      : [];

    const byId = new Map(
      linked.map(row => [row.id, row])
    );

    const states = new Set();
    let lastSyncedAt = null;
    let total = 0;

    const events = rows.map(row => {
      const event = projectEvent(row);

      total += event.quantity;

      if (!Number.isSafeInteger(total)) {
        fail('BILLING_RECONCILE');
      }

      if (!row.batchId) {
        states.add('pending');
        return event;
      }

      const batch = byId.get(row.batchId);

      if (
        !batch ||
        !equalSpan(batch, event)
      ) {
        fail('INVALID_BILLING_RECORD');
      }

      switch (batch.status) {
        case 'building':
        case 'ready':
          states.add('pending');
          break;

        case 'leased':
          states.add('syncing');
          break;

        case 'retrying':
          states.add('retrying');
          break;

        case 'failed':
          states.add('failed');
          break;

        case 'synced':
          states.add('synced');

          if (!integer(batch.syncedAt, 1)) {
            fail('INVALID_BILLING_RECORD');
          }

          lastSyncedAt = Math.max(
            lastSyncedAt ?? 0,
            batch.syncedAt
          );

          break;

        default:
          fail('INVALID_BILLING_RECORD');
      }

      return event;
    });

    const syncStatus = [
      'failed',
      'retrying',
      'syncing',
      'pending',
      'synced',
    ].find(status => states.has(status))
      ?? 'pending';

    return {
      tenantId,
      events,
      syncStatus,
      lastSyncedAt,
    };
  }

  async function quarantineBuilding(
    batch,
    reason
  ) {
    await batches.updateOne(
      {
        tenantId: scope,
        id: batch.id,
        status: 'building',
      },
      [
        {
          $set: {
            status: 'failed',
            buildSlot: false,
            reason,
            failedAt: NOW_MS,
            updatedAt: '$$NOW',
          },
        },
      ]
    );
  }

  async function recoverBuilding(batch) {
    if (
      String(batch.tenantId) !== tenantId ||
      batch.status !== 'building' ||
      !Array.isArray(batch.candidateIds) ||
      batch.candidateIds.length < 1 ||
      batch.candidateIds.length > MAX_BATCH_SIZE ||
      new Set(batch.candidateIds).size !==
        batch.candidateIds.length
    ) {
      fail('INVALID_BILLING_RECORD');
    }

    const candidates = await records.find({
      tenantId: scope,
      id: {
        $in: batch.candidateIds,
      },
    }).toArray();

    if (
      candidates.length !== batch.candidateIds.length ||
      candidates.some(row => !equalSpan(row, batch))
    ) {
      await quarantineBuilding(
        batch,
        'invalid_source_membership'
      );

      fail('BILLING_RECONCILE');
    }

    const foreign = candidates.filter(
      row => row.batchId && row.batchId !== batch.id
    );

    if (foreign.length > 0) {
      // Candidate selection may have raced with an earlier
      // completed builder. Never detach previously owned rows.
      const owned = candidates.some(
        row => row.batchId === batch.id
      );

      await quarantineBuilding(
        batch,
        owned
          ? 'mixed_source_ownership'
          : 'stale_candidates'
      );

      if (owned) {
        fail('BILLING_RECONCILE');
      }

      return null;
    }

    for (const candidate of candidates) {
      const result = await records.updateOne(
        {
          tenantId: scope,
          id: candidate.id,
          metric: METRIC,
          ...validateSpan(batch),
          batchId: null,
        },
        {
          $set: {
            batchId: batch.id,
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        const current = await records.findOne({
          tenantId: scope,
          id: candidate.id,
        });

        if (
          !current ||
          current.batchId !== batch.id
        ) {
          fail('BILLING_RECONCILE');
        }
      }
    }

    const owned = await records.find({
      tenantId: scope,
      batchId: batch.id,
    })
      .sort({ at: 1, id: 1 })
      .toArray();

    if (
      owned.length !== batch.candidateIds.length
    ) {
      fail('BILLING_RECONCILE');
    }

    const eventIds = new Set(
      owned.map(row => row.id)
    );

    if (
      batch.candidateIds.some(
        id => !eventIds.has(id)
      )
    ) {
      fail('BILLING_RECONCILE');
    }

    const events = owned.map(projectEvent);

    if (
      events.some(event =>
        !equalSpan(event, batch)
      )
    ) {
      fail('BILLING_RECONCILE');
    }

    const quantity = events.reduce(
      (sum, event) => sum + event.quantity,
      0
    );

    if (!integer(quantity, 1)) {
      fail('BILLING_RECONCILE');
    }

    const timestamp = Math.max(
      ...events.map(event => event.at)
    );

    const binding = await accountRepository.periodAt({
      tenantId,
      at: timestamp,
    });

    const account =
      await accountRepository.account({ tenantId });

    if (
      !binding ||
      !equalSpan(
        snapshotSpan(binding.subscription),
        batch
      ) ||
      account.customerId !== batch.customerId ||
      account.subscription?.id !== batch.subscriptionId ||
      account.subscription?.itemId !== batch.itemId ||
      account.subscription?.meter?.id !== batch.meterId ||
      !isDeepStrictEqual(
        binding.subscription.meter,
        account.subscription.meter
      )
    ) {
      fail('BILLING_RECONCILE');
    }

    const identifier =
      reportingIdentifier(tenantId, batch.id);

    const frozenEvents = events.map(event => ({
      ...event,
      tenantId: scope,
    }));

    const outboundMeter = {
      meter: binding.subscription.meter,
      timestamp,
      identifier,
      quantity,
    };

    // Single-document publication of the frozen batch.
    const updated = await batches.findOneAndUpdate(
      {
        tenantId: scope,
        id: batch.id,
        status: 'building',
        buildSlot: true,
      },
      {
        $set: {
          status: 'ready',
          buildSlot: false,
          events: frozenEvents,
          outboundMeter,
          identifier,
          updatedAt: new Date(),
        },
      },
      {
        returnDocument: 'after',
        includeResultMetadata: false,
      }
    );

    return updated;
  }

  async function buildBatch(limit) {
    const building = await batches.findOne({
      tenantId: scope,
      status: 'building',
      buildSlot: true,
    });

    if (building) {
      return recoverBuilding(building);
    }

    const first = await records.find({
      tenantId: scope,
      metric: METRIC,
      batchId: null,
    })
      .sort({ at: 1, id: 1 })
      .limit(1)
      .next();

    if (!first) {
      return null;
    }

    const span = validateSpan(first);

    const account = await accountRepository.account({
      tenantId,
    });

    if (!account.customerId) {
      fail('BILLING_RECONCILE');
    }

    const candidates = await records.find({
      tenantId: scope,
      metric: METRIC,
      batchId: null,
      ...span,
    })
      .sort({ at: 1, id: 1 })
      .limit(limit)
      .toArray();

    if (!candidates.length) {
      return null;
    }

    const batchId = randomUUID();

    try {
      await UsageBatch.create({
        tenantId: scope,
        id: batchId,
        metric: METRIC,
        customerId: account.customerId,
        ...span,
        candidateIds: candidates.map(
          row => row.id
        ),
      });
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }
    }

    const current = await batches.findOne({
      tenantId: scope,
      status: 'building',
      buildSlot: true,
    });

    if (!current) {
      return null;
    }

    return recoverBuilding(current);
  }

  function dueExpression() {
    return {
      $or: [
        { $eq: ['$status', 'ready'] },

        {
          $and: [
            { $eq: ['$status', 'retrying'] },
            { $ne: ['$nextRetryAt', null] },
            { $lte: ['$nextRetryAt', NOW_MS] },
          ],
        },

        {
          $and: [
            { $eq: ['$status', 'leased'] },
            { $lte: ['$leaseUntil', NOW_MS] },
          ],
        },
      ],
    };
  }

  function exhaustedExpression() {
    return {
      $or: [
        {
          $gte: [
            '$attempt',
            MAX_ATTEMPTS,
          ],
        },
        {
          $and: [
            {
              $ne: [
                '$firstAttemptAt',
                null,
              ],
            },
            {
              $gte: [
                NOW_MS,
                {
                  $add: [
                    '$firstAttemptAt',
                    HORIZON_MS,
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
  }

  async function quarantineExhausted() {
    await batches.updateMany(
      {
        tenantId: scope,
        metric: METRIC,

        $expr: {
          $and: [
            dueExpression(),
            exhaustedExpression(),
          ],
        },
      },
      [
        {
          $set: {
            status: 'failed',
            failedAt: NOW_MS,
            reason: 'reconcile',
            token: null,
            leaseUntil: null,
            nextRetryAt: null,
            updatedAt: '$$NOW',
          },
        },
      ]
    );
  }

  async function claim(input = {}) {
    checkScope(input);
    checkMetric(input.metric);

    const {
      token,
      now,
      leaseUntil,
      limit,
    } = input;

    if (
      typeof token !== 'string' ||
      !UUID_PATTERN.test(token) ||
      !integer(now, 1) ||
      !integer(leaseUntil, 1) ||
      leaseUntil !== now + LEASE_MS ||
      !integer(limit, 1) ||
      limit > MAX_BATCH_SIZE
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    await checkClock(now);

    await quarantineExhausted();

    for (let count = 0; count < 12; count++) {
      const candidate = await batches.find({
        tenantId: scope,
        metric: METRIC,

        $expr: {
          $and: [
            dueExpression(),
            {
              $not: [
                exhaustedExpression(),
              ],
            },
          ],
        },
      })
        .sort({
          firstAttemptAt: 1,
          createdAt: 1,
          id: 1,
        })
        .limit(1)
        .next();

      if (!candidate) {
        const built = await buildBatch(limit);

        if (!built) {
          const [pending, building] =
            await Promise.all([
              records.findOne({
                tenantId: scope,
                metric: METRIC,
                batchId: null,
              }),
              batches.findOne({
                tenantId: scope,
                status: 'building',
              }),
            ]);

          if (!pending && !building) {
            return null;
          }
        }

        continue;
      }

      if (
        !candidate.outboundMeter ||
        !candidate.events?.length ||
        candidate.events.length > limit
      ) {
        fail('BILLING_RECONCILE');
      }

      const account =
        await accountRepository.account({ tenantId });

      if (
        account.customerId !== candidate.customerId ||
        account.subscription?.id !== candidate.subscriptionId ||
        account.subscription?.itemId !== candidate.itemId ||
        !['active', 'trialing'].includes(
          account.subscription?.status
        ) ||
        !isDeepStrictEqual(
          account.subscription.meter,
          candidate.outboundMeter.meter
        )
      ) {
        // A changed meter or account binding cannot cause
        // an altered payload to be sent under the old ID.
        fail('BILLING_RECONCILE');
      }

      const claimed = await batches.findOneAndUpdate(
        {
          tenantId: scope,
          metric: METRIC,
          id: candidate.id,

          $expr: {
            $and: [
              dueExpression(),

              {
                $not: [
                  exhaustedExpression(),
                ],
              },

              {
                $gt: [
                  leaseUntil,
                  NOW_MS,
                ],
              },

              {
                $lte: [
                  {
                    $abs: {
                      $subtract: [
                        NOW_MS,
                        now,
                      ],
                    },
                  },
                  maxClockSkewMs,
                ],
              },
            ],
          },
        },
        [
          {
            $set: {
              status: 'leased',
              token,
              leaseUntil,

              firstAttemptAt: {
                $ifNull: [
                  '$firstAttemptAt',
                  now,
                ],
              },

              attempt: {
                $add: [
                  '$attempt',
                  1,
                ],
              },

              nextRetryAt: null,
              updatedAt: '$$NOW',
            },
          },
        ],
        {
          returnDocument: 'after',
          includeResultMetadata: false,
        }
      );

      if (!claimed) {
        await checkClock(now);
        await quarantineExhausted();
        continue;
      }

      return {
        tenantId,
        metric: METRIC,
        id: claimed.id,
        customerId: claimed.customerId,
        ...validateSpan(claimed),
        events: claimed.events.map(projectEvent),
        token,
        leaseUntil: claimed.leaseUntil,
        firstAttemptAt: claimed.firstAttemptAt,
        attempt: claimed.attempt,
      };
    }

    fail('BILLING_RECONCILE');
  }

  function ownedLease(input) {
    checkScope(input);

    if (
      !validId(input.id) ||
      typeof input.token !== 'string' ||
      !UUID_PATTERN.test(input.token)
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    return {
      tenantId: scope,
      id: input.id,
      status: 'leased',
      token: input.token,

      $expr: {
        $gt: [
          '$leaseUntil',
          NOW_MS,
        ],
      },
    };
  }

  async function complete(input = {}) {
    const filter = ownedLease(input);

    if (
      !integer(input.syncedAt, 1) ||
      input.identifier !==
        reportingIdentifier(tenantId, input.id)
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    await checkClock(input.syncedAt);

    const result = await batches.updateOne(
      {
        ...filter,
        identifier: input.identifier,
      },
      {
        $set: {
          status: 'synced',
          syncedAt: input.syncedAt,
          token: null,
          leaseUntil: null,
          nextRetryAt: null,
          reason: null,
          updatedAt: new Date(),
        },
      }
    );

    return result.modifiedCount === 1;
  }

  async function reject(input = {}) {
    const filter = ownedLease(input);

    const {
      status,
      reason,
      failedAt,
      nextRetryAt,
    } = input;

    if (
      !['retrying', 'failed'].includes(status) ||
      typeof reason !== 'string' ||
      !/^[a-z][a-z0-9_]{0,99}$/u.test(reason) ||
      !integer(failedAt, 1) ||
      (
        status === 'failed' &&
        nextRetryAt !== null
      ) ||
      (
        status === 'retrying' &&
        (
          !['temporary', 'network', 'rate_limit']
            .includes(reason) ||
          !integer(nextRetryAt, 1) ||
          nextRetryAt <= failedAt
        )
      )
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    await checkClock(failedAt);

    if (status === 'retrying') {
      filter.$expr = {
        $and: [
          filter.$expr,

          {
            $lt: [
              '$attempt',
              MAX_ATTEMPTS,
            ],
          },

          {
            $lt: [
              nextRetryAt,
              {
                $add: [
                  '$firstAttemptAt',
                  HORIZON_MS,
                ],
              },
            ],
          },
        ],
      };
    }

    const result = await batches.updateOne(
      filter,
      {
        $set: {
          status,
          reason,
          failedAt,
          nextRetryAt,
          token: null,
          leaseUntil: null,
          updatedAt: new Date(),
        },
      }
    );

    return result.modifiedCount === 1;
  }

  return {
    record,
    usage,
    claim,
    complete,
    reject,
  };
}

module.exports = {
  createUsageRepository,
  reportingIdentifier,
  METRIC,
  LEASE_MS,
  MAX_ATTEMPTS,
  MAX_BATCH_SIZE,
  HORIZON_MS,
};
