'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createPasswordService, validPassword, parameters } = require('../src/modules/auth/password');

function makeService() {
  return createPasswordService();
}

// --- validPassword (sync) ---------------------------------------------------

test('password: validPassword accepts valid passwords', () => {
  assert.equal(validPassword('correct horse battery staple'), true);
  assert.equal(validPassword('a'.repeat(8)), true);
  assert.equal(validPassword('a'.repeat(128)), true);
});

test('password: validPassword rejects non-strings', () => {
  for (const value of [null, undefined, 42, true, {}, [], Symbol('x')]) {
    assert.equal(validPassword(value), false);
  }
});

test('password: validPassword rejects empty password', () => {
  assert.equal(validPassword(''), false);
});

test('password: validPassword rejects passwords shorter than 8 chars', () => {
  assert.equal(validPassword('short'), false);
  assert.equal(validPassword('a'.repeat(7)), false);
});

test('password: validPassword rejects passwords longer than 128 chars', () => {
  assert.equal(validPassword('a'.repeat(129)), false);
});

test('password: validPassword rejects whitespace-only passwords', () => {
  assert.equal(validPassword('   '), false);
  assert.equal(validPassword('\t\n'), false);
});

test('password: validPassword rejects non-well-formed strings', () => {
  // Strings with lone surrogates are not well-formed in Node.js
  assert.equal(validPassword('\ud800'), false);
});

// --- hash -------------------------------------------------------------------

test('password: hash returns a string', async () => {
  const { hash } = makeService();
  const result = await hash('correct horse battery staple');
  assert.equal(typeof result, 'string');
  assert.equal(result.length > 0, true);
});

test('password: hash output does not equal the original password', async () => {
  const { hash } = makeService();
  const password = 'correct horse battery staple';
  const hashResult = await hash(password);
  assert.notEqual(hashResult, password);
  assert.equal(hashResult.includes(password), false);
});

test('password: same password twice produces different hashes (random salt)', async () => {
  const { hash } = makeService();
  const password = 'correct horse battery staple';
  const first = await hash(password);
  const second = await hash(password);
  assert.notEqual(first, second);
  assert.equal(first.length, second.length);
});

test('password: hash output matches argon2id format', async () => {
  const { hash } = makeService();
  const result = await hash('correct horse battery staple');
  // Format: $argon2id$v=19$m=65536,t=3,p=1$<salt>$<hash>
  const argon2idPattern = /^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;
  assert.equal(argon2idPattern.test(result), true, `hash does not match argon2id format: ${result}`);
});

test('password: hash rejects invalid password input', async () => {
  const { hash } = makeService();
  for (const password of [null, undefined, 42, true, '', 'short', '   ']) {
    await assert.rejects(async () => {
      await hash(password);
    });
  }
});

// --- verify ----------------------------------------------------------------

test('password: verify returns true for correct password', async () => {
  const { hash, verify } = makeService();
  const password = 'correct horse battery staple';
  const encoded = await hash(password);
  const result = await verify(password, encoded);
  assert.equal(result, true);
});

test('password: verify returns false for incorrect password', async () => {
  const { hash, verify } = makeService();
  const encoded = await hash('correct horse battery staple');
  const result = await verify('wrong password', encoded);
  assert.equal(result, false);
});

test('password: verify returns false for malformed hash', async () => {
  const { verify } = makeService();
  for (const encoded of [
    '',
    'not-a-hash',
    '$argon2id$v=19$m=65536,t=3,p=1$',
    '$argon2id$v=19$m=65536,t=3,p=1$',
    '$argon2i$v=19$m=65536,t=3,p=1$abcdefghijklmnopqrstuv$abcdefghijklmnopqrstuvwxyzabcdefghijkl',
    '$argon2id$v=13$m=65536,t=3,p=1$abcdefghijklmnopqrstuv$abcdefghijklmnopqrstuvwxyzabcdefghijkl',
    'not-encoded-at-all',
  ]) {
    const result = await verify('password123', encoded);
    assert.equal(result, false, `expected false for encoded: ${encoded}`);
  }
});

test('password: verify returns false for non-string encoded', async () => {
  const { verify } = makeService();
  for (const encoded of [null, undefined, 42, true, {}, [], Symbol('x')]) {
    const result = await verify('password123', encoded);
    assert.equal(result, false, `expected false for encoded type ${typeof encoded}`);
  }
});

test('password: verify rejects invalid password without touching hash', async () => {
  const { hash, verify } = makeService();
  const encoded = await hash('correct horse battery staple');
  // Invalid passwords return false without calling argon2.verify
  for (const password of [null, undefined, 42, true, '', 'short', '   ']) {
    const result = await verify(password, encoded);
    assert.equal(result, false, `expected false for password: ${JSON.stringify(password)}`);
  }
});

test('password: verify does not leak original password through errors', async () => {
  const { hash, verify } = makeService();
  const secretPassword = 'super-secret-password-value-12345';
  const encoded = await hash(secretPassword);

  // Verify wrong password - should return false, not throw with details
  const result = await verify('wrong-guess-password', encoded);
  assert.equal(result, false);

  // Even if verify throws internally (e.g., corrupted hash), it returns false not throws
  const malformedResult = await verify('anything', '$argon2id$v=19$m=65536,t=3,p=1$bad$$');
  assert.equal(malformedResult, false);
});

test('password: verify handles hash with wrong parameters gracefully', async () => {
  const { verify } = makeService();
  // Argon2i instead of argon2id - should fail verification, not throw
  const wrongTypeHash = '$argon2i$v=19$m=65536,t=3,p=1$abcdefghijklmnopqrstuv$abcdefghijklmnopqrstuvwxyzabcdefghijkl';
  const result = await verify('password123', wrongTypeHash);
  assert.equal(result, false);
});

// --- parameters ------------------------------------------------------------

test('password: parameters are frozen and use Argon2id', () => {
  assert.equal(Object.isFrozen(parameters), true);
  assert.equal(parameters.memoryCost, 65536);
  assert.equal(parameters.timeCost, 3);
  assert.equal(parameters.parallelism, 1);
});

test('password: createPasswordService returns object with hash and verify', () => {
  const service = makeService();
  assert.equal(typeof service.hash, 'function');
  assert.equal(typeof service.verify, 'function');
  assert.equal(Object.keys(service).length, 2);
});
