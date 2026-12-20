'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const config = require('../src/config/env');
const errorHandler = require('../src/middleware/error.middleware');
const { validateBody, VALIDATION_ERROR_CODE } = require('../src/validators/validation');
const {
  ServiceError,
  SERVICE_ERROR_BRAND,
  fallbackPublicMessage,
} = require('../src/utils/service-error');

function renderError(error, { method = 'GET', url = '/test' } = {}) {
  let statusCode;
  let body;
  const originalError = console.error;
  console.error = () => {};

  try {
    errorHandler(
      error,
      { method, originalUrl: url },
      {
        status(code) {
          statusCode = code;
          return this;
        },
        json(payload) {
          body = payload;
          return this;
        },
      },
      () => {}
    );
  } finally {
    console.error = originalError;
  }

  return { statusCode, body, raw: JSON.stringify(body) };
}

test('ServiceError: public message and private diagnostic are separated', () => {
  const cause = new Error('private cause for private_db');
  const error = new ServiceError({
    code: 'AUTH_REPOSITORY_FAILURE',
    message: 'private lookup failed for private_db',
    statusCode: 503,
    publicMessage: 'Authentication unavailable',
    cause,
  });

  assert.ok(error instanceof ServiceError);
  assert.ok(error instanceof Error);
  assert.equal(error.name, 'ServiceError');
  assert.equal(error.code, 'AUTH_REPOSITORY_FAILURE');
  assert.equal(error.statusCode, 503);
  assert.equal(error.message, 'Authentication unavailable');
  assert.equal(error.publicMessage, 'Authentication unavailable');
  assert.equal(error.getPublicMessage(), 'Authentication unavailable');
  assert.equal(error.hasPublicMessage(), true);
  assert.equal(error.internalMessage, 'private lookup failed for private_db');
  assert.equal(error.cause, cause);
});

test('ServiceError: internalMessage, cause, and brand are non-enumerable', () => {
  const cause = new Error('private cause');
  const error = new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: 'private configuration detail',
    statusCode: 500,
    publicMessage: 'Authentication unavailable',
    cause,
  });

  for (const key of ['internalMessage', 'cause']) {
    assert.equal(Object.hasOwn(error, key), true);
    assert.equal(Object.prototype.propertyIsEnumerable.call(error, key), false);
  }

  assert.equal(Object.hasOwn(error, SERVICE_ERROR_BRAND), true);
  assert.equal(Object.prototype.propertyIsEnumerable.call(error, SERVICE_ERROR_BRAND), false);

  const keys = Object.keys(error);
  assert.equal(keys.includes('internalMessage'), false);
  assert.equal(keys.includes('cause'), false);

  const copy = Object.assign({}, error);
  assert.equal(Object.hasOwn(copy, 'internalMessage'), false);
  assert.equal(Object.hasOwn(copy, 'cause'), false);
});

test('ServiceError: the global brand is shared and canonical instances are recognized', () => {
  const sharedBrand = Symbol.for('tenantos.ServiceError');

  assert.equal(SERVICE_ERROR_BRAND, sharedBrand);

  const error = new ServiceError({
    code: 'AUTH_TOKEN_INVALID',
    message: 'private verification detail',
    statusCode: 401,
    publicMessage: 'Authentication required',
  });

  assert.equal(error[sharedBrand], true);
  assert.equal(error[SERVICE_ERROR_BRAND], true);

  class DerivedError extends ServiceError {}

  const derived = new DerivedError({
    code: 'DERIVED_ERROR',
    message: 'private derived detail',
    statusCode: 500,
    publicMessage: 'Derived public message',
  });

  assert.ok(derived instanceof ServiceError);
  assert.ok(derived instanceof Error);
  assert.equal(derived[sharedBrand], true);

  const forged = Object.create(ServiceError.prototype);
  forged.code = 'FORGED';
  forged.statusCode = 500;
  forged.message = 'forged public text';

  assert.equal(forged instanceof ServiceError, true);
  assert.equal(forged[sharedBrand], undefined);
});

test('ServiceError: toJSON serializes only the code and safe message', () => {
  const cause = new Error('private cause mongodb://admin:s3cret@10.1.2.3/private_db');
  const error = new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: 'driver failed mongodb://admin:s3cret@10.1.2.3/private_db',
    statusCode: 500,
    publicMessage: 'Authentication unavailable',
    cause,
  });

  assert.deepEqual(error.toJSON(), {
    success: false,
    error: { code: 'SERVICE_CONFIGURATION_ERROR', message: 'Authentication unavailable' },
  });

  const json = JSON.stringify(error);
  assert.deepEqual(JSON.parse(json), error.toJSON());

  for (const secret of [
    'driver failed',
    'mongodb://',
    's3cret',
    'private cause',
    'private_db',
    'internalMessage',
    'cause',
    'stack',
  ]) {
    assert.equal(json.includes(secret), false, `toJSON leaked: ${secret}`);
  }

  const noPublic = new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: 'private only',
    statusCode: 500,
  });

  assert.equal(noPublic.getPublicMessage(), null);
  assert.equal(noPublic.hasPublicMessage(), false);
  assert.equal(noPublic.message, 'Internal server error');
  assert.equal(noPublic.internalMessage, 'private only');
  assert.deepEqual(noPublic.toJSON(), {
    success: false,
    error: { code: 'SERVICE_CONFIGURATION_ERROR', message: 'Internal server error' },
  });

  assert.equal(fallbackPublicMessage(500), 'Internal server error');
  assert.equal(fallbackPublicMessage(400), 'Request failed');
});

