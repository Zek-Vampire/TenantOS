
'use strict';

const mongoose = require('mongoose');

let masterConnection = null;
let connectionPromise = null;
let closePromise = null;

async function connectMasterDatabase({ uri, dbName }) {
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
  if (!masterConnection || masterConnection.readyState !== 1) {
    throw new Error('Master database is not connected');
  }

  return masterConnection;
}

async function closeMasterDatabase() {
  if (closePromise) {
    return closePromise;
  }

  closePromise = (async () => {
    if (connectionPromise) {
      await connectionPromise.catch(() => {});
    }

    if (masterConnection) {
      const connection = masterConnection;
      masterConnection = null;
      await connection.close();
    }
  })();

  try {
    await closePromise;
  } finally {
    closePromise = null;
  }
}

module.exports = {
  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,
};
