'use strict';

const { ServiceError } = require('../../utils/service-error');

function failure(reason, cause) {
  const [statusCode, publicMessage] = {
    CONFIGURATION_ERROR: [500, 'Authentication unavailable'],
    REPOSITORY_FAILURE: [503, 'Authentication unavailable'],
    USER_INACTIVE: [403, 'Access denied'],
    USER_EXISTS: [409, 'Registration unavailable'],
  }[reason] || [401, 'Authentication required'];
  return new ServiceError({
    code: 'AUTH_' + reason, message: reason, statusCode, publicMessage, cause,
  });
}

function requireMethods(object, names) {
  for (const name of names) {
    if (typeof object?.[name] !== 'function') {
      throw failure('CONFIGURATION_ERROR', new Error('Missing ' + name));
    }
  }
}

const validId = value => typeof value === 'string' && /^\S{1,256}$/u.test(value);
module.exports = { failure, requireMethods, validId };
