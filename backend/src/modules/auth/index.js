'use strict';

const { createAuthService } = require('./auth.service');
const { createPasswordService } = require('./password');
const { createTokenService } = require('./access');
const { createRefreshService } = require('./refresh');
const { validateAuthConfig } = require('../../config/runtime');
const { failure } = require('./errors');

function composeAuth(storage, config) {
  if (!config || !storage) throw failure('CONFIGURATION_ERROR');
  try {
    // Direct createServices callers must satisfy the same validation as startup.
    const validated = validateAuthConfig(config);
    return createAuthService({
      ...storage,
      passwordService: createPasswordService(),
      tokenService: createTokenService(validated),
      refreshService: createRefreshService(validated),
    });
  } catch (cause) {
    throw failure('CONFIGURATION_ERROR', cause);
  }
}

module.exports = { composeAuth };
