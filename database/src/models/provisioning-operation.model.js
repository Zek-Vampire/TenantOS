
'use strict';

const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');

const PROVISIONING_OPERATION_TYPES = [
  'new_tenant',
  'existing_tenant',
];

const PROVISIONING_OPERATION_STATUSES = [
  'pending',
  'in_progress',
  'failed',
  'completed',
  'terminal_failed',
];

const PROVISIONING_STEP_STATUSES = [
  'pending',
  'in_progress',
  'failed',
  'completed',
];

const provisioningErrorSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    message: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    occurredAt: {
      type: Date,
    },
  },
  {
    _id: false,
    versionKey: false,
    strict: true,
  }
);

const provisioningStepSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: PROVISIONING_STEP_STATUSES,
      default: 'pending',
      required: true,
    },
    attempts: {
      type: Number,
      min: 0,
      default: 0,
      required: true,
    },
    startedAt: {
      type: Date,
    },
    completedAt: {
      type: Date,
    },
    lastError: {
      type: provisioningErrorSchema,
      default: undefined,
    },
  },
  {
    _id: false,
    versionKey: false,
    strict: true,
  }
);

const provisioningOperationSchema = new mongoose.Schema(
  {
    operationId: {
      type: String,
      required: true,
      immutable: true,
      default: randomUUID,
      trim: true,
    },

    idempotencyKey: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
    },

    requestFingerprint: {
      type: String,
      required: true,
      immutable: true,
      match: /^[a-f0-9]{64}$/u,
    },

    type: {
      type: String,
      enum: PROVISIONING_OPERATION_TYPES,
      required: true,
      immutable: true,
    },

    status: {
      type: String,
      enum: PROVISIONING_OPERATION_STATUSES,
      default: 'pending',
      required: true,
    },

    currentStep: {
      type: String,
      trim: true,
    },

    // Identifies the worker currently executing this operation.
    leaseOwner: {
      type: String,
      trim: true,
      minlength: 1,
      maxlength: 200,
    },

    // Unique token for each lease acquisition.
    // Prevents stale workers from modifying a newer lease.
    leaseToken: {
      type: String,
      trim: true,
      minlength: 1,
      maxlength: 256,
    },

    // Allows another worker to recover an abandoned operation.
    leaseExpiresAt: {
      type: Date,
    },

    steps: {
      type: [provisioningStepSchema],
      default: [],
    },

    identityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Identity',
    },

    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
    },

    failure: {
      type: provisioningErrorSchema,
      default: undefined,
    },

    completedAt: {
      type: Date,
    },

    failedAt: {
      type: Date,
    },

    retentionUntil: {
      type: Date,
    },

    // Only synchronized terminal operations may become
    // eligible for automatic retention cleanup.
    retentionReady: {
      type: Boolean,
      default: false,
      required: true,
    },
  },
  {
    timestamps: true,
    autoIndex: false,
    versionKey: false,
    strict: true,
  }
);

provisioningOperationSchema.index(
  { operationId: 1 },
  {
    unique: true,
    name: 'provisioning_operation_id_unique',
  }
);

provisioningOperationSchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    name: 'provisioning_idempotency_key_unique',
  }
);

provisioningOperationSchema.index(
  { status: 1, updatedAt: 1 },
  {
    name: 'provisioning_status_updated_at',
  }
);

provisioningOperationSchema.index(
  { status: 1, leaseExpiresAt: 1 },
  {
    name: 'provisioning_lease_recovery',
  }
);

function createProvisioningOperationModel(connection) {
  if (
    !connection ||
    typeof connection.model !== 'function' ||
    !connection.models
  ) {
    throw new TypeError(
      'A valid master database connection is required'
    );
  }

  if (connection.models.ProvisioningOperation) {
    return connection.models.ProvisioningOperation;
  }

  return connection.model(
    'ProvisioningOperation',
    provisioningOperationSchema
  );
}

module.exports = {
  PROVISIONING_OPERATION_TYPES,
  PROVISIONING_OPERATION_STATUSES,
  PROVISIONING_STEP_STATUSES,
  provisioningErrorSchema,
  provisioningStepSchema,
  provisioningOperationSchema,
  createProvisioningOperationModel,
};
