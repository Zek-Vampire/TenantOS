
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  connectMasterDatabase,
  closeMasterDatabase,
} = require('../../src/database/master-connection');

function createDeferred() {
  let resolve;
  let reject;

  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return {
    promise,
    resolve,
    reject,
  };
}

test('concurrent master shutdown calls share one close operation', async () => {
  const originalCreateConnection = mongoose.createConnection;
  const closeDeferred = createDeferred();

  let closeCalls = 0;

  const fakeConnection = {
    readyState: 1,

    close() {
      closeCalls += 1;
      return closeDeferred.promise;
    },
  };

  mongoose.createConnection = () => ({
    asPromise: async () => fakeConnection,
  });

  try {
    const connection = await connectMasterDatabase({
      uri: 'mongodb://127.0.0.1:27017',
      dbName: 'master_shutdown_test',
    });

    assert.strictEqual(connection, fakeConnection);

    const firstShutdown = closeMasterDatabase();
    const secondShutdown = closeMasterDatabase();

    await Promise.resolve();

    assert.equal(
      closeCalls,
      1,
      'The connection should only be closed once'
    );

    closeDeferred.resolve();

    await Promise.all([
      firstShutdown,
      secondShutdown,
    ]);

    assert.equal(closeCalls, 1);
  } finally {
    mongoose.createConnection = originalCreateConnection;

    closeDeferred.resolve();

    await closeMasterDatabase();
  }
});
test('does not retry failed master cleanup and preserves the failure', async () => {
  const masterModulePath = require.resolve(
    '../../src/database/master-connection'
  );

  // Preserve the original module so the fresh test instance
  // cannot leak its shutdown state into other tests.
  const originalMasterModule = require.cache[masterModulePath];

  // Load a fresh module instance for this test.
  delete require.cache[masterModulePath];

  const {
    connectMasterDatabase: connect,
    closeMasterDatabase: close,
  } = require(masterModulePath);

  const originalCreateConnection = mongoose.createConnection;

  let closeCalls = 0;

  const fakeConnection = {
    readyState: 1,

    async close() {
      closeCalls += 1;
      throw new Error(
        'Sensitive MongoDB connection details: mongodb://user:secret@host'
      );
    },
  };

  mongoose.createConnection = () => ({
    asPromise: async () => fakeConnection,
  });

  try {
    const connection = await connect({
      uri: 'mongodb://127.0.0.1:27017',
      dbName: 'master_failure_test',
    });

    assert.strictEqual(connection, fakeConnection);

    const firstShutdown = close();
    const secondShutdown = close();

    assert.strictEqual(
      firstShutdown,
      secondShutdown,
      'Repeated shutdown calls must share the same promise'
    );

    await assert.rejects(
      firstShutdown,
      (error) => {
        assert.equal(
          error.message,
          'Master database connection cleanup failed'
        );

        assert.equal(
          error.message.includes('secret'),
          false
        );

        return true;
      }
    );

    assert.equal(closeCalls, 1);
    assert.equal(fakeConnection.readyState, 1);

    // A later call must return the original failed promise.
    assert.strictEqual(
      close(),
      firstShutdown
    );

    await assert.rejects(
      close(),
      /Master database connection cleanup failed/
    );

    assert.equal(
      closeCalls,
      1,
      'A failed master connection close must never be retried'
    );

    await assert.rejects(
      connect({
        uri: 'mongodb://127.0.0.1:27017',
        dbName: 'master_failure_test',
      }),
      /Master database is shutting down/
    );
  } finally {
    mongoose.createConnection = originalCreateConnection;

    if (originalMasterModule) {
      require.cache[masterModulePath] = originalMasterModule;
    } else {
      delete require.cache[masterModulePath];
    }
  }
});
