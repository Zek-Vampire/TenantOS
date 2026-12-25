'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { validateTestUri, TestUriError } = require('./test-uri');

const VALID_URI = 'mongodb://127.0.0.1:27017/tenantos_test_session';

test('validateTestUri rejects missing URI', () => {
  assert.throws(() => validateTestUri(undefined), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI is required but was not set',
  });
});

test('validateTestUri rejects empty URI', () => {
  assert.throws(() => validateTestUri(''), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI is required but was not set',
  });
});

test('validateTestUri rejects whitespace-only URI', () => {
  assert.throws(() => validateTestUri('   '), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI is required but was not set',
  });
});

test('validateTestUri rejects invalid scheme', () => {
  assert.throws(() => validateTestUri('redis://127.0.0.1:6379/tenantos_test_db'), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI must use mongodb:// or mongodb+srv:// scheme',
  });
});

test('validateTestUri rejects http scheme', () => {
  assert.throws(() => validateTestUri('http://127.0.0.1:27017/tenantos_test_db'), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI must use mongodb:// or mongodb+srv:// scheme',
  });
});

test('validateTestUri rejects remote hostname', () => {
  assert.throws(() => validateTestUri('mongodb://remotehost.example.com:27017/tenantos_test_db'), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI host must be localhost (127.0.0.1, localhost, or ::1)',
  });
});

test('validateTestUri rejects public IP hostname', () => {
  assert.throws(() => validateTestUri('mongodb://10.0.0.1:27017/tenantos_test_db'), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI host must be localhost (127.0.0.1, localhost, or ::1)',
  });
});

test('validateTestUri rejects MongoDB SRV scheme', () => {
  assert.throws(() => validateTestUri('mongodb+srv://cluster.example.com/tenantos_test_db'), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI must not use mongodb+srv:// (Atlas SRV) scheme',
  });
});

test('validateTestUri rejects missing database name', () => {
  assert.throws(() => validateTestUri('mongodb://127.0.0.1:27017/'), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI is missing a database name',
  });
});

test('validateTestUri rejects database name without required prefix', () => {
  assert.throws(() => validateTestUri('mongodb://127.0.0.1:27017/production_db'), {
    name: 'TestUriError',
    message: "TENANTOS_TEST_MONGODB_URI database name must start with prefix 'tenantos_test_'",
  });
});

test('validateTestUri rejects malformed URI', () => {
  assert.throws(() => validateTestUri('not-a-uri'), {
    name: 'TestUriError',
    message: 'TENANTOS_TEST_MONGODB_URI is malformed',
  });
});

test('validateTestUri accepts valid localhost URI', () => {
  const result = validateTestUri(VALID_URI);
  assert.equal(result.databaseName, 'tenantos_test_session');
  assert.equal(result.host, '127.0.0.1');
  assert.equal(result.protocol, 'mongodb:');
});

test('validateTestUri accepts valid localhost named URI', () => {
  const result = validateTestUri('mongodb://localhost:27017/tenantos_test_tenant');
  assert.equal(result.databaseName, 'tenantos_test_tenant');
  assert.equal(result.host, 'localhost');
  assert.equal(result.protocol, 'mongodb:');
});

test('validateTestUri accepts valid IPv6 loopback URI', () => {
  const result = validateTestUri('mongodb://[::1]:27017/tenantos_test_ipv6');
  assert.equal(result.databaseName, 'tenantos_test_ipv6');
  assert.equal(result.host, '::1');
  assert.equal(result.protocol, 'mongodb:');
});

test('validateTestUri accepts URI with credentials (does not include them in config)', () => {
  const result = validateTestUri('mongodb://user:pass@127.0.0.1:27017/tenantos_test_cred');
  assert.equal(result.databaseName, 'tenantos_test_cred');
  assert.equal(result.host, '127.0.0.1');
  // The returned config must not contain credentials or connection string details.
  const resultText = JSON.stringify(result);
  assert.equal(resultText.includes('pass'), false);
  assert.equal(resultText.includes('user'), false);
  assert.equal(resultText.includes('27017'), false);
  assert.equal(resultText.includes('mongodb://'), false);
});

test('validateTestUri does not expose full connection string in returned config', () => {
  const result = validateTestUri(VALID_URI);
  const resultText = JSON.stringify(result);
  assert.equal(resultText.includes('27017'), false);
  assert.equal(resultText.includes('/tenantos_test_session'), false);
});
