'use strict';

const mongoose = require('mongoose');

const { Schema } = mongoose;

const SUBSCRIPTION_STATUSES = Object.freeze([
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
  'paused',
]);

const USAGE_BATCH_STATUSES = Object.freeze([
  'building',
  'ready',
  'leased',
  'retrying',
  'synced',
  'failed',
]);

const BILLING_METRIC = 'api_requests';
const MAX_BATCH_SIZE = 500;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,160}$/u;
const HASH_PATTERN = /^[a-f0-9]{64}$/u;

const METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
];

function schema(fields, collection) {
  return new Schema(fields, {
    collection,
    timestamps: true,
    versionKey: false,
    strict: 'throw',
    autoIndex: false,
    autoCreate: false,
  });
}

function embedded(fields) {
  return new Schema(fields, {
    _id: false,
    versionKey: false,
    strict: 'throw',
  });
}

function tenantId() {
  return {
    type: Schema.Types.ObjectId,
    required: true,
    immutable: true,
  };
}

function text(maxlength, options = {}) {
  return {
    type: String,
    maxlength,
    minlength: 1,
    required: true,
    ...options,
  };
}

function stripeId(prefix, options = {}) {
  return text(255, {
    match: new RegExp(
      '^' + prefix + '[A-Za-z0-9]+$',
      'u'
    ),
    ...options,
  });
}

function integer({
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  required = true,
  immutable = false,
  defaultValue,
} = {}) {
  return {
    type: Number,
    required,
    immutable,
    default: defaultValue,
    validate: {
      validator(value) {
        return value == null ||
          (
            Number.isSafeInteger(value) &&
            value >= min &&
            value <= max
          );
      },
      message: 'Expected a safe integer within the permitted range',
    },
  };
}

function optionalTime() {
  return integer({
    required: false,
    defaultValue: null,
  });
}

function seconds(options = {}) {
  return integer({
    min: 1,
    max: 8639999999999,
    ...options,
  });
}

function currency() {
  return text(3, {
    match: /^[A-Z]{3}$/u,
  });
}

function requireValidSpan(doc) {
  if (
    Number.isSafeInteger(doc.start) &&
    Number.isSafeInteger(doc.end) &&
    doc.start >= doc.end
  ) {
    doc.invalidate(
      'end',
      'Billing period end must be greater than start'
    );
  }
}

function uniqueBoundedArray(values) {
  return Array.isArray(values) &&
    values.length > 0 &&
    values.length <= MAX_BATCH_SIZE &&
    new Set(values).size === values.length;
}

const meterSchema = embedded({
  id: stripeId('mtr_'),
  eventName: text(255),
  customerKey: text(255),
  valueKey: text(255),
});

meterSchema.pre('validate', function () {
  if (this.customerKey === this.valueKey) {
    this.invalidate(
      'valueKey',
      'Meter customer and value keys must differ'
    );
  }

  for (const field of ['customerKey', 'valueKey']) {
    const value = this[field];

    if (
      typeof value === 'string' &&
      (
        value.includes('.') ||
        value.startsWith('$') ||
        ['__proto__', 'prototype', 'constructor'].includes(value)
      )
    ) {
      this.invalidate(field, 'Unsafe meter payload key');
    }
  }
});

function subscriptionFields() {
  return {
    id: stripeId('sub_'),
    itemId: stripeId('si_'),
    priceId: stripeId('price_'),
    planName: text(255),

    interval: {
      type: String,
      required: true,
      enum: ['day', 'week', 'month', 'year'],
    },

    intervalCount: integer({ min: 1 }),
    currency: currency(),

    priceCents: integer({
      required: false,
      defaultValue: null,
    }),

    status: {
      type: String,
      required: true,
      enum: SUBSCRIPTION_STATUSES,
    },

    cancelAtPeriodEnd: {
      type: Boolean,
      required: true,
    },

    start: seconds(),
    end: seconds(),

    meter: {
      type: meterSchema,
      default: null,
    },
  };
}

const subscriptionSnapshotSchema =
  embedded(subscriptionFields());

subscriptionSnapshotSchema.pre('validate', function () {
  requireValidSpan(this);
});

function spanFields(immutable = true) {
  return {
    subscriptionId: stripeId('sub_', { immutable }),
    itemId: stripeId('si_', { immutable }),
    meterId: stripeId('mtr_', { immutable }),
    start: seconds({ immutable }),
    end: seconds({ immutable }),
  };
}

// ------------------------------------------------------------
// BillingAccountState
// ------------------------------------------------------------

