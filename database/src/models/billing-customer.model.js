'use strict';

const mongoose = require('mongoose');

const STRIPE_CUSTOMER_ID_PATTERN =
  /^cus_[A-Za-z0-9_]+$/u;

const billingCustomerSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      immutable: true,
    },

    customerId: {
      type: String,
      required: true,
      immutable: true,
      maxlength: 255,
      match: STRIPE_CUSTOMER_ID_PATTERN,
    },

    livemode: {
      type: Boolean,
      required: true,
      immutable: true,
    },
  },
  {
    collection: 'billingcustomers',
    timestamps: true,
    versionKey: false,
    strict: 'throw',
    autoIndex: false,
    autoCreate: false,
  }
);

// One customer per tenant within the configured billing namespace.
billingCustomerSchema.index(
  { tenantId: 1 },
  {
    unique: true,
    name: 'billing_customer_tenant_unique',
  }
);

// A Stripe customer cannot belong to multiple tenants.
billingCustomerSchema.index(
  { customerId: 1 },
  {
    unique: true,
    name: 'billing_customer_stripe_id_unique',
  }
);

function createBillingCustomerModel(masterConnection) {
  if (
    !masterConnection ||
    typeof masterConnection.model !== 'function' ||
    !masterConnection.models
  ) {
    throw new TypeError(
      'A valid master database connection is required'
    );
  }

  const existing = masterConnection.models.BillingCustomer;

  if (existing) {
    if (existing.schema !== billingCustomerSchema) {
      throw new Error('BillingCustomer model schema mismatch');
    }

    return existing;
  }

  return masterConnection.model(
    'BillingCustomer',
    billingCustomerSchema
  );
}

module.exports = {
  STRIPE_CUSTOMER_ID_PATTERN,
  billingCustomerSchema,
  createBillingCustomerModel,
};
