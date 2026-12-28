'use strict';

const mongoose = require('mongoose');

const {
  validateTestUri,
  TEST_DATABASE_PREFIX,
  TestUriError,
} = require('./test-uri');

const {
  createTenantConnectionManager,
} = require('../../src/database/tenant-connection-manager');

const {
  createMasterDatabaseProvider,
} = require('../../src/database/master-database-provider');

const {
  createTenantDatabaseProvider,
} = require('../../src/database/tenant-database-provider');

const {
  createTenantAuthModelRegistry,
} = require('../../src/models/tenant-auth-model-registry');

const {
  createSessionModel,
} = require('../../src/models/session.model');

const {
  createTenantModel,
} = require('../../src/models/tenant.model');

// Bounded timeout for all test database operations.
const SERVER_SELECTION_TIMEOUT_MS = 5000;

let testUri = null;
let testDatabaseName = null;
let mongooseConnection = null;
let tenantConnectionManager = null;
let masterProvider = null;
let tenantDatabaseProvider = null;
let cleanupCompleted = false;
let cleanupError = null;

// Track opened tenant connections for cleanup.
const openedTenantConnections = new Set();

function getTestUri() {
  if (!testUri) {
    const rawUri = process.env.TENANTOS_TEST_MONGODB_URI;
    if (!rawUri || typeof rawUri !== 'string' || rawUri.trim() === '') {
      throw new TestUriError(
        'TENANTOS_TEST_MONGODB_URI is required but was not set'
      );
    }
    // Validate without exposing the full URI in the returned config.
    const validation = validateTestUri(rawUri);
    testUri = rawUri.trim();
    testDatabaseName = validation.databaseName;
  }
  return testUri;
}

function getTestDatabaseName() {
  if (!testDatabaseName) {
    getTestUri(); // populates testDatabaseName
  }
  return testDatabaseName;
}

async function setupTestDatabase() {
  const uri = getTestUri();

  // Connect to the master database using Mongoose directly.
  await mongoose.connect(uri, {
    dbName: testDatabaseName,
    serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
    maxPoolSize: 5,
    autoIndex: false,
  });
  mongooseConnection = mongoose.connection;

  masterProvider = createMasterDatabaseProvider({ masterConnection: mongooseConnection });

  tenantConnectionManager = createTenantConnectionManager({
    uri,
    maxCachedConnections: 10,
    maxPoolSize: 5,
  });

  const modelRegistry = createTenantAuthModelRegistry();
  tenantDatabaseProvider = createTenantDatabaseProvider({
    connectionManager: tenantConnectionManager,
    modelRegistry,
  });

  cleanupCompleted = false;
  cleanupError = null;

  return {
    databaseName: testDatabaseName,
    mongooseConnection,
    masterProvider,
    tenantConnectionManager,
    tenantDatabaseProvider,
  };
}

async function teardownTestDatabase() {
  if (cleanupCompleted) {
    return;
  }

  const errors = [];

  // Close all tenant connections first.
  if (tenantConnectionManager) {
    try {
      await tenantConnectionManager.closeAllTenantConnections();
    } catch (error) {
      cleanupError = error;
      errors.push(error.message);
    }
  }

  // Close the master connection.
  if (mongooseConnection) {
    try {
      await mongooseConnection.close();
    } catch (error) {
      cleanupError = error;
      errors.push(error.message);
    }
  }

  cleanupCompleted = true;

  if (errors.length > 0) {
    // Report cleanup failures without exposing connection strings.
    throw new Error(
      `Test database cleanup failed: ${errors.join('; ')}`
    );
  }
}

function isCleanupComplete() {
  return cleanupCompleted;
}

function getCleanupError() {
  return cleanupError;
}

module.exports = {
  setupTestDatabase,
  teardownTestDatabase,
  isCleanupComplete,
  getCleanupError,
  getTestUri,
  getTestDatabaseName,
  TEST_DATABASE_PREFIX,
};
