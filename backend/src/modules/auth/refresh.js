'use strict';

const { randomBytes, createHmac } = require('node:crypto');
const { failure } = require('./errors');

function createRefreshService({ pepper, days }) {
  function digest(token) {
    if (typeof token !== 'string' || token.length !== 43 ||
        Buffer.from(token, 'base64url').toString('base64url') !== token) {
      throw failure('SESSION_INVALID');
    }
    return createHmac('sha256', pepper).update(token).digest('hex');
  }
  function generate() {
    const refreshToken = randomBytes(32).toString('base64url');
    return { refreshToken, refreshTokenHash: digest(refreshToken) };
  }
  return { generate, digest, deadline: () => new Date(Date.now() + days * 86400000) };
}

module.exports = { createRefreshService };
