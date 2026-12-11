'use strict';

const config = require('../config/env');

// Express 5 forwards errors from sync and async handlers here (4 arguments).
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const statusCode =
    Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
      ? err.status
      : Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode <= 599
        ? err.statusCode
        : 500;

  // Only 5xx errors are unexpected. Log them, but never log request bodies or config.
  if (statusCode >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl} -`, err.message);
  }

  const isBadJson = err.type === 'entity.parse.failed';

  const response = {
    success: false,
    error: {
      code: err.code || (isBadJson ? 'INVALID_JSON' : statusCode === 500 ? 'INTERNAL_ERROR' : 'ERROR'),
      message:
        statusCode === 500 && config.isProduction
          ? 'Internal server error'
          : isBadJson
            ? 'Request body contains invalid JSON'
            : err.message || 'Request failed',
    },
  };

  // Stack traces help local debugging, so they are development-only.
  if (config.isDevelopment && err.stack) {
    response.error.stack = err.stack;
  }

  res.status(statusCode).json(response);
};

module.exports = errorHandler;
