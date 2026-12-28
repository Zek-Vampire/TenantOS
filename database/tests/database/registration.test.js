'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  withRegistration,
  REGISTRATION_DISABLED_CODE,
} = require('../../src/database/registration');

test('rejects registration with the expected configuration error', async () => {
  await assert.rejects(
    withRegistration(),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.match(error.message, /registration is disabled/i);
      return true;
    }
  );
});

test('does not execute the registration callback', async () => {
  let callbackExecuted = false;

  const write = async () => {
    callbackExecuted = true;
  };

  await assert.rejects(
    withRegistration(
      {
        tenantId: 'tenant-1',
      },
      write
    ),
    {
      code: REGISTRATION_DISABLED_CODE,
    }
  );

  assert.equal(callbackExecuted, false);
});

test('does not perform identity or membership writes', async () => {
  const calls = {
    identityCreate: 0,
    membershipCreate: 0,
  };

  const write = async () => {
    calls.identityCreate += 1;
    calls.membershipCreate += 1;
  };

  await assert.rejects(
    withRegistration(
      { tenantId: 'tenant-1' },
      write
    ),
    {
      code: REGISTRATION_DISABLED_CODE,
    }
  );

  assert.deepEqual(calls, {
    identityCreate: 0,
    membershipCreate: 0,
  });
});

test('exports the expected registration error code', () => {
  assert.equal(
    REGISTRATION_DISABLED_CODE,
    'AUTH_CONFIGURATION_ERROR'
  );
});
