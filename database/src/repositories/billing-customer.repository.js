'use strict';

const mongoose = require('mongoose');

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function canonicalTenantId(value) {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{24}$/u.test(value)
  ) {
    fail('INVALID_BILLING_INPUT');
  }

  return new mongoose.Types.ObjectId(value);
}

function validateCustomerId(value) {
  if (
    typeof value !== 'string' ||
    value.length > 255 ||
    !/^cus_[A-Za-z0-9]+$/u.test(value)
  ) {
    fail('INVALID_BILLING_INPUT');
  }
}

function createBillingCustomerRepository({
  BillingCustomer,
  livemode,
} = {}) {
  if (
    !BillingCustomer ||
    !BillingCustomer.collection ||
    typeof livemode !== 'boolean'
  ) {
    throw new TypeError(
      'BillingCustomer model and trusted Stripe mode are required'
    );
  }

  const collection = BillingCustomer.collection;

  function project(row) {
    if (!row) return null;

    if (row.livemode !== livemode) {
      fail('BILLING_CUSTOMER_CONFLICT');
    }

    validateCustomerId(row.customerId);

    const id = String(row.tenantId);

    canonicalTenantId(id);

    return {
      tenantId: id,
      customerId: row.customerId,
      livemode: row.livemode,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async function findByTenantId({ tenantId } = {}) {
    return project(
      await collection.findOne({
        tenantId: canonicalTenantId(tenantId),
      })
    );
  }

  async function findByStripeCustomerId({
    customerId,
  } = {}) {
    validateCustomerId(customerId);

    return project(
      await collection.findOne({ customerId })
    );
  }

  async function createOrGet(input = {}) {
    const { tenantId, customerId } = input;

    if (input.livemode !== livemode) {
      fail('BILLING_CUSTOMER_CONFLICT');
    }

    const normalizedTenantId =
      canonicalTenantId(tenantId);

    validateCustomerId(customerId);

    try {
      const created = await BillingCustomer.create({
        tenantId: normalizedTenantId,
        customerId,
        livemode,
      });

      return {
        record: project(created),
        created: true,
      };
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }
    }

    // A duplicate-key error is successful only when both
    // sides of the ownership mapping are identical.
    const [byTenant, byCustomer] = await Promise.all([
      findByTenantId({ tenantId }),
      findByStripeCustomerId({ customerId }),
    ]);

    if (
      !byTenant ||
      !byCustomer ||
      byTenant.customerId !== customerId ||
      byCustomer.tenantId !== tenantId
    ) {
      fail('BILLING_CUSTOMER_CONFLICT');
    }

    return {
      record: byTenant,
      created: false,
    };
  }

  return {
    findByTenantId,
    findByStripeCustomerId,
    createOrGet,
  };
}

module.exports = {
  createBillingCustomerRepository,
};
