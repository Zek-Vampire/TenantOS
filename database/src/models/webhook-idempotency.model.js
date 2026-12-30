'use strict';

const mongoose = require('mongoose');

const WEBHOOK_STATUSES = Object.freeze([
  'pending',
  'processing',
  'failed',
  'completed',
  'dead',
]);

const EVENT_ID_PATTERN = /^evt_[A-Za-z0-9_]+$/u;
const CUSTOMER_ID_PATTERN = /^cus_[A-Za-z0-9_]+$/u;
const SUBSCRIPTION_ID_PATTERN = /^sub_[A-Za-z0-9_]+$/u;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function safeIntegerField({
  required = false,
  defaultValue = null,
  immutable = false,
} = {}) {
  return {
    type: Number,
    required,
    default: defaultValue,
    immutable,
    validate: {
      validator(value) {
        return value === null || value === undefined ||
          (Number.isSafeInteger(value) && value >= 0);
      },
      message: 'Expected a non-negative safe integer',
    },
  };
}

const webhookIdempotencySchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      immutable: true,
      maxlength: 255,
      match: EVENT_ID_PATTERN,
    },

    type: {
      type: String,
      required: true,
      immutable: true,
      maxlength: 150,
      match: /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/u,
    },

    livemode: {
      type: Boolean,
      required: true,
      immutable: true,
    },

    fingerprint: {
      type: String,
      required: true,
      immutable: true,
      match: /^[a-f0-9]{64}$/u,
    },

    providerCreatedAt: safeIntegerField({
      immutable: true,
    }),

    customerId: {
      type: String,
      default: null,
      immutable: true,
      maxlength: 255,
      match: CUSTOMER_ID_PATTERN,
    },

    subscriptionId: {
      type: String,
      default: null,
      immutable: true,
      maxlength: 255,
      match: SUBSCRIPTION_ID_PATTERN,
    },

    // Bound once through a conditional repository operation.
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
    },

    status: {
      type: String,
      enum: WEBHOOK_STATUSES,
      required: true,
      default: 'pending',
    },

    attempts: safeIntegerField({
      required: true,
      defaultValue: 0,
    }),

    // Increases on every successful lease acquisition.
    fence: safeIntegerField({
      required: true,
      defaultValue: 0,
    }),

    leaseOwner: {
      type: String,
      default: null,
      maxlength: 200,
      minlength: 1,
      select: false,
    },

    leaseToken: {
      type: String,
      default: null,
      match: UUID_PATTERN,
      select: false,
    },

    leaseExpiresAt: safeIntegerField(),

    nextRetryAt: safeIntegerField(),

    completedAt: safeIntegerField(),

    terminalAt: safeIntegerField(),

    lastErrorCode: {
      type: String,
      default: null,
      maxlength: 100,
      match: /^[A-Z][A-Z0-9_]*$/u,
    },
  },
  {
    collection: 'webhookidempotencies',
    timestamps: true,
    versionKey: false,
    strict: 'throw',
    autoIndex: false,
    autoCreate: false,
  }
);

// Global event identity within one configured Stripe namespace.
webhookIdempotencySchema.index(
  { eventId: 1 },
  {
    unique: true,
    name: 'webhook_event_id_unique',
  }
);

// Discover pending or failed events eligible for recovery.
webhookIdempotencySchema.index(
  { status: 1, nextRetryAt: 1 },
  {
    name: 'webhook_retry_due',
  }
);

// Discover expired processing claims.
webhookIdempotencySchema.index(
  { status: 1, leaseExpiresAt: 1 },
  {
    name: 'webhook_expired_lease',
  }
);

// Tenant-specific operational history.
webhookIdempotencySchema.index(
  { tenantId: 1, createdAt: -1 },
  {
    name: 'webhook_tenant_history',
  }
);

// No TTL index until a replay-safe retention policy is approved.

function createWebhookIdempotencyModel(masterConnection) {
  if (
    !masterConnection ||
    typeof masterConnection.model !== 'function' ||
    !masterConnection.models
  ) {
    throw new TypeError(
      'A valid master database connection is required'
    );
  }

  const existing =
    masterConnection.models.WebhookIdempotency;

  if (existing) {
    if (existing.schema !== webhookIdempotencySchema) {
      throw new Error('WebhookIdempotency model schema mismatch');
    }

    return existing;
  }

  return masterConnection.model(
    'WebhookIdempotency',
    webhookIdempotencySchema
  );
}

module.exports = {
  WEBHOOK_STATUSES,
  webhookIdempotencySchema,
  createWebhookIdempotencyModel,
};
