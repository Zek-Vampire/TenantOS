export function apiError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  error.retryable = status === 0 || status >= 500;
  return error;
}