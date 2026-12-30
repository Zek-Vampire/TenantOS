'use strict';

const {
  randomUUID,
  createHash,
} = require('node:crypto');

const mongoose = require('mongoose');

const SUPPORTED_EVENTS = new Set([
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
]);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

const NOW_MS = { $toLong: '$$NOW' };

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function integer(value, min, max) {
  return Number.isSafeInteger(value) &&
    value >= min &&
    value <= max;
}

function validateOwner(value) {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9_-]{1,200}$/u.test(value)
  ) {
    fail('INVALID_BILLING_INPUT');
  }
}

function validateEventId(value) {
  if (
    typeof value !== 'string' ||
    value.length > 255 ||
    !/^evt_[A-Za-z0-9]+$/u.test(value)
  ) {
    fail('INVALID_BILLING_INPUT');
  }
}

function normalizeEvent(event, livemode) {
  if (!event || typeof event !== 'object') {
    fail('INVALID_BILLING_INPUT');
  }

  const allowedFields = new Set([
    'eventId',
    'type',
    'customerId',
    'subscriptionId',
    'livemode',
    'providerCreatedAt',
  ]);

  if (
    Object.keys(event).some(
      key => !allowedFields.has(key)
    )
  ) {
    fail('INVALID_BILLING_INPUT');
  }

  validateEventId(event.eventId);

  if (
    !SUPPORTED_EVENTS.has(event.type) ||
    event.livemode !== livemode ||
    typeof event.customerId !== 'string' ||
    !/^cus_[A-Za-z0-9]+$/u.test(event.customerId) ||
    event.customerId.length > 255 ||
    typeof event.subscriptionId !== 'string' ||
    !/^sub_[A-Za-z0-9]+$/u.test(event.subscriptionId) ||
    event.subscriptionId.length > 255 ||
    (
      event.providerCreatedAt != null &&
      !integer(
        event.providerCreatedAt,
        1,
        8639999999999
      )
    )
  ) {
    fail('INVALID_BILLING_INPUT');
  }

  const normalized = {
    eventId: event.eventId,
    type: event.type,
    customerId: event.customerId,
    subscriptionId: event.subscriptionId,
    livemode,
    providerCreatedAt:
      event.providerCreatedAt ?? null,
  };

  const fingerprint = createHash('sha256')
    .update(JSON.stringify(normalized))
    .digest('hex');

  return {
    ...normalized,
    fingerprint,
  };
}

