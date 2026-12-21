
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  userSchema,
} = require('../../src/models/user.model');

const {
  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,
  createMasterDatabaseProvider,
  createTenantConnectionManager,
  createTenantDatabaseProvider,
  createTenantModelRegistry,
  createUserRepository,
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

      // Build indexes before testing database assignment uniqueness.
      await masterProvider.Tenant.init();

      // Insert real tenant records.
      await masterProvider.Tenant.create([
        tenantA,
        tenantB,
      ]);

      // Reject inserting a second tenant assigned to tenant A's database.
      await assert.rejects(
        () =>
          masterProvider.Tenant.create({
            slug: 'integration-duplicate',
            name: 'Integration Duplicate',
            status: 'active',
            _internal: {
              database: tenantA._internal.database,
            },
          }),
        (error) => error.code === 11000
      );

      // Reject a padded database name that normalizes to tenant A's database.
      await assert.rejects(
        () =>
          masterProvider.Tenant.create({
            slug: 'integration-padded-duplicate',
            name: 'Integration Padded Duplicate',
            status: 'active',
            _internal: {
              database: ` ${tenantA._internal.database} `,
            },
          }),
        (error) => error.code === 11000
      );

      // Reject updating tenant B to use tenant A's database.
      await assert.rejects(
        () =>
          masterProvider.Tenant.updateOne(
            { slug: tenantB.slug },
            {
              $set: {
                '_internal.database': tenantA._internal.database,
              },
            }
          ),
        (error) => error.code === 11000
      );

      // Reject a padded database name when updating tenant B.
      await assert.rejects(
        () =>
          masterProvider.Tenant.updateOne(
            { slug: tenantB.slug },
            {
              $set: {
                '_internal.database': ` ${tenantA._internal.database} `,
              },
            }
          ),
        (error) => error.code === 11000
      );

      // Verify tenant B's original assignment remains unchanged.
      const unchangedTenantB =
        await masterProvider.Tenant.findOne({
          slug: tenantB.slug,
        })
          .select('+_internal.database')
          .lean();

      assert.equal(
        unchangedTenantB._internal.database,
        tenantB._internal.database
      );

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
          {
            name: 'User',
            schema: userSchema,
          },
        ],
      });

      tenantProvider = createTenantDatabaseProvider({
        connectionManager,
        modelRegistry,
      });

      // Connect tenant A.
      const modelsA = await tenantProvider.getTenantModels(
        storedTenantA
      );

      const connectionA = modelsA.IntegrationRecord.db;
      tenantConnections.push(connectionA);

      // Connect tenant B.
      const modelsB = await tenantProvider.getTenantModels(
        storedTenantB
      );

      const connectionB = modelsB.IntegrationRecord.db;
      tenantConnections.push(connectionB);

      // Verify that each tenant has independent models and connections.
      assert.ok(modelsA.User);
      assert.ok(modelsB.User);

      assert.notStrictEqual(
        modelsA.User,
        modelsB.User
      );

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

      // Create the same email address independently in both tenants.
      const sharedEmail = 'shared@example.test';

      await modelsA.User.create({
        email: sharedEmail,
        name: 'Tenant A User',
        passwordHash: 'tenant-a-password-hash',
        status: 'active',
      });

      await modelsB.User.create({
        email: sharedEmail,
        name: 'Tenant B User',
        passwordHash: 'tenant-b-password-hash',
        status: 'active',
      });

      // Create repositories bound to their trusted tenant IDs.
      const userRepositoryA = createUserRepository({
        User: modelsA.User,
        tenantId: storedTenantA.id,
      });

      const userRepositoryB = createUserRepository({
        User: modelsB.User,
        tenantId: storedTenantB.id,
      });

      // Verify each tenant retrieves its own user.
      const userA = await userRepositoryA.findByEmail({
        tenantId: storedTenantA.id,
        email: sharedEmail,
      });

      const userB = await userRepositoryB.findByEmail({
        tenantId: storedTenantB.id,
        email: sharedEmail,
      });

      assert.equal(userA.name, 'Tenant A User');
      assert.equal(userB.name, 'Tenant B User');

      assert.equal(
        userA.passwordHash,
        'tenant-a-password-hash'
      );

      assert.equal(
        userB.passwordHash,
        'tenant-b-password-hash'
      );

      // Verify normal queries do not expose passwordHash.
      const normalUserQuery =
        await modelsA.User.findOne({
          email: sharedEmail,
        }).lean();

      assert.ok(normalUserQuery);
      assert.equal(
        Object.hasOwn(normalUserQuery, 'passwordHash'),
        false
      );

      // Verify the identity lookup excludes passwordHash.
      const identityUser = await userRepositoryA.findById({
        tenantId: storedTenantA.id,
        userId: userA.id,
      });

      assert.ok(identityUser);
      assert.equal(identityUser.name, 'Tenant A User');

      assert.equal(
        Object.hasOwn(identityUser, 'passwordHash'),
        false
      );

      // Verify the repository rejects a different tenant ID.
      await assert.rejects(
        () =>
          userRepositoryA.findByEmail({
            tenantId: storedTenantB.id,
            email: sharedEmail,
          }),
        /Tenant scope mismatch/
      );

      // Verify that cached models and connections are reused.
      const reusedModelsA =
        await tenantProvider.getTenantModels(storedTenantA);

      assert.strictEqual(
        reusedModelsA.IntegrationRecord,
        modelsA.IntegrationRecord
      );

      assert.strictEqual(
        reusedModelsA.User,
        modelsA.User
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
