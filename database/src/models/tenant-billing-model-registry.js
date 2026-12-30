'use strict';

const {
  createTenantModelRegistry,
} = require('./tenant-model-registry');

const schemas = require('./tenant-billing-schemas');

const billingModelDefinitions = Object.freeze([
  {
    name: 'BillingAccountState',
    schema: schemas.billingAccountStateSchema,
  },
  {
    name: 'Subscription',
    schema: schemas.subscriptionSchema,
  },
  {
    name: 'SubscriptionPeriod',
    schema: schemas.subscriptionPeriodSchema,
  },
  {
    name: 'UsageRecord',
    schema: schemas.usageRecordSchema,
  },
  {
    name: 'UsageBatch',
    schema: schemas.usageBatchSchema,
  },
  {
    name: 'WebhookEvent',
    schema: schemas.webhookEventSchema,
  },
  {
    name: 'Invoice',
    schema: schemas.invoiceSchema,
  },
  {
    name: 'Payment',
    schema: schemas.paymentSchema,
  },
].map(Object.freeze));

function createTenantBillingModelRegistry() {
  const registry = createTenantModelRegistry({
    modelDefinitions: billingModelDefinitions,
  });

  function getModels(connection) {
    if (
      !connection ||
      typeof connection.model !== 'function' ||
      !connection.models
    ) {
      throw new TypeError(
        'A valid tenant database connection is required'
      );
    }

    for (const definition of billingModelDefinitions) {
      const existing = connection.models[definition.name];

      if (
        existing &&
        existing.schema !== definition.schema
      ) {
        throw new Error(
          'Billing model schema mismatch: ' + definition.name
        );
      }
    }

    return registry.getModels(connection);
  }

  return { getModels };
}

module.exports = {
  billingModelDefinitions,
  createTenantBillingModelRegistry,
};
