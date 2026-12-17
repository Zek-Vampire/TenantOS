
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,
  createMasterDatabaseProvider,
  createTenantConnectionManager,
  createTenantDatabaseProvider,
  createTenantModelRegistry,
} = require('../../src');

const TEST_URI = process.env.TENANTOS_TEST_MONGODB_URI;
const TEST_ENABLED = TEST_URI === 'mongodb://127.0.0.1:27018';

const MASTER_DB = 'tenantos_integration_test';

const tenantA = {
  slug: 'integration-a',
  name: 'Integration Tenant A',
  status: 'active',
  _internal: {
    database: 'tenantos_it_alpha',
  },
};

const tenantB = {
  slug: 'integration-b',
  name: 'Integration Tenant B',
  status: 'active',
  _internal: {
    database: 'tenantos_it_beta',
  },
};

const recordSchema = new mongoose.Schema(
  {
    value: {
      type: String,
      required: true,
    },
  },
  {
    versionKey: false,
  }
);

test(
  'real MongoDB integration: master repositories, tenant isolation and lifecycle',
  {
    skip: TEST_ENABLED
      ? false
      : 'Set TENANTOS_TEST_MONGODB_URI to the dedicated local test MongoDB URI',
  },
  async () => {
    let masterConnection;
    let tenantProvider;
    const tenantConnections = [];

    try {
      await connectMasterDatabase({
        uri: TEST_URI,
        dbName: MASTER_DB,
      });

      masterConnection = getMasterConnection();

      // Ensure this dedicated test database starts clean.
      await masterConnection.dropDatabase();

      const masterProvider = createMasterDatabaseProvider({
        masterConnection,
      });

      // Insert real tenant records.
      await masterProvider.Tenant.create([
        tenantA,
        tenantB,
      ]);

      // Retrieve tenants through the real repository.
      const storedTenantA =
        await masterProvider.tenantRepository.findBySlug(
          tenantA.slug
        );

      const storedTenantB =
        await masterProvider.tenantRepository.findBySlug(
          tenantB.slug
        );

      // MongoDB generates the tenant IDs.
      assert.ok(storedTenantA.id);
      assert.ok(storedTenantB.id);

      assert.equal(storedTenantA.slug, tenantA.slug);
      assert.equal(storedTenantA.status, 'active');

      assert.equal(
        storedTenantA._internal.database,
        tenantA._internal.database
      );

      assert.equal(storedTenantB.slug, tenantB.slug);

      // Insert and retrieve a real branding record.
      await masterProvider.TenantBranding.create({
        tenantId: storedTenantA.id,
        branding: {
          displayName: 'Integration A',
          primaryColor: '#112233',
          secondaryColor: '#445566',
          logoUrl: 'https://example.test/logo.svg',
          supportEmail: 'integration@example.test',
        },
      });

      const branding =
        await masterProvider.tenantBrandingRepository.findByTenantId(
          storedTenantA.id
        );

      assert.equal(branding.tenantId, storedTenantA.id);
      assert.equal(
        branding.branding.displayName,
        'Integration A'
      );

      // Create the real tenant connection architecture.
      const connectionManager = createTenantConnectionManager({
        uri: TEST_URI,
        maxCachedConnections: 2,
        maxPoolSize: 5,
      });

      const modelRegistry = createTenantModelRegistry({
        modelDefinitions: [
          {
            name: 'IntegrationRecord',
            schema: recordSchema,
          },
        ],
      });

      tenantProvider = createTenantDatabaseProvider({
        connectionManager,
        modelRegistry,
      });

      // Connect tenant A and capture its connection immediately.
      const modelsA = await tenantProvider.getTenantModels(
        storedTenantA
      );

      const connectionA = modelsA.IntegrationRecord.db;
      tenantConnections.push(connectionA);

      // Connect tenant B and capture its connection immediately.
      const modelsB = await tenantProvider.getTenantModels(
        storedTenantB
      );

      const connectionB = modelsB.IntegrationRecord.db;
      tenantConnections.push(connectionB);

      // Verify that tenants have independent connections.
      assert.notStrictEqual(connectionA, connectionB);

      assert.equal(
        connectionA.name,
        tenantA._internal.database
      );

      assert.equal(
        connectionB.name,
        tenantB._internal.database
      );

      // Write different records to each tenant database.
      await modelsA.IntegrationRecord.create({
        value: 'Private data for tenant A',
      });

      await modelsB.IntegrationRecord.create({
        value: 'Private data for tenant B',
      });

      // Read each tenant's own data.
      const recordA =
        await modelsA.IntegrationRecord.findOne().lean();

      const recordB =
        await modelsB.IntegrationRecord.findOne().lean();

      assert.equal(recordA.value, 'Private data for tenant A');
      assert.equal(recordB.value, 'Private data for tenant B');

      // Verify tenant A cannot see tenant B's record.
      const leakedRecord =
        await modelsA.IntegrationRecord.findOne({
          value: 'Private data for tenant B',
        }).lean();

      assert.equal(leakedRecord, null);

      // Verify that cached models and connections are reused.
      const reusedModelsA =
        await tenantProvider.getTenantModels(storedTenantA);

      assert.strictEqual(
        reusedModelsA.IntegrationRecord,
        modelsA.IntegrationRecord
      );

      assert.strictEqual(
        reusedModelsA.IntegrationRecord.db,
        connectionA
      );
    } finally {
      // Drop only the dedicated tenant test databases.
      await Promise.allSettled(
        tenantConnections.map((connection) =>
          connection.dropDatabase()
        )
      );

      // Close tenant connections and clean up the master database.
      try {
        await tenantProvider?.closeAll();
      } finally {
        try {
          if (masterConnection) {
            await masterConnection.dropDatabase();
          }
        } finally {
          await closeMasterDatabase();
        }
      }
    }
  }
);
