'use strict';

const { ServiceError } = require('../../utils/service-error');

function failure(reason, cause, diagnostic = reason) {
  const [statusCode, publicMessage] = {
    RECOVERY_INVALID: [400, 'Recovery request is invalid or expired'],
    DELIVERY_FAILED: [503, 'Sign in again'],
    CAPACITY_EXCEEDED: [503, 'Authentication unavailable'],
    CONFIGURATION_ERROR: [500, 'Authentication unavailable'],
    REPOSITORY_FAILURE: [503, 'Authentication unavailable'],
    USER_INACTIVE: [403, 'Access denied'],
    USER_EXISTS: [409, 'Registration unavailable'],
  }[reason] || [401, 'Authentication required'];
  return new ServiceError({
    code: 'AUTH_' + reason, message: diagnostic, statusCode, publicMessage, cause,
  });
}

function requireMethods(object, names) {
  for (const name of names) {
    if (object == null) throw failure('CONFIGURATION_ERROR', undefined, 'Missing dependency for ' + name);
    if (typeof object?.[name] !== 'function') {
      throw failure('CONFIGURATION_ERROR', undefined, 'Missing method ' + name);
    }
  }
}

const validId = value => typeof value === 'string' && /^\S{1,256}$/u.test(value);
module.exports = { failure, requireMethods, validId };
