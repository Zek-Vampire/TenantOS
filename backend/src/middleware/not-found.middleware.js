'use strict';

const { redact } = require('../utils/log-redaction');

// The request path is echoed in the message to help a caller spot a typo. It is
// cut short and it never includes the query string, because a query string can
// carry a token or a password.
const MAX_REFLECTED_PATH_LENGTH = 200;

const safePath = (req) => {
  const raw =
    typeof req.originalUrl === 'string' && req.originalUrl.length > 0
      ? req.originalUrl
      : typeof req.url === 'string' && req.url.length > 0
        ? req.url
        : '/';

  const pathname = raw.split('?')[0].split('#')[0] || '/';

  const limited =
    pathname.length > MAX_REFLECTED_PATH_LENGTH
      ? `${pathname.slice(0, MAX_REFLECTED_PATH_LENGTH)}...`
      : pathname;

  return redact(limited);
};

// Runs after all routes. Turns an unmatched request into a structured 404.
// The body keeps its documented shape: success, error.code, error.message.
const notFound = (req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${safePath(req)} not found`,
    },
  });
};

module.exports = notFound;
module.exports.MAX_REFLECTED_PATH_LENGTH = MAX_REFLECTED_PATH_LENGTH;
