'use strict';

const {
  createBillingCustomerModel,
} = require('../models/billing-customer.model');

const {
  createWebhookIdempotencyModel,
} = require('../models/webhook-idempotency.model');

const {
  createBillingCustomerRepository,
} = require('../repositories/billing-customer.repository');

const {
  createWebhookIdempotencyRepository,
} = require('../repositories/webhook-idempotency.repository');

function createMasterBillingPersistenceProvider({
  masterConnection,
  livemode,
  policy,
} = {}) {
  if (typeof livemode !== 'boolean') {
    throw new TypeError(
      'Explicit trusted Stripe mode is required'
    );
  }

  const BillingCustomer =
    createBillingCustomerModel(masterConnection);

  const WebhookIdempotency =
    createWebhookIdempotencyModel(masterConnection);

  const billingCustomerRepository =
    createBillingCustomerRepository({
      BillingCustomer,
      livemode,
    });

  const webhookIdempotencyRepository =
    createWebhookIdempotencyRepository({
      WebhookIdempotency,
      billingCustomerRepository,
      livemode,
      policy,
    });

  let initializationPromise = null;

  async function initializeIndexes() {
    if (!initializationPromise) {
      initializationPromise = Promise.all([
        BillingCustomer.createIndexes(),
        WebhookIdempotency.createIndexes(),
      ]).catch(error => {
        initializationPromise = null;
        throw error;
      });
    }

    await initializationPromise;
  }

  return {
    models: {
      BillingCustomer,
      WebhookIdempotency,
    },
    billingCustomerRepository,
    webhookIdempotencyRepository,
    initializeIndexes,
  };
}

module.exports = {
  createMasterBillingPersistenceProvider,
};
