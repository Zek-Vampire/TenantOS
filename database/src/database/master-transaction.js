'use strict';

function createMasterTransactionRunner({
  masterConnection,
} = {}) {
  if (
    !masterConnection ||
    typeof masterConnection.getClient !== 'function'
  ) {
    throw new TypeError(
      'A valid master database connection is required'
    );
  }

  async function run(work) {
    if (typeof work !== 'function') {
      throw new TypeError(
        'A transaction callback is required'
      );
    }

    if (
      masterConnection.readyState !== 1 ||
      !masterConnection.db
    ) {
      throw new Error(
        'Master database connection is unavailable'
      );
    }

    const client = masterConnection.getClient();

    const hello = await masterConnection.db
      .admin()
      .command({ hello: 1 });

    if (
      (!hello.setName && hello.msg !== 'isdbgrid') ||
      hello.logicalSessionTimeoutMinutes == null
    ) {
      const error = new Error(
        'Transaction-capable MongoDB deployment required'
      );

      error.code = 'TRANSACTIONS_REQUIRED';

      throw error;
    }

    const session = client.startSession();

    try {
      return await session.withTransaction(
        () => work({
          client,
          masterDb: masterConnection.db,
          session,
        }),
        {
          readPreference: 'primary',
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );
    } finally {
      await session.endSession();
    }
  }

  return { run };
}

module.exports = {
  createMasterTransactionRunner,
};
