'use strict';

const mongoose = require('mongoose');

const {
  PROVISIONING_OPERATION_TYPES,
} = require('./provisioning-operation.model');

const PROVISIONING_IDEMPOTENCY_STATES = [
  'reserved',
  'active',
  'terminal',
];

const provisioningIdempotencySchema = new mongoose.Schema(
  {
    idempotencyKey: {
      type: String,
      required: true,
      immutable: true,
      match: /^\S{1,256}$/u,
    },

    requestFingerprint: {
      type: String,
      required: true,
      immutable: true,
      match: /^[a-f0-9]{64}$/u,
    },

    operationId: {
      type: String,
      required: true,
      immutable: true,
      match: /^\S{1,256}$/u,
    },

    type: {
      type: String,
      enum: PROVISIONING_OPERATION_TYPES,
      required: true,
      immutable: true,
    },

    state: {
      type: String,
      enum: PROVISIONING_IDEMPOTENCY_STATES,
      default: 'reserved',
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    strict: true,
  }
);

provisioningIdempotencySchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    name: 'provisioning_reservation_key_unique',
  }
);

provisioningIdempotencySchema.index(
  { operationId: 1 },
  {
    unique: true,
    name: 'provisioning_reservation_operation_unique',
  }
);

function createProvisioningIdempotencyModel(connection) {
  if (
    !connection ||
    typeof connection.model !== 'function' ||
    !connection.models
  ) {
    throw new TypeError(
      'A valid master database connection is required'
    );
  }

  if (connection.models.ProvisioningIdempotency) {
    return connection.models.ProvisioningIdempotency;
  }

  return connection.model(
    'ProvisioningIdempotency',
    provisioningIdempotencySchema
  );
}

module.exports = {
  PROVISIONING_IDEMPOTENCY_STATES,
  provisioningIdempotencySchema,
  createProvisioningIdempotencyModel,
};