function createWebhookIdempotencyRepository({
  WebhookIdempotency,
  billingCustomerRepository,
  livemode,
  policy,
} = {}) {
  if (
    !WebhookIdempotency?.collection ||
    typeof billingCustomerRepository
      ?.findByStripeCustomerId !== 'function' ||
    typeof livemode !== 'boolean'
  ) {
    throw new TypeError(
      'Webhook model, customer repository and trusted mode are required'
    );
  }

  if (
    !policy ||
    !integer(policy.leaseDurationMs, 1000, 3600000) ||
    !integer(policy.maxAttempts, 1, 100) ||
    !integer(policy.baseRetryDelayMs, 1, 86400000) ||
    !integer(
      policy.maxRetryDelayMs,
      policy.baseRetryDelayMs,
      86400000
    )
  ) {
    throw new TypeError('Valid webhook policy is required');
  }

  const config = Object.freeze({ ...policy });
  const collection = WebhookIdempotency.collection;

  function project(row) {
    if (!row) return null;

    if (row.livemode !== livemode) {
      fail('WEBHOOK_EVENT_CONFLICT');
    }

    return {
      eventId: row.eventId,
      type: row.type,
      customerId: row.customerId,
      subscriptionId: row.subscriptionId,
      livemode: row.livemode,
      providerCreatedAt: row.providerCreatedAt ?? null,
      tenantId: row.tenantId ? String(row.tenantId) : null,
      fingerprint: row.fingerprint,
      status: row.status,
      attempts: row.attempts,
      fence: row.fence,
      leaseExpiresAt: row.leaseExpiresAt ?? null,
      nextRetryAt: row.nextRetryAt ?? null,
      completedAt: row.completedAt ?? null,
      terminalAt: row.terminalAt ?? null,
      lastErrorCode: row.lastErrorCode ?? null,
    };
  }

  function eligibleExpression() {
    return {
      $or: [
        {
          $eq: ['$status', 'pending'],
        },
        {
          $and: [
            { $eq: ['$status', 'failed'] },
            { $ne: ['$nextRetryAt', null] },
            { $lte: ['$nextRetryAt', NOW_MS] },
          ],
        },
        {
          $and: [
            { $eq: ['$status', 'processing'] },
            { $ne: ['$leaseExpiresAt', null] },
            { $lte: ['$leaseExpiresAt', NOW_MS] },
          ],
        },
      ],
    };
  }

  async function getRaw(eventId) {
    validateEventId(eventId);

    const row = await collection.findOne({ eventId });

    if (row && row.livemode !== livemode) {
      fail('WEBHOOK_EVENT_CONFLICT');
    }

    return row;
  }

  async function findByEventId({ eventId } = {}) {
    return project(await getRaw(eventId));
  }

  async function claim({
    event,
    leaseOwner,
  } = {}) {
    validateOwner(leaseOwner);

    const normalized =
      normalizeEvent(event, livemode);

    const eventId = normalized.eventId;

    try {
      await WebhookIdempotency.create(normalized);
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }
    }

    const existing = await getRaw(eventId);

    if (
      !existing ||
      existing.fingerprint !== normalized.fingerprint
    ) {
      fail('WEBHOOK_EVENT_CONFLICT');
    }

    const leaseToken = randomUUID();

    const row = await collection.findOneAndUpdate(
      {
        eventId,
        livemode,
        fingerprint: normalized.fingerprint,
        attempts: { $lt: config.maxAttempts },
        $expr: eligibleExpression(),
      },
      [
        {
          $set: {
            status: 'processing',
            leaseOwner,
            leaseToken,
            leaseExpiresAt: {
              $add: [
                NOW_MS,
                config.leaseDurationMs,
              ],
            },
            attempts: {
              $add: ['$attempts', 1],
            },
            fence: {
              $add: ['$fence', 1],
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

    if (row) {
      return {
        outcome: 'claimed',
        record: project(row),
        lease: {
          owner: leaseOwner,
          token: leaseToken,
          expiresAt: row.leaseExpiresAt,
          fence: row.fence,
        },
      };
    }

    // Final-attempt expiry becomes a visible terminal failure.
    await collection.updateOne(
      {
        eventId,
        livemode,
        attempts: {
          $gte: config.maxAttempts,
        },
        $expr: eligibleExpression(),
      },
      [
        {
          $set: {
            status: 'dead',
            terminalAt: NOW_MS,
            lastErrorCode: 'WEBHOOK_ATTEMPTS_EXHAUSTED',
            leaseOwner: null,
            leaseToken: null,
            leaseExpiresAt: null,
            nextRetryAt: null,
            updatedAt: '$$NOW',
          },
        },
      ]
    );

    const current = await getRaw(eventId);

    if (!current) {
      fail('INVALID_BILLING_RECORD');
    }

    let outcome = 'busy';

    if (current.status === 'completed') {
      outcome = 'completed';
    } else if (current.status === 'dead') {
      outcome = 'terminal_failure';
    } else if (current.status === 'failed') {
      outcome = 'retry_not_due';
    }

    return {
      outcome,
      record: project(current),
    };
  }

  function leaseFilter({
    eventId,
    leaseOwner,
    leaseToken,
    fence,
  } = {}) {
    validateEventId(eventId);
    validateOwner(leaseOwner);

    if (
      typeof leaseToken !== 'string' ||
      !UUID_PATTERN.test(leaseToken) ||
      !integer(fence, 1, Number.MAX_SAFE_INTEGER)
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    return {
      eventId,
      livemode,
      status: 'processing',
      leaseOwner,
      leaseToken,
      fence,
      $expr: {
        $gt: ['$leaseExpiresAt', NOW_MS],
      },
    };
  }

  async function updateClaim(filter, fields) {
    const row = await collection.findOneAndUpdate(
      filter,
      [
        {
          $set: {
            ...fields,
            updatedAt: '$$NOW',
          },
        },
      ],
      {
        returnDocument: 'after',
        includeResultMetadata: false,
      }
    );

    if (!row) {
      fail('LEASE_LOST');
    }

    return project(row);
  }

  async function assertLease(input) {
    const row = await collection.findOne(
      leaseFilter(input)
    );

    if (!row) {
      fail('LEASE_LOST');
    }

    return project(row);
  }

  async function bindTenant(input = {}) {
    const filter = leaseFilter(input);

    if (
      typeof input.tenantId !== 'string' ||
      !/^[a-f0-9]{24}$/u.test(input.tenantId)
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    await assertLease(input);

    const ownership =
      await billingCustomerRepository.findByStripeCustomerId({
        customerId: input.customerId,
      });

    if (
      !ownership ||
      ownership.tenantId !== input.tenantId ||
      ownership.livemode !== livemode
    ) {
      fail('BILLING_CUSTOMER_CONFLICT');
    }

    const tenantId =
      new mongoose.Types.ObjectId(input.tenantId);

    return updateClaim(
      {
        ...filter,
        customerId: input.customerId,
        $or: [
          { tenantId: null },
          { tenantId },
        ],
      },
      { tenantId }
    );
  }

  async function renewLease(input) {
    const row = await updateClaim(
      leaseFilter(input),
      {
        leaseExpiresAt: {
          $add: [
            NOW_MS,
            config.leaseDurationMs,
          ],
        },
      }
    );

    return {
      expiresAt: row.leaseExpiresAt,
    };
  }

  async function complete(input) {
    // Caller must first verify the published tenant receipt.
    return updateClaim(
      {
        ...leaseFilter(input),
        tenantId: { $ne: null },
      },
      {
        status: 'completed',
        completedAt: NOW_MS,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
        nextRetryAt: null,
      }
    );
  }

  async function markFailed(input = {}) {
    if (
      typeof input.retryable !== 'boolean' ||
      typeof input.errorCode !== 'string' ||
      !/^[A-Z][A-Z0-9_]{0,99}$/u.test(input.errorCode)
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    const retryAllowed = {
      $and: [
        { $literal: input.retryable },
        {
          $lt: [
            '$attempts',
            config.maxAttempts,
          ],
        },
      ],
    };

    const delay = {
      $toLong: {
        $min: [
          config.maxRetryDelayMs,
          {
            $multiply: [
              config.baseRetryDelayMs,
              {
                $pow: [
                  2,
                  {
                    $min: [
                      { $subtract: ['$attempts', 1] },
                      30,
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    return updateClaim(
      leaseFilter(input),
      {
        status: {
          $cond: [
            retryAllowed,
            'failed',
            'dead',
          ],
        },
        nextRetryAt: {
          $cond: [
            retryAllowed,
            { $add: [NOW_MS, delay] },
            null,
          ],
        },
        terminalAt: {
          $cond: [
            retryAllowed,
            null,
            NOW_MS,
          ],
        },
        lastErrorCode: input.errorCode,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
      }
    );
  }

  async function findRecoverable({
    limit = 100,
  } = {}) {
    if (!integer(limit, 1, 500)) {
      fail('INVALID_BILLING_INPUT');
    }

    const rows = await collection.find({
      livemode,
      status: {
        $in: [
          'pending',
          'failed',
          'processing',
        ],
      },
      $expr: eligibleExpression(),
    })
      .sort({
        updatedAt: 1,
        _id: 1,
      })
      .limit(limit)
      .toArray();

    return rows.map(project);
  }

  return {
    claim,
    bindTenant,
    renewLease,
    assertLease,
    complete,
    markFailed,
    findRecoverable,
    findByEventId,
  };
}

module.exports = {
  createWebhookIdempotencyRepository,
};
