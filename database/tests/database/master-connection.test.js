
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