test('ServiceError: blank, non-string, and missing public messages use safe fallbacks', () => {
  for (const publicMessage of ['   ', 42, null, { text: 'private only' }]) {
    const error = new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'private diagnostic',
      statusCode: 500,
      publicMessage,
    });

    assert.equal(error.getPublicMessage(), null);
    assert.equal(error.hasPublicMessage(), false);
    assert.equal(error.message, 'Internal server error');
    assert.equal(error.internalMessage, 'private diagnostic');
    assert.deepEqual(error.toJSON(), {
      success: false,
      error: { code: 'SERVICE_CONFIGURATION_ERROR', message: 'Internal server error' },
    });
  }
});

test('ServiceError: legacy client codes keep their public message compatibility', () => {
  const error = new ServiceError({
    code: 'TENANT_NOT_FOUND',
    message: 'Tenant not found',
    statusCode: 404,
  });

  assert.equal(error.getPublicMessage(), 'Tenant not found');
  assert.equal(error.message, 'Tenant not found');
  assert.equal(error.internalMessage, 'Tenant not found');
  assert.deepEqual(error.toJSON(), {
    success: false,
    error: { code: 'TENANT_NOT_FOUND', message: 'Tenant not found' },
  });
});

test('error middleware: a trusted ServiceError uses the public message and hides diagnostics', () => {
  const cause = new Error('private database cause');
  const error = new ServiceError({
    code: 'AUTH_REPOSITORY_FAILURE',
    message: 'private lookup failed for private_db',
    statusCode: 503,
    publicMessage: 'Authentication unavailable',
    cause,
  });

  const result = renderError(error);

  assert.equal(result.statusCode, 503);
  assert.equal(result.body.success, false);
  assert.equal(result.body.error.code, 'AUTH_REPOSITORY_FAILURE');
  assert.equal(result.body.error.message, 'Authentication unavailable');
  assert.equal(Object.hasOwn(result.body.error, 'stack'), config.isDevelopment);

  for (const secret of [
    'private lookup failed',
    'private_db',
    'private database cause',
    'private database',
    'internalMessage',
    'cause',
  ]) {
    assert.equal(result.raw.includes(secret), false, `response leaked: ${secret}`);
  }
});

test('error middleware: validation errors keep their safe response and never include a stack', () => {
  let captured;
  const req = { body: {} };

  validateBody({ email: { required: true } })(req, {}, (error) => {
    captured = error;
  });

  assert.ok(captured instanceof ServiceError);

  const result = renderError(captured);

  assert.equal(result.statusCode, 400);
  assert.equal(result.body.success, false);
  assert.equal(result.body.error.code, VALIDATION_ERROR_CODE);
  assert.equal(result.body.error.message, '"email" is required');
  assert.equal(Object.hasOwn(result.body.error, 'stack'), false);
  assert.equal(result.raw.includes('Request validation failed'), false);
  assert.equal(result.raw.includes('internalMessage'), false);
});

test('error middleware: unknown errors keep the documented safe behavior', () => {
  const secret = 'mongodb://admin:s3cret-password@10.1.2.3:27017/private_db';

  const clientError = new Error(`lookup failed ${secret}`);
  clientError.status = 400;
  clientError.code = 'E11000';

  const client = renderError(clientError);

  assert.equal(client.statusCode, 400);
  assert.equal(client.body.success, false);
  assert.equal(client.body.error.code, 'ERROR');
  assert.equal(client.body.error.message, 'Request failed');

  if (!config.isDevelopment) {
    assert.equal(client.raw.includes('s3cret-password'), false);
    assert.equal(client.raw.includes('mongodb://'), false);
    assert.equal(client.raw.includes('lookup failed'), false);
    assert.equal(Object.hasOwn(client.body.error, 'stack'), false);
  }

  const serverError = new Error(`lookup failed ${secret}`);

  const server = renderError(serverError);

  assert.equal(server.statusCode, 500);
  assert.equal(server.body.success, false);
  assert.equal(server.body.error.code, 'INTERNAL_ERROR');

  if (config.isDevelopment) {
    // Existing development policy keeps debugging text and stacks.
    assert.equal(Object.hasOwn(server.body.error, 'stack'), true);
  } else {
    assert.equal(server.body.error.message, 'Internal server error');
    assert.equal(server.raw.includes('s3cret-password'), false);
    assert.equal(server.raw.includes('mongodb://'), false);
    assert.equal(server.raw.includes('lookup failed'), false);
    assert.equal(Object.hasOwn(server.body.error, 'stack'), false);
  }
});
