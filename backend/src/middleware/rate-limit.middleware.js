'use strict';

const { rateLimit } = require('express-rate-limit');
const config = require('../config/env');

const RATE_LIMIT_ERROR_CODE = 'TOO_MANY_REQUESTS';
const RATE_LIMIT_ERROR_MESSAGE = 'Too many requests, please try again later';

// Same error envelope as every other API error. The text is the same for every
// route, every tenant hostname and every account, so a 429 never proves that a
// tenant or an account exists.
const rateLimitErrorBody = () => ({
  success: false,
  error: {
    code: RATE_LIMIT_ERROR_CODE,
    message: RATE_LIMIT_ERROR_MESSAGE,
  },
});

/**
 * Builds one reusable rate limiter with its own memory store and its own limit.
 * Standard draft-8 headers are sent; legacy X-RateLimit-* headers are disabled.
 *
 * @param {{ windowMs: number, limit: number }} options
 * @returns {Function} Express middleware
 */
function createRateLimiter({ windowMs, limit } = {}) {
  if (!Number.isInteger(windowMs) || windowMs <= 0) {
    throw new RangeError('windowMs must be a positive integer');
  }

  if (!Number.isInteger(limit) || limit <= 0) {
    throw new RangeError('limit must be a positive integer');
  }

  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    statusCode: 429,
    message: rateLimitErrorBody,
  });
}

// Named limiter instances. Each one is created once per process and keeps its
// own counters.
//
// How to attach a limiter to a new route:
// - Mount the route limiter exactly once, at the router mount:
//     router.use(rateLimiters.tenant);
//   Do not also mount it on individual routes of the same router.
// - The global limiter in app.js always runs first. A route limiter is an
//   additional, stricter ceiling, not a replacement for the global limiter.
// - auth is reserved for /api/v1/auth (planned, not implemented yet).
// - sensitiveWrite is reserved for future write endpoints (POST/PUT/PATCH/DELETE).
const rateLimiters = Object.freeze({
  global: createRateLimiter({
    windowMs: config.rateLimit.global.windowMs,
    limit: config.rateLimit.global.max,
  }),
  auth: createRateLimiter({
    windowMs: config.rateLimit.auth.windowMs,
    limit: config.rateLimit.auth.max,
  }),
  tenant: createRateLimiter({
    windowMs: config.rateLimit.tenant.windowMs,
    limit: config.rateLimit.tenant.max,
  }),
  sensitiveWrite: createRateLimiter({
    windowMs: config.rateLimit.sensitiveWrite.windowMs,
    limit: config.rateLimit.sensitiveWrite.max,
  }),
});

module.exports = {
  createRateLimiter,
  rateLimiters,
  rateLimitErrorBody,
  RATE_LIMIT_ERROR_CODE,
  RATE_LIMIT_ERROR_MESSAGE,
};
