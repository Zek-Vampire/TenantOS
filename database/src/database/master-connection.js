'use strict';

const mongoose = require('mongoose');

let masterConnection = null;
let connectionPromise = null;
let closePromise = null;
let isClosing = false;

async function connectMasterDatabase({ uri, dbName }) {
  if (isClosing) {
    throw new Error('Master database is shutting down');
  }

  if (typeof uri !== 'string' || !uri.trim()) {
    throw new Error('MongoDB connection URI is required');
  }

  if (typeof dbName !== 'string' || !dbName.trim()) {
    throw new Error('Master database name is required');
  }

  if (masterConnection?.readyState === 1) {
    return masterConnection;
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = mongoose
    .createConnection(uri, {
      dbName,
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: 10,
    })
    .asPromise()
    .then((connection) => {
      masterConnection = connection;
      return connection;
    })
    .catch((error) => {
      masterConnection = null;
      throw error;
    })
    .finally(() => {
      connectionPromise = null;
    });

  return connectionPromise;
}

function getMasterConnection() {
  if (isClosing) {
    throw new Error('Master database is shutting down');
  }

  if (!masterConnection || masterConnection.readyState !== 1) {
    throw new Error('Master database is not connected');
  }

  return masterConnection;
}

function createSafeCleanupError(error) {
  const safeError = new Error(
    'Master database connection cleanup failed'
  );

  safeError.name =
    typeof error?.name === 'string' ? error.name : 'Error';

  if (
    error &&
    (typeof error.code === 'string' ||
      typeof error.code === 'number')
  ) {
    safeError.code = error.code;
  }

  return safeError;
}

function closeMasterDatabase() {
  if (closePromise) {
    return closePromise;
  }

  isClosing = true;

  closePromise = (async () => {
    if (connectionPromise) {
      await connectionPromise.catch(() => {});
    }

    if (masterConnection) {
      const connection = masterConnection;

      try {
        await connection.close();
        masterConnection = null;
      } catch (error) {
        // Preserve the connection reference and failed close promise.
        // A later shutdown call must not retry this cleanup.
        throw createSafeCleanupError(error);
      }
    }
  })();

  return closePromise;
}

module.exports = {
  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,
};