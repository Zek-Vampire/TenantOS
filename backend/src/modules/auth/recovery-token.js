'use strict';

const { createHmac, randomBytes } = require('node:crypto');
const { failure, validId } = require('./errors');

const RESET = 'password-reset';
const VERIFY = 'email-verification';
const validPurpose = purpose => purpose === RESET || purpose === VERIFY;

function createRecoveryTokens({ pepper, resetLifetimeMs, verificationLifetimeMs } = {}) {
  if (!Buffer.isBuffer(pepper) || pepper.length !== 32 ||
      ![resetLifetimeMs, verificationLifetimeMs].every(ms => Number.isSafeInteger(ms) &&
        ms > 0 && Number.isFinite(new Date(Date.now() + ms).getTime()))) {
    throw failure('CONFIGURATION_ERROR');
  }
  const key = Buffer.from(pepper);

  function digest({ tenantId, purpose, token }) {
    if (!validId(tenantId) || !validPurpose(purpose) || typeof token !== 'string' ||
        token.length !== 43 || Buffer.from(token, 'base64url').toString('base64url') !== token) {
      throw failure('RECOVERY_INVALID');
    }
    // Domain separation also prevents reuse as a refresh credential.
    return createHmac('sha256', key)
      .update(JSON.stringify(['tenantos-recovery-v1', tenantId, purpose, token])).digest('hex');
  }

  function issue({ tenantId, purpose }) {
    const token = randomBytes(32).toString('base64url');
    const lifetime = purpose === RESET ? resetLifetimeMs : verificationLifetimeMs;
    return Object.freeze(Object.defineProperties({ expiresAt: new Date(Date.now() + lifetime) }, {
      token: { value: token },
      digest: { value: digest({ tenantId, purpose, token }) },
    }));
  }

  return Object.freeze({ issue, digest });
}

module.exports = { createRecoveryTokens, RESET, VERIFY, validPurpose };
