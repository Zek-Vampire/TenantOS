'use strict';

const mongoose = require('mongoose');

const {
  createTenantAuthModelRegistry,
} = require('../models/tenant-auth-model-registry');

const {
  createTenantBillingModelRegistry,
} = require('../models/tenant-billing-model-registry');

const {
  createCompositeTenantModelRegistry,
} = require('../models/composite-tenant-model-registry');

const {
  createMasterBillingPersistenceProvider,
} = require('./master-billing-persistence-provider');

const {
  createBillingAccountRepository,
} = require('../repositories/billing-account.repository');

const {
  createUsageRepository,
} = require('../repositories/usage.repository');

const ACCOUNT_METHODS = Object.freeze([
  'account',
  'reserve',
  'commit',
  'received',
  'periodAt',
]);

const USAGE_METHODS = Object.freeze([
  'record',
  'usage',
  'claim',
  'complete',
  'reject',
]);

const REQUIRED_BILLING_MODELS = Object.freeze([
  'BillingAccountState',
  'Subscription',
  'SubscriptionPeriod',
  'UsageRecord',
  'UsageBatch',
  'WebhookEvent',
  'Invoice',
  'Payment',
]);

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function validateTenantId(tenantId) {
  if (
    typeof tenantId !== 'string' ||
    !/^[a-f0-9]{24}$/u.test(tenantId)
  ) {
    fail('INVALID_BILLING_INPUT');
  }
}

function createBillingTenantModelRegistry({
  existingRegistry,
} = {}) {
  return createCompositeTenantModelRegistry({
    registries: [
      existingRegistry ??
        createTenantAuthModelRegistry(),

      createTenantBillingModelRegistry(),
    ],
  });
}

// M1 supplies trusted runtime configuration.
// Billing remains opt-in.
function createBillingPersistence({
  masterConnection,
  livemode,
  webhookPolicy,
  maxClockSkewMs,
} = {}) {
  if (
    !Number.isSafeInteger(maxClockSkewMs) ||
    maxClockSkewMs < 1 ||
    maxClockSkewMs > 30000
  ) {
    throw new TypeError(
      'An explicit usage clock-skew policy is required'
    );
  }

  const persistence =
    createMasterBillingPersistenceProvider({
      masterConnection,
      livemode,
      policy: webhookPolicy,
    });

  return Object.freeze({
    ...persistence,
    livemode,
    maxClockSkewMs,
  });
}