const reservationSchema = embedded({
  id: text(160, {
    match: REQUEST_ID_PATTERN,
  }),

  fingerprint: text(64, {
    match: HASH_PATTERN,
  }),

  startedAt: integer({ min: 1 }),
});

const reservationsSchema = embedded({
  customer: {
    type: reservationSchema,
    default: null,
  },

  subscribe: {
    type: reservationSchema,
    default: null,
  },
});

const commitPatchSchema = embedded({
  customerId: stripeId('cus_', {
    required: false,
    default: undefined,
  }),

  subscription: {
    type: subscriptionSnapshotSchema,
    default: undefined,
  },

  operation: {
    type: String,
    enum: ['customer', 'subscribe'],
    default: undefined,
  },

  reservationId: text(160, {
    required: false,
    default: undefined,
    match: REQUEST_ID_PATTERN,
  }),

  eventId: stripeId('evt_', {
    required: false,
    default: undefined,
  }),
});

const pendingCommitSchema = embedded({
  commitId: text(160, {
    match: REQUEST_ID_PATTERN,
  }),

  baseRevision: integer(),
  targetRevision: integer({ min: 1 }),

  patch: {
    type: commitPatchSchema,
    required: true,
  },

  observedAt: integer({ min: 1 }),

  eventType: text(150, {
    required: false,
    default: null,
  }),

  webhookFence: integer({
    required: false,
    defaultValue: null,
  }),
});

pendingCommitSchema.pre('validate', function () {
  if (this.targetRevision !== this.baseRevision + 1) {
    this.invalidate(
      'targetRevision',
      'Target revision must immediately follow base revision'
    );
  }
});

const billingAccountStateSchema = schema({
  tenantId: tenantId(),

  revision: integer({
    defaultValue: 0,
  }),

  customerId: stripeId('cus_', {
    required: false,
    default: null,
  }),

  subscription: {
    type: subscriptionSnapshotSchema,
    default: null,
  },

  openReservations: {
    type: reservationsSchema,
    default: () => ({}),
  },

  pendingCommit: {
    type: pendingCommitSchema,
    default: null,
  },
}, 'billingaccountstates');

billingAccountStateSchema.pre('validate', function () {
  if (this.subscription && !this.customerId) {
    this.invalidate(
      'customerId',
      'A subscription requires a customer binding'
    );
  }

  if (
    this.pendingCommit &&
    this.pendingCommit.baseRevision !== this.revision
  ) {
    this.invalidate(
      'pendingCommit',
      'Commit journal must match the published revision'
    );
  }
});

billingAccountStateSchema.index(
  { tenantId: 1 },
  {
    unique: true,
    name: 'billing_account_tenant_unique',
  }
);

// ------------------------------------------------------------
// Subscription
// ------------------------------------------------------------

const subscriptionSchema = schema({
  tenantId: tenantId(),
  ...subscriptionFields(),

  id: stripeId('sub_', {
    immutable: true,
  }),

  customerId: stripeId('cus_', {
    immutable: true,
  }),

  sourceRevision: integer(),

  lastEventId: stripeId('evt_', {
    required: false,
    default: null,
  }),
}, 'subscriptions');

subscriptionSchema.pre('validate', function () {
  requireValidSpan(this);
});

subscriptionSchema.index(
  { tenantId: 1, id: 1 },
  {
    unique: true,
    name: 'subscription_identity_unique',
  }
);

subscriptionSchema.index(
  { tenantId: 1, status: 1 },
  {
    name: 'subscription_status',
  }
);

subscriptionSchema.index(
  { tenantId: 1, createdAt: -1 },
  {
    name: 'subscription_history',
  }
);

// ------------------------------------------------------------
// SubscriptionPeriod
// ------------------------------------------------------------

const subscriptionPeriodSchema = schema({
  tenantId: tenantId(),

  ...spanFields(),

  // Licensed pricing does not have a metered binding.
  meterId: stripeId('mtr_', {
    required: false,
    default: null,
    immutable: true,
  }),

  effectiveFromAt: integer({
    immutable: true,
  }),

  effectiveToAt: optionalTime(),

  sourceRevision: integer({
    immutable: true,
  }),

  snapshot: {
    type: subscriptionSnapshotSchema,
    required: true,
    immutable: true,
  },
}, 'subscriptionperiods');

