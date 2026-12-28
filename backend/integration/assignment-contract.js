'use strict';

// Acceptance gate for the official package. Only creates disposable synthetic records.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const database = require('../../database/src');

test('two active tenants cannot provision the same private database', async () => {
  const uri = process.env.TENANTOS_TEST_MONGODB_URI;
  assert.ok(uri === 'mongodb://127.0.0.1:27018', 'Dedicated local test MongoDB required');
  const dbName = 'assignment_it_' + randomUUID().replaceAll('-', '');
  const connection = await database.connectMasterDatabase({ uri, dbName });
  try {
    assert.equal(connection.name, dbName);
    const { Tenant } = database.createMasterDatabaseProvider({ masterConnection: connection });
    await Tenant.init();
    const results = await Promise.allSettled(['acme', 'globex'].map(slug =>
      Tenant.create({ slug, name: slug, status: 'active', _internal: { database: dbName + '_tenant' } })));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, 'Expected one assignment winner');
    assert.equal(results.find(r => r.status === 'rejected').reason.code, 11000);
    await assert.rejects(Tenant.create({
      slug: 'alias', name: 'Alias', status: 'active', _internal: { database: ' ' + dbName + '_tenant ' },
    }), { code: 11000 });
    assert.equal(await Tenant.countDocuments({ status: 'active', '_internal.database': dbName + '_tenant' }), 1);
  } finally {
    try {
      if (connection.name === dbName) await connection.dropDatabase();
    } finally {
      await database.closeMasterDatabase();
    }
  }
});
