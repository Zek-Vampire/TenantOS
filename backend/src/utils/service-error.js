'use strict';

/**
 * ServiceError - standardized business-layer error.
 *
 * Extends JavaScript's native Error. Designed for use by Node.js
 * business services (independent of Express). Carries a machine-readable
 * error code, an HTTP status code for transport-layer mapping, and a strict
 * separation between internal diagnostics and the public message.
 *
 * Contract:
 * - `message` is a diagnostic for logs and developers. It may describe an
 *   internal reason, so it is NEVER sent to a client.
 * - `publicMessage` is the only text a client may see. It must be supplied
 *   explicitly, and it must be a non-empty string.
 * - `cause` keeps the original error. It is never serialized.
 * - `getPublicMessage()` returns the public message, or `null` when none was
 *   supplied or the supplied value is blank or not a string.
 * - `toJSON()` never includes internal text: when no public message exists it
 *   uses a fixed sentence chosen by status code.
 *
 * Suggested integration error categories (not pre-existing contracts):
 *
 *   - INVALID_TENANT_SLUG            -> 400
 *   - TENANT_NOT_FOUND               -> 404
 *   - TENANT_INACTIVE                -> 403
 *   - INVALID_TENANT_RECORD          -> 500
 *   - TENANT_REPOSITORY_FAILURE      -> 503
 */

// Fixed sentence for an error that has no usable public message.
const fallbackPublicMessage = (statusCode) =>
  Number.isInteger(statusCode) && statusCode >= 500 ? 'Internal server error' : 'Request failed';

// Marks a real instance. A plain object that borrows this prototype is not a
// ServiceError and must not be trusted with codes or public messages.
const SERVICE_ERROR_BRAND = Symbol.for('tenantos.ServiceError');

class ServiceError extends Error {
  constructor({ code, message, statusCode = 500, cause = undefined, publicMessage = undefined }) {
    // `message` stays internal. It falls back to the code so a log line always
    // has some text; that text is still not public.
    const internalMessage =
      typeof message === 'string' && message.trim() ? message : String(code || 'ServiceError');

    super(internalMessage);

    this.name = 'ServiceError';
    this.code = code;
    this.statusCode = statusCode;
    this.internalMessage = internalMessage;

    // Only an explicit, non-blank string may be shown to a client. A number, an
    // object, an empty string or a missing value becomes null.
    this.publicMessage = typeof publicMessage === 'string' && publicMessage.trim() ? publicMessage : null;

    this.cause = cause;

    // Non-enumerable, so it never appears in JSON or in a copied object.
    Object.defineProperty(this, SERVICE_ERROR_BRAND, { value: true });

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  /**
   * Returns the message safe for client consumption.
   *
   * @returns {string|null} the explicit public message, or null when none is usable
   */
  getPublicMessage() {
    return this.publicMessage;
  }

  /**
   * True only when an explicit, non-blank public message exists.
   *
   * @returns {boolean}
   */
  hasPublicMessage() {
    return this.publicMessage !== null;
  }

  /**
   * Plain-object representation suitable for API error bodies. It never
   * contains internal text, the cause, or a stack.
   */
  toJSON() {
    return {
      success: false,
      error: {
        code: this.code,
        message: this.publicMessage !== null ? this.publicMessage : fallbackPublicMessage(this.statusCode),
      },
    };
  }
}

module.exports = { ServiceError, SERVICE_ERROR_BRAND, fallbackPublicMessage };
