'use strict';

const { randomUUID } = require('node:crypto');
const { failure, validId } = require('./errors');

function createTokenService({ secret, issuer, audience, seconds }) {
  const jwt = require('jsonwebtoken');
  const now = () => Math.floor(Date.now() / 1000);

  function sign({ userId, tenantId, sessionId, expiresAt }) {
    if (![userId, tenantId, sessionId].every(validId) || !(expiresAt instanceof Date)) {
      throw failure('SESSION_INVALID');
    }
    const iat = now();
    const expiresIn = Math.min(seconds, Math.floor(expiresAt.getTime() / 1000) - iat);
    if (!(expiresIn > 0)) throw failure('SESSION_INVALID');
    const claims = {
      sub: userId, tenantId, sid: sessionId, jti: randomUUID(),
      iss: issuer, aud: audience, iat, exp: iat + expiresIn,
    };
    try {
      return { accessToken: jwt.sign(claims, secret, { algorithm: 'HS256' }),
        tokenType: 'Bearer', expiresIn };
    } catch (cause) {
      throw failure('CONFIGURATION_ERROR', cause);
    }
  }

  function verify(token) {
    try {
      if (typeof token !== 'string' || token.length > 8192) throw failure('TOKEN_INVALID');
      const { header, payload: claims } = jwt.verify(token, secret, {
        algorithms: ['HS256'], issuer, audience, complete: true,
      });
      // This issuer emits exactly alg and typ. Reject unsupported header extensions.
      if (header.alg !== 'HS256' || header.typ !== 'JWT' || Object.keys(header).length !== 2) {
        throw failure('TOKEN_INVALID');
      }
      const { sub, tenantId, sid, jti, iat, exp, iss, aud } = claims;
      if (Object.keys(claims).length !== 8 || ![sub, tenantId, sid, jti].every(validId) ||
          iss !== issuer || aud !== audience || !Number.isSafeInteger(iat) || iat < 0 ||
          !Number.isSafeInteger(exp) || iat > now() || exp <= now() || exp <= iat ||
          exp - iat > seconds) throw failure('TOKEN_INVALID');
      return Object.freeze(claims);
    } catch {
      throw failure('TOKEN_INVALID');
    }
  }
  return { sign, verify };
}

module.exports = { createTokenService };
