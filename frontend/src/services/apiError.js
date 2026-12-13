/**
 * Normalizes the backend error envelope:
 *   { success: false, error: { code, message, details? }, requestId? }
 * Plain shapes ({ message }, raw strings) are also accepted, so the UI never
 * shows "[object Object]".
 */
export class ApiError extends Error {
  constructor({ message, status = 0, code = 'UNKNOWN_ERROR', details = null, requestId = null }) {
    super(message || 'Something went wrong. Please try again.');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }

  /** Field-level errors for forms: { email: 'Email is already in use' }. */
  get fieldErrors() {
    if (this.details && !Array.isArray(this.details) && typeof this.details === 'object') {
      return this.details;
    }
    if (Array.isArray(this.details)) {
      return this.details.reduce((acc, item) => {
        if (item?.field) acc[item.field] = item.message || 'Invalid value';
        return acc;
      }, {});
    }
    // Backend branding.validator.js ServiceError: "Branding field primaryColor ...".
    if (this.code === 'INVALID_BRANDING_RECORD') {
      const match = /Branding field (\w+)/.exec(this.message || '');
      if (match) return { [match[1]]: this.message };
    }
    return {};
  }

  get isUnauthorized() {
    return this.status === 401 || this.code === 'UNAUTHORIZED';
  }
}

export function normalizeError(payload, status = 0) {
  if (!payload) {
    return new ApiError({ status, code: codeForStatus(status), message: httpMessage(status) });
  }

  const envelope = payload.error || payload;
  const message =
    envelope.message ||
    payload.message ||
    (typeof payload === 'string' ? payload : null) ||
    httpMessage(status);

  return new ApiError({
    message,
    status,
    code: envelope.code || payload.code || codeForStatus(status),
    details: envelope.details || payload.details || null,
    requestId: payload.requestId || null,
  });
}

function codeForStatus(status) {
  switch (status) {
    case 400:
      return 'VALIDATION_ERROR';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 429:
      return 'RATE_LIMITED';
    default:
      return 'UNKNOWN_ERROR';
  }
}

function httpMessage(status) {
  switch (status) {
    case 400:
      return 'Some details are not valid. Check the form and try again.';
    case 401:
      return 'Your session ended. Sign in again.';
    case 403:
      return 'You do not have permission to do this.';
    case 404:
      return 'We could not find that item.';
    case 409:
      return 'That item already exists.';
    case 429:
      return 'Too many requests. Wait a moment and try again.';
    case 0:
      return 'Cannot reach the server. Check your connection.';
    default:
      return 'The server could not finish the request.';
  }
}