// Preserve the agreed M2 factory signature.
function createBillingStore({
  masterConnection,
  master,
  provider,
} = {}) {
  if (
    !masterConnection ||
    typeof master?.tenantRepository?.findById !== 'function' ||
    !master?.Tenant?.collection ||
    typeof provider?.getTenantModels !== 'function'
  ) {
    throw new TypeError(
      'Valid master and tenant database providers are required'
    );
  }

  const persistence =
    master.billingPersistence;

  if (
    !persistence ||
    typeof persistence.livemode !== 'boolean' ||
    typeof persistence.initializeIndexes !== 'function' ||
    !persistence.billingCustomerRepository ||
    !persistence.webhookIdempotencyRepository ||
    persistence.models?.BillingCustomer?.db !== masterConnection ||
    persistence.models?.WebhookIdempotency?.db !== masterConnection ||
    master.Tenant.db !== masterConnection
  ) {
    throw new TypeError(
      'Trusted master billing persistence is required'
    );
  }

  const {
    livemode,
    maxClockSkewMs,
    billingCustomerRepository,
    webhookIdempotencyRepository,
  } = persistence;

  let discoveryCursor = null;
  let discoveryPromise = null;

  async function resolveActiveTenant(tenantId) {
    validateTenantId(tenantId);

    const tenant =
      await master.tenantRepository.findById({
        tenantId,
      });

    if (
      !tenant ||
      String(tenant.id ?? tenant._id) !== tenantId ||
      tenant.status !== 'active'
    ) {
      fail('TENANT_NOT_ACTIVE');
    }

    const databaseName =
      tenant._internal?.database;

    if (
      typeof databaseName !== 'string' ||
      !databaseName.trim() ||
      databaseName !== databaseName.trim() ||
      databaseName === masterConnection.name
    ) {
      fail('INVALID_TENANT_RECORD');
    }

    return tenant;
  }

  async function resolveModels(tenant) {
    const models =
      await provider.getTenantModels(tenant);

    const databaseName =
      tenant._internal.database;

    let connection = null;

    for (const name of REQUIRED_BILLING_MODELS) {
      const model = models?.[name];

      if (
        !model?.collection ||
        model.db?.name !== databaseName
      ) {
        fail('TENANT_SCOPE_VIOLATION');
      }

      if (connection && connection !== model.db) {
        fail('TENANT_SCOPE_VIOLATION');
      }

      connection = model.db;
    }

    if (connection === masterConnection) {
      fail('TENANT_SCOPE_VIOLATION');
    }

    return models;
  }

  async function forTenant(input = {}) {
    const { tenantId } = input;

    validateTenantId(tenantId);

    await persistence.initializeIndexes();

    const tenant =
      await resolveActiveTenant(tenantId);

    const models =
      await resolveModels(tenant);

    const boundDatabase =
      tenant._internal.database;

    const accountRepository =
      createBillingAccountRepository({
        ...models,
        tenantId,
        livemode,
        billingCustomerRepository,
        webhookIdempotencyRepository,
      });

    const usageRepository =
      createUsageRepository({
        ...models,
        tenantId,
        accountRepository,
        maxClockSkewMs,
      });

    function bind(repository, method) {
      return async function (args = {}) {
        if (args.tenantId !== tenantId) {
          fail('TENANT_SCOPE_VIOLATION');
        }

        // Revalidate the tenant rather than relying solely
        // on an earlier store creation or cached status.
        const current =
          await resolveActiveTenant(tenantId);

        if (
          current._internal.database !== boundDatabase
        ) {
          fail('TENANT_SCOPE_VIOLATION');
        }

        return repository[method](args);
      };
    }

    const repository = { tenantId };

    for (const method of ACCOUNT_METHODS) {
      repository[method] =
        bind(accountRepository, method);
    }

    for (const method of USAGE_METHODS) {
      repository[method] =
        bind(usageRepository, method);
    }

    return Object.freeze(repository);
  }

  async function tenantForCustomer({
    customerId,
  } = {}) {
    await persistence.initializeIndexes();

    const mapping =
      await billingCustomerRepository
        .findByStripeCustomerId({
          customerId,
        });

    return mapping?.tenantId ?? null;
  }

  async function discoverDueTenants({
    now,
    limit,
  }) {
    await persistence.initializeIndexes();

    const due = [];

    // Bounded cyclic enumeration. Usage records remain
    // authoritative; no separate due hint can orphan work.
    const filter = {
      status: 'active',

      '_internal.database': {
        $type: 'string',
      },
    };

    if (discoveryCursor) {
      filter._id = {
        $gt: discoveryCursor,
      };
    }

    const scanLimit = Math.min(
      Math.max(limit * 5, 100),
      500
    );

    const candidates =
      await master.Tenant.collection.find(
        filter,
        {
          projection: {
            _id: 1,
          },
        }
      )
        .sort({ _id: 1 })
        .limit(scanLimit)
        .toArray();

    let inspected = 0;

    for (const candidate of candidates) {
      inspected++;

      discoveryCursor = candidate._id;

      const tenantId = String(candidate._id);

      try {
        const tenant =
          await resolveActiveTenant(tenantId);

        const models =
          await resolveModels(tenant);

        const scope =
          new mongoose.Types.ObjectId(tenantId);

        const serverNow = {
          $toLong: '$$NOW',
        };

        const [unassigned, batch] =
          await Promise.all([
            models.UsageRecord.collection.findOne({
              tenantId: scope,
              metric: 'api_requests',
              batchId: null,
            }),

            models.UsageBatch.collection.findOne({
              tenantId: scope,
              metric: 'api_requests',

              $expr: {
                $or: [
                  {
                    $in: [
                      '$status',
                      ['building', 'ready'],
                    ],
                  },

                  {
                    $and: [
                      {
                        $eq: [
                          '$status',
                          'retrying',
                        ],
                      },

                      {
                        $ne: [
                          '$nextRetryAt',
                          null,
                        ],
                      },

                      {
                        $lte: [
                          '$nextRetryAt',
                          serverNow,
                        ],
                      },
                    ],
                  },

                  {
                    $and: [
                      {
                        $eq: [
                          '$status',
                          'leased',
                        ],
                      },

                      {
                        $lte: [
                          '$leaseUntil',
                          serverNow,
                        ],
                      },
                    ],
                  },
                ],
              },
            }),
          ]);

        if (unassigned || batch) {
          due.push(tenantId);
        }
      } catch (error) {
        if (
          error?.code !== 'TENANT_NOT_ACTIVE'
        ) {
          // Surface a tenant-specific outage to M2's
          // scheduler rather than silently hiding work.
          due.push(tenantId);
        }
      }

      if (due.length >= limit) {
        break;
      }
    }

    // Continue beyond the last inspected tenant on
    // the next scheduler cycle, wrapping at the end.
    if (
      inspected === candidates.length &&
      candidates.length < scanLimit
    ) {
      discoveryCursor = null;
    }

    return due;
  }

  async function dueTenants(input = {}) {
    if (
      !Number.isSafeInteger(input.now) ||
      input.now <= 0 ||
      !Number.isSafeInteger(input.limit) ||
      input.limit < 1 ||
      input.limit > 100
    ) {
      fail('INVALID_BILLING_INPUT');
    }

    // Serialize discovery cycles within this store.
    while (discoveryPromise) {
      await discoveryPromise;
    }

    discoveryPromise =
      discoverDueTenants(input);

    try {
      return await discoveryPromise;
    } finally {
      discoveryPromise = null;
    }
  }

  return Object.freeze({
    forTenant,
    dueTenants,
    tenantForCustomer,
  });
}

module.exports = {
  createBillingStore,
  createBillingPersistence,
  createBillingTenantModelRegistry,
  ACCOUNT_METHODS,
  USAGE_METHODS,
};
