'use strict';

// ServiceError is the shared business-layer error contract.
//
// Sanitized instance fields:
// - `message` is the public-safe message.
// - `internalMessage` is the private diagnostic. It is non-enumerable.
// - `cause` is the original error. It is non-enumerable.
// - `publicMessage` is kept for compatibility with existing callers.
// - The brand uses the shared global symbol `tenantos.ServiceError`.
//
// The constructor accepts the shared Member 2 shape:
//   { code, message, statusCode, cause, publicMessage }
// `message` supplies the private diagnostic. `publicMessage` supplies the
// explicit public text. Legacy client codes may use `message` as the public
// text when no explicit `publicMessage` is provided.

const SERVICE_ERROR_BRAND = Symbol.for('tenantos.ServiceError');

// Preserve the original client-error contract for tenant lookup callers.
// Server failures require an explicit public message.
const legacyClientCodes = new Set(['INVALID_TENANT_SLUG', 'TENANT_NOT_FOUND', 'TENANT_INACTIVE']);

function fallbackPublicMessage(statusCode) {
  return statusCode >= 500 ? 'Internal server error' : 'Request failed';
}

class ServiceError extends Error {
  constructor({ code, message, statusCode = 500, cause = undefined, publicMessage = undefined }) {
    const legacy = publicMessage === undefined && statusCode >= 400 &&
      statusCode < 500 && legacyClientCodes.has(code);
    const candidate = legacy ? message : publicMessage;
    const safeMessage = typeof candidate === 'string' && candidate.trim() ? candidate : null;
    super(safeMessage ?? fallbackPublicMessage(statusCode));
    this.name = 'ServiceError';
    this.code = code;
    this.statusCode = statusCode;
    this.publicMessage = safeMessage;
    Object.defineProperties(this, {
      [SERVICE_ERROR_BRAND]: { value: true },
      internalMessage: { value: message },
      cause: { value: cause },
    });

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  /**
   * Returns approved client text, or null when none was provided.
   */
  getPublicMessage() {
    return this.publicMessage;
  }

  // Node's default Error inspector prints even a non-enumerable cause.
  [Symbol.for('nodejs.util.inspect.custom')]() {
    return this.toJSON();
  }

  hasPublicMessage() {
    return this.publicMessage !== null;
  }

  /**
   * Plain-object representation suitable for API error bodies. It never
   * includes internal diagnostics, causes, or stack traces.
   */
  toJSON() {
    return {
      success: false,
      error: {
        code: this.code,
        message: this.getPublicMessage() ?? fallbackPublicMessage(this.statusCode),
      },
    };
  }
}

module.exports = { ServiceError, SERVICE_ERROR_BRAND, fallbackPublicMessage };
