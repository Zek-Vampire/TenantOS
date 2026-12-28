'use strict';

const { randomBytes } = require('node:crypto');
const { failure } = require('./errors');

const parameters = Object.freeze({ memoryCost: 65536, timeCost: 3, parallelism: 1 });
const validPassword = value => typeof value === 'string' && value.length >= 8 && value.length <= 128 &&
  /\S/u.test(value) && value.isWellFormed();

function createPasswordService() {
  const argon2 = require('argon2');
  async function hash(password) {
    if (!validPassword(password)) throw failure('INVALID_CREDENTIALS');
    try {
      return await argon2.hash(password, {
        type: argon2.argon2id, ...parameters,
      });
    } catch (cause) {
      throw failure('CONFIGURATION_ERROR', cause);
    }
  }

  // Use a fresh random dummy salt on misses. Bound work factors before native verification.
  async function verify(password, encoded) {
    if (!validPassword(password)) return false;
    if (typeof encoded !== 'string' ||
        !/^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/.test(encoded)) {
      await hash(randomBytes(32).toString('hex'));
      return false;
    }
    try {
      return await argon2.verify(encoded, password);
    } catch {
      return false;
    }
  }
  return { hash, verify };
}

module.exports = { createPasswordService, validPassword, parameters };