subscriptionPeriodSchema.pre('validate', function () {
  requireValidSpan(this);

  if (
    this.effectiveToAt != null &&
    this.effectiveToAt <= this.effectiveFromAt
  ) {
    this.invalidate(
      'effectiveToAt',
      'Invalid effective period'
    );
  }

  if (this.snapshot) {
    if (
      this.snapshot.id !== this.subscriptionId ||
      this.snapshot.itemId !== this.itemId ||
      (this.snapshot.meter?.id ?? null) !== this.meterId ||
      this.snapshot.start !== this.start ||
      this.snapshot.end !== this.end
    ) {
      this.invalidate(
        'snapshot',
        'Historical snapshot does not match its binding'
      );
    }
  }
});

subscriptionPeriodSchema.index(
  { tenantId: 1, sourceRevision: 1 },
  {
    unique: true,
    name: 'subscription_period_revision_unique',
  }
);

subscriptionPeriodSchema.index(
  {
    tenantId: 1,
    start: 1,
    end: 1,
    effectiveFromAt: -1,
  },
  {
    name: 'subscription_period_lookup',
  }
);

subscriptionPeriodSchema.index(
  { tenantId: 1, effectiveFromAt: -1 },
  {
    name: 'subscription_period_history',
  }
);

// ------------------------------------------------------------
// UsageRecord
// ------------------------------------------------------------

function validBillableRoute(value) {
  return typeof value === 'string' &&
    /^\/api\/v1\/[A-Za-z0-9_:/-]{1,200}$/u.test(value) &&
    !/\/(health|ready|webhooks?|static|assets|internal|jobs|billing|auth)(\/|$)/iu.test(value);
}

function usageEventFields() {
  return {
    tenantId: tenantId(),

    id: text(160, {
      match: REQUEST_ID_PATTERN,
      immutable: true,
    }),

    metric: {
      type: String,
      enum: [BILLING_METRIC],
      required: true,
      immutable: true,
    },

    quantity: integer({
      min: 1,
      immutable: true,
    }),

    ...spanFields(),

    at: seconds({
      immutable: true,
    }),

    method: {
      type: String,
      enum: METHODS,
      required: true,
      immutable: true,
    },

    path: text(208, {
      immutable: true,
      validate: {
        validator: validBillableRoute,
        message: 'Expected an eligible canonical API route',
      },
    }),
  };
}

function validateUsageEvent(doc) {
  requireValidSpan(doc);

  if (doc.at < doc.start || doc.at >= doc.end) {
    doc.invalidate(
      'at',
      'Usage timestamp falls outside its billing period'
    );
  }
}

const usageEventSchema = embedded(usageEventFields());

usageEventSchema.pre('validate', function () {
  validateUsageEvent(this);
});

const usageRecordSchema = schema({
  ...usageEventFields(),

  // Repository CAS allows assignment only once.
  batchId: text(160, {
    match: REQUEST_ID_PATTERN,
    required: false,
    default: null,
  }),
}, 'usagerecords');

usageRecordSchema.pre('validate', function () {
  validateUsageEvent(this);
});

usageRecordSchema.index(
  { tenantId: 1, id: 1 },
  {
    unique: true,
    name: 'usage_event_identity_unique',
  }
);

usageRecordSchema.index(
  {
    tenantId: 1,
    metric: 1,
    start: 1,
    end: 1,
    at: 1,
  },
  {
    name: 'usage_period_summary',
  }
);

usageRecordSchema.index(
  {
    tenantId: 1,
    metric: 1,
    batchId: 1,
    subscriptionId: 1,
    itemId: 1,
    meterId: 1,
    start: 1,
    end: 1,
    at: 1,
    id: 1,
  },
  {
    name: 'usage_batch_candidates',
  }
);

// Supports oldest-first discovery of unassigned usage.
// Equality prefix preserves tenant and metric isolation.
usageRecordSchema.index(
  {
    tenantId: 1,
    metric: 1,
    batchId: 1,
    at: 1,
    id: 1,
  },
  {
    name: 'usage_pending_order',
  }
);

usageRecordSchema.index(
  { tenantId: 1, batchId: 1 },
  {
    name: 'usage_batch_membership',
  }
);

// ------------------------------------------------------------
// UsageBatch
// ------------------------------------------------------------

const outboundMeterSchema = embedded({
  meter: {
    type: meterSchema,
    required: true,
  },

  identifier: text(64, {
    match: HASH_PATTERN,
  }),

  timestamp: seconds(),
  quantity: integer({ min: 1 }),
});

