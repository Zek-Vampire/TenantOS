
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const database = require('../../src');

const expectedExports = [
  'connectMasterDatabase',
  'getMasterConnection',
  'closeMasterDatabase',
  'createMasterDatabaseProvider',
  'createTenantConnectionManager',
  'createTenantDatabaseProvider',
  'createTenantModel',
  'createTenantBrandingModel',
  'createUserModel',
  'createTenantModelRegistry',
  'createTenantRepository',
  'createTenantBrandingRepository',
  'createUserRepository',
];

test('exports every public database function', () => {
  for (const exportName of expectedExports) {
    assert.equal(
      typeof database[exportName],
      'function',
      `${exportName} must be exported as a function`
    );
  }
});

test('exports exactly the expected public API', () => {
  assert.deepEqual(
    Object.keys(database).sort(),
    [...expectedExports].sort()
  );
});
