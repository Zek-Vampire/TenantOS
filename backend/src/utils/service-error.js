'use strict';

/**
 * ServiceError - standardized business-layer error.
 *
 * Extends JavaScript's native Error. Designed for use by Node.js
 * business services (independent of Express). Carries a machine-readable
 * error code, an HTTP status code for transport-layer mapping, and a clean
 * separation between public messages (safe to expose to clients) and
 * internal causes (never exposed).
 *
 * Error.message is always set to the public-safe message, so any transport
 * layer that reads err.message directly (such as Godson's centralized error
 * middleware) will not leak internal details. The original error is
 * preserved only as the internal `cause`.
 *
 * Suggested integration error categories (not pre-existing contracts):
 *
 *   - INVALID_TENANT_SLUG            -> 400
 *   - TENANT_NOT_FOUND               -> 404
 *   - TENANT_INACTIVE                -> 403
 *   - INVALID_TENANT_RECORD          -> 500
 *   - TENANT_REPOSITORY_FAILURE      -> 503
 *
 * Example integration with Godson's centralized error handler:
 *
 *   const { ServiceError } = require('../utils/service-error');
 *
 *   app.use((err, req, res, next) => {
 *     if (err instanceof ServiceError) {
 *       // Always use getPublicMessage() to avoid leaking internal details.
 *       // Do not rely on err.message alone; while this service sets it to
 *       // the public-safe message, other error sources may not.
 *       return res.status(err.statusCode).json({
 *         success: false,
 *         error: {
 *           code: err.code,
 *           message: err.getPublicMessage(),
 *         },
 *       });
 *     }
 *     ...
 *   });
 */
class ServiceError extends Error {
  constructor({ code, message, statusCode = 500, cause = undefined, publicMessage = undefined }) {
    // Error.message is always the safe public message so any consumer
    // reading err.message directly (e.g. Express error middleware) does
    // not leak internal details.
    const safeMessage = publicMessage !== undefined ? publicMessage : message;
    super(safeMessage);
    this.name = 'ServiceError';
    this.code = code;
    this.statusCode = statusCode;
    this.publicMessage = safeMessage;
    this.cause = cause;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  /**
   * Returns the message safe for client consumption. Internal cause
   * details (including database credentials and connection strings) are
   * never exposed here.
   */
  getPublicMessage() {
    return this.publicMessage;
  }

  /**
   * Plain-object representation suitable for API error bodies matching
   * the project's error response convention. Uses the public-safe message.
   */
  toJSON() {
    return {
      success: false,
      error: {
        code: this.code,
        message: this.getPublicMessage(),
      },
    };
  }
}

module.exports = { ServiceError };