const usageBatchSchema = schema({
  tenantId: tenantId(),

  id: text(160, {
    match: REQUEST_ID_PATTERN,
    immutable: true,
  }),

  metric: {
    type: String,
    enum: [BILLING_METRIC],
    required: true,
    immutable: true,
  },

  customerId: stripeId('cus_', {
    immutable: true,
  }),

  ...spanFields(),

  status: {
    type: String,
    required: true,
    enum: USAGE_BATCH_STATUSES,
    default: 'building',
  },

  buildSlot: {
    type: Boolean,
    required: true,
    default: true,
  },

  candidateIds: {
    type: [String],
    required: true,
    immutable: true,
    validate: {
      validator(values) {
        return uniqueBoundedArray(values) &&
          values.every(value =>
            REQUEST_ID_PATTERN.test(value)
          );
      },
      message: 'Expected 1 to 500 unique usage event IDs',
    },
  },

  events: {
    type: [usageEventSchema],
    default: [],
    validate: {
      validator(values) {
        return values.length <= MAX_BATCH_SIZE;
      },
      message: 'Usage batch cannot exceed 500 events',
    },
  },

  outboundMeter: {
    type: outboundMeterSchema,
    default: null,
  },

  firstAttemptAt: optionalTime(),

  attempt: integer({
    defaultValue: 0,
  }),

  token: text(160, {
    required: false,
    default: null,
    select: false,
  }),

  leaseUntil: optionalTime(),
  nextRetryAt: optionalTime(),

  identifier: text(64, {
    required: false,
    default: null,
    match: HASH_PATTERN,
  }),

  syncedAt: optionalTime(),
  failedAt: optionalTime(),

  reason: text(100, {
    required: false,
    default: null,
    match: /^[a-z][a-z0-9_]*$/u,
  }),
}, 'usagebatches');

usageBatchSchema.pre('validate', function () {
  requireValidSpan(this);

  if (this.buildSlot !== (this.status === 'building')) {
    this.invalidate(
      'buildSlot',
      'Build slot must match the building status'
    );
  }

  const seen = new Set();

  for (const event of this.events) {
    if (
      String(event.tenantId) !== String(this.tenantId) ||
      event.metric !== this.metric ||
      event.subscriptionId !== this.subscriptionId ||
      event.itemId !== this.itemId ||
      event.meterId !== this.meterId ||
      event.start !== this.start ||
      event.end !== this.end ||
      seen.has(event.id) ||
      !this.candidateIds.includes(event.id)
    ) {
      this.invalidate(
        'events',
        'Invalid or cross-tenant batch membership'
      );

      break;
    }

    seen.add(event.id);
  }

  if (
    ['ready', 'leased', 'retrying', 'synced'].includes(this.status) &&
    this.events.length !== this.candidateIds.length
  ) {
    this.invalidate(
      'events',
      'A sendable batch requires all frozen source events'
    );
  }
});

usageBatchSchema.index(
  { tenantId: 1, id: 1 },
  {
    unique: true,
    name: 'usage_batch_identity_unique',
  }
);

usageBatchSchema.index(
  { tenantId: 1, buildSlot: 1 },
  {
    unique: true,
    partialFilterExpression: {
      buildSlot: true,
    },
    name: 'usage_batch_single_build_slot',
  }
);

usageBatchSchema.index(
  { tenantId: 1, identifier: 1 },
  {
    unique: true,
    partialFilterExpression: {
      identifier: { $type: 'string' },
    },
    name: 'usage_batch_stripe_identifier_unique',
  }
);

usageBatchSchema.index(
  { tenantId: 1, status: 1, nextRetryAt: 1 },
  {
    name: 'usage_batch_retry_due',
  }
);

usageBatchSchema.index(
  { tenantId: 1, status: 1, leaseUntil: 1 },
  {
    name: 'usage_batch_expired_lease',
  }
);

usageBatchSchema.index(
  {
    tenantId: 1,
    metric: 1,
    status: 1,
    start: 1,
    end: 1,
  },
  {
    name: 'usage_batch_period_status',
  }
);

// ------------------------------------------------------------
// WebhookEvent
// ------------------------------------------------------------

const webhookEventSchema = schema({
  tenantId: tenantId(),

  eventId: stripeId('evt_', {
    immutable: true,
  }),

  type: text(150, {
    immutable: true,
  }),

  customerId: stripeId('cus_', {
    immutable: true,
  }),

  subscriptionId: stripeId('sub_', {
    required: false,
    default: null,
    immutable: true,
  }),

  fence: integer({ min: 1 }),

  committedRevision: integer({
    required: false,
    defaultValue: null,
  }),

  status: {
    type: String,
    enum: ['processing', 'completed', 'failed'],
    required: true,
    default: 'processing',
  },

  completedAt: optionalTime(),

  lastErrorCode: text(100, {
    required: false,
    default: null,
    match: /^[A-Z][A-Z0-9_]*$/u,
  }),
}, 'webhookevents');

