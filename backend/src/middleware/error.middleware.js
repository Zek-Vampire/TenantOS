'use strict';

const config = require('../config/env');
const { redact } = require('../utils/log-redaction');
const { ServiceError, SERVICE_ERROR_BRAND } = require('../utils/service-error');
const { TenantHostnameError, TENANT_HOSTNAME_ERROR_BRAND } = require('../utils/tenant-hostname');
const { VALIDATION_ERROR_CODE } = require('../validators/validation');

// Fixed messages for errors this application did not raise on purpose. They are
// constants, so internal text (paths, connection strings, driver codes) cannot
// reach a client.
const SAFE_STATUS_MESSAGES = Object.freeze({
  400: 'Request failed',
  401: 'Authentication required',
  403: 'Forbidden',
  404: 'Not found',
  405: 'Method not allowed',
  408: 'Request timeout',
  409: 'Conflict',
  413: 'Request body is too large',
  415: 'Unsupported media type',
  422: 'Request cannot be processed',
  429: 'Too many requests, please try again later',
});

const SAFE_MESSAGE = 'Request failed';
const INTERNAL_MESSAGE = 'Internal server error';
const INVALID_JSON_MESSAGE = 'Request body contains invalid JSON';
const INVALID_JSON_CODE = 'INVALID_JSON';
const INTERNAL_ERROR_CODE = 'INTERNAL_ERROR';
const FALLBACK_ERROR_CODE = 'ERROR';

const isObject = (value) => value !== null && typeof value === 'object';

// Reads a client-error range status. Anything else is a 500.
const readStatus = (err) => {
  if (!isObject(err)) {
    return 500;
  }

  for (const value of [err.status, err.statusCode]) {
    if (Number.isInteger(value) && value >= 400 && value <= 599) {
      return value;
    }
  }

  return 500;
};

const isBadJson = (err) => isObject(err) && err.type === 'entity.parse.failed';

// Only errors this application raises on purpose may choose their own code and
// message. A plain object or a system error is not trusted just because it has
// a `code` property, and an object with a borrowed prototype is not trusted
// either: it must also carry the non-enumerable brand set by the constructor.
const isGenuineError = (err, ErrorClass, brand) =>
  err instanceof ErrorClass && isObject(err) && err[brand] === true;

const isTrustedError = (err) =>
  isGenuineError(err, ServiceError, SERVICE_ERROR_BRAND) ||
  isGenuineError(err, TenantHostnameError, TENANT_HOSTNAME_ERROR_BRAND);

const trustedCode = (err) => {
  const code = isObject(err) ? err.code : undefined;
  return typeof code === 'string' && code.trim() ? code : null;
};

// ServiceError keeps private diagnostics in `internalMessage` and `cause` and
// exposes public text only through getPublicMessage(). TenantHostnameError is
// always built with a fixed public sentence.
//
// A ServiceError's public response text comes only from getPublicMessage().
// A blank or invalid public message is treated as "no public message" and the
// caller uses a fixed fallback.
const trustedMessage = (err) => {
  if (err instanceof ServiceError) {
    let message = null;

    try {
      message = err.getPublicMessage();
    } catch {
      message = null;
    }

    return typeof message === 'string' && message.trim() ? message : null;
  }

  const message = isObject(err) ? err.message : null;
  return typeof message === 'string' && message.trim() ? message : null;
};

const resolveCode = (err, statusCode) => {
  if (isTrustedError(err)) {
    const code = trustedCode(err);
    if (code) {
      return code;
    }
  }

  if (isBadJson(err)) {
    return INVALID_JSON_CODE;
  }

  return statusCode >= 500 ? INTERNAL_ERROR_CODE : FALLBACK_ERROR_CODE;
};

const resolveMessage = (err, statusCode) => {
  if (isBadJson(err)) {
    return INVALID_JSON_MESSAGE;
  }

  if (isTrustedError(err)) {
    const message = trustedMessage(err);
    if (message) {
      return message;
    }

    // A trusted error without usable public text gets a fixed fallback in every
    // environment. Its internal message is never sent to a client.
    return statusCode >= 500 ? INTERNAL_MESSAGE : SAFE_STATUS_MESSAGES[statusCode] || SAFE_MESSAGE;
  }

  if (statusCode >= 500) {
    if (config.isDevelopment) {
      const message = isObject(err) && typeof err.message === 'string' && err.message.trim()
        ? err.message
        : INTERNAL_MESSAGE;
      // Development keeps debugging detail, but credentials, URIs, paths and
      // other sensitive values must be redacted before reaching a client.
      return redact(message);
    }

    return INTERNAL_MESSAGE;
  }

  return SAFE_STATUS_MESSAGES[statusCode] || SAFE_MESSAGE;
};

// Logs keep the private diagnostic for a genuine ServiceError. The value is
// always passed through redact() before it reaches the logger.
const logMessage = (err) => {
  if (isGenuineError(err, ServiceError, SERVICE_ERROR_BRAND)) {
    const internalMessage = err.internalMessage;
    if (typeof internalMessage === 'string' && internalMessage.trim()) {
      return internalMessage;
    }
  }

  return isObject(err) && typeof err.message === 'string' && err.message.trim()
    ? err.message
    : 'no message';
};

// Express 5 forwards errors from sync and async handlers here (4 arguments).
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const statusCode = readStatus(err);

  // Only 5xx errors are unexpected. Log them, but never log request bodies or config.
  // The text is redacted first: a driver error can carry a connection string,
  // credentials or an absolute path, and logs outlive the request.
  if (statusCode >= 500) {
    console.error(`[error] ${req.method} ${redact(req.originalUrl)} -`, redact(logMessage(err)));
  }

  const response = {
    success: false,
    error: {
      code: resolveCode(err, statusCode),
      message: resolveMessage(err, statusCode),
    },
  };

  // Stack traces help local debugging, so they are development-only.
  // Validation failures never include a stack in any environment.
  if (
    config.isDevelopment &&
    isObject(err) &&
    err.stack &&
    response.error.code !== VALIDATION_ERROR_CODE
  ) {
    response.error.stack = err.stack;
  }

  res.status(statusCode).json(response);
};

module.exports = errorHandler;
