/**
 * Normalizes every API failure into one internal shape.
 *
 * Backend envelope:
 *   { success: false, error: { code, message, details? }, requestId? }
 * Plain shapes ({ message }, raw strings) are also accepted, so the UI never
 * shows "[object Object]" or raw server internals.
 */
const STATUS_CODES = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'VALIDATION_ERROR',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  501: 'NOT_IMPLEMENTED',
  502: 'BAD_GATEWAY',
  503: 'SERVICE_UNAVAILABLE',
  504: 'GATEWAY_TIMEOUT',
};

const RETRYABLE_CODES = new Set([
  'TIMEOUT',
  'NETWORK_ERROR',
  'RATE_LIMITED',
  'TENANT_CONTAINER_UNAVAILABLE',
  'TENANT_REPOSITORY_FAILURE',
]);

export function codeForStatus(status) {
  if (status === 0) return 'NETWORK_ERROR';
  return STATUS_CODES[status] || 'UNKNOWN_ERROR';
}

/** Transient failures (network, timeout, rate limit, 5xx) may be retried by the user. */
export function isRetryableStatus(status) {
  return status === 0 || status === 408 || status === 429 || [500, 502, 503, 504].includes(status);
}

export class ApiError extends Error {
  constructor({
    message,
    status = 0,
    code = 'UNKNOWN_ERROR',
    details = null,
    requestId = null,
    retryable,
    cancelled = false,
    source = null,
  } = {}) {
    super(message || httpMessage(status));
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
    this.cancelled = Boolean(cancelled);
    this.source = source;
    this.retryable =
      retryable !== undefined
        ? Boolean(retryable)
        : !cancelled && (RETRYABLE_CODES.has(code) || isRetryableStatus(status));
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
    return !this.cancelled && (this.status === 401 || this.code === 'UNAUTHORIZED');
  }

  get isForbidden() {
    return !this.cancelled && (this.status === 403 || this.code === 'FORBIDDEN');
  }

  get isCancelled() {
    return this.cancelled || this.code === 'CANCELLED';
  }

  get isRetryable() {
    return this.retryable;
  }
}

/** Intentional cancellation (caller abort or unmount). Never shown as an error. */
export function cancelledError(source = null) {
  return new ApiError({
    status: 0,
    code: 'CANCELLED',
    message: 'The request was cancelled.',
    cancelled: true,
    retryable: false,
    source,
  });
}

function safeMessage(raw, status) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  // Do not surface HTML error pages, stack traces, multi-line dumps or huge blobs.
  if (text.length > 300) return null;
  if (/[\r\n]/.test(text)) return null;
  if (/<[a-z!/]/i.test(text)) return null;
  if (/\bat\s+[\w.$<>]+\s*\(?[^)]*:\d+:\d+\)?/.test(text)) return null;
  if (/bearer\s+[a-z0-9._-]+/i.test(text)) return null;
  return text;
}

export function normalizeError(payload, status = 0, options = {}) {
  const fallback = httpMessage(status);
  const base = { status, source: options.source ?? null, cancelled: Boolean(options.cancelled) };

  if (!payload) {
    return new ApiError({ ...base, code: codeForStatus(status), message: fallback });
  }

  if (typeof payload === 'string') {
    return new ApiError({
      ...base,
      code: codeForStatus(status),
      message: safeMessage(payload, status) || fallback,
    });
  }

  if (typeof payload !== 'object') {
    return new ApiError({ ...base, code: codeForStatus(status), message: fallback });
  }

  const envelope = payload.error && typeof payload.error === 'object' ? payload.error : payload;
  const rawMessage =
    envelope.message || payload.message || (typeof payload.error === 'string' ? payload.error : null);
  const message = safeMessage(rawMessage, status) || fallback;

  const codeCandidate = envelope.code || payload.code;
  const code = typeof codeCandidate === 'string' && codeCandidate ? codeCandidate : codeForStatus(status);
  const details =
    (envelope.details && typeof envelope.details === 'object' ? envelope.details : null) ||
    (payload.details && typeof payload.details === 'object' ? payload.details : null);
  const requestId = typeof payload.requestId === 'string' ? payload.requestId : null;

  return new ApiError({ ...base, message, code, details, requestId });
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
    case 422:
      return 'Some details are not valid. Check the form and try again.';
    case 429:
      return 'Too many requests. Wait a moment and try again.';
    case 500:
      return 'The server could not finish the request.';
    case 501:
      return 'This operation is not available yet.';
    case 502:
      return 'The server gateway failed to answer. Try again.';
    case 503:
      return 'The service is temporarily unavailable. Try again.';
    case 504:
      return 'The server took too long to answer. Try again.';
    case 0:
      return 'Cannot reach the server. Check your connection.';
    default:
      return 'The server could not finish the request.';
  }
}