webhookEventSchema.index(
  { tenantId: 1, eventId: 1 },
  {
    unique: true,
    name: 'tenant_webhook_event_unique',
  }
);

webhookEventSchema.index(
  { tenantId: 1, createdAt: -1 },
  {
    name: 'tenant_webhook_history',
  }
);

webhookEventSchema.index(
  { tenantId: 1, status: 1, updatedAt: 1 },
  {
    name: 'tenant_webhook_status',
  }
);

// ------------------------------------------------------------
// Invoice
// ------------------------------------------------------------

const invoiceSchema = schema({
  tenantId: tenantId(),

  stripeInvoiceId: stripeId('in_', {
    immutable: true,
  }),

  stripeCustomerId: stripeId('cus_', {
    immutable: true,
  }),

  stripeSubscriptionId: stripeId('sub_', {
    required: false,
    default: null,
  }),

  invoiceNumber: text(255, {
    required: false,
    default: null,
  }),

  status: {
    type: String,
    required: true,
    enum: [
      'draft',
      'open',
      'paid',
      'uncollectible',
      'void',
    ],
  },

  currency: currency(),
  amountDue: integer(),
  amountPaid: integer(),
  amountRemaining: integer(),

  periodStart: seconds({
    required: false,
    defaultValue: null,
  }),

  periodEnd: seconds({
    required: false,
    defaultValue: null,
  }),

  issuedAt: optionalTime(),
  paidAt: optionalTime(),

  revision: integer({
    defaultValue: 0,
  }),

  lastWebhookEventId: stripeId('evt_', {
    required: false,
    default: null,
  }),

  fence: integer({
    required: false,
    defaultValue: null,
  }),
}, 'invoices');

invoiceSchema.index(
  { tenantId: 1, stripeInvoiceId: 1 },
  {
    unique: true,
    name: 'invoice_identity_unique',
  }
);

invoiceSchema.index(
  { tenantId: 1, createdAt: -1, _id: -1 },
  {
    name: 'invoice_history',
  }
);

invoiceSchema.index(
  { tenantId: 1, status: 1, createdAt: -1, _id: -1 },
  {
    name: 'invoice_status_history',
  }
);

invoiceSchema.index(
  { tenantId: 1, stripeSubscriptionId: 1 },
  {
    name: 'invoice_subscription_lookup',
  }
);

// ------------------------------------------------------------
// Payment
// ------------------------------------------------------------

const paymentSchema = schema({
  tenantId: tenantId(),

  stripePaymentIntentId: stripeId('pi_', {
    immutable: true,
  }),

  stripeCustomerId: stripeId('cus_', {
    immutable: true,
  }),

  stripeInvoiceId: stripeId('in_', {
    required: false,
    default: null,
  }),

  stripeSubscriptionId: stripeId('sub_', {
    required: false,
    default: null,
  }),

  amount: integer(),
  currency: currency(),

  status: {
    type: String,
    required: true,
    enum: [
      'requires_payment_method',
      'requires_confirmation',
      'requires_action',
      'processing',
      'requires_capture',
      'succeeded',
      'canceled',
    ],
  },

  paidAt: optionalTime(),

  revision: integer({
    defaultValue: 0,
  }),

  lastWebhookEventId: stripeId('evt_', {
    required: false,
    default: null,
  }),

  fence: integer({
    required: false,
    defaultValue: null,
  }),
}, 'payments');

paymentSchema.index(
  { tenantId: 1, stripePaymentIntentId: 1 },
  {
    unique: true,
    name: 'payment_identity_unique',
  }
);

paymentSchema.index(
  { tenantId: 1, stripeInvoiceId: 1 },
  {
    name: 'payment_invoice_lookup',
  }
);

paymentSchema.index(
  { tenantId: 1, createdAt: -1 },
  {
    name: 'payment_history',
  }
);

module.exports = {
  BILLING_METRIC,
  MAX_BATCH_SIZE,
  SUBSCRIPTION_STATUSES,
  USAGE_BATCH_STATUSES,
  billingAccountStateSchema,
  subscriptionSchema,
  subscriptionPeriodSchema,
  usageRecordSchema,
  usageBatchSchema,
  webhookEventSchema,
  invoiceSchema,
  paymentSchema,
};
