import { ApiError } from '../../../services/apiError.js';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;

function invalid() {
  throw new ApiError({
    status: 200, code: 'INVALID_AUTH_RESPONSE', source: 'live', retryable: false,
    message: 'The authentication service returned an invalid response.',
  });
}

function envelope(response) {
  const payload = response?.payload;
  if (response?.status !== 200 || !record(payload) || payload.success !== true ||
      !record(payload.data)) invalid();
  return payload.data;
}

function publicUser(value) {
  if (!record(value) || !text(value.id) || !text(value.role) || !text(value.email) ||
      value.email.length > 254 || !/^[^\s@<>]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(value.email)) invalid();
  return { id: value.id, email: value.email, role: value.role };
}

export function refreshResponse(response) {
  const { accessToken, tokenType, expiresIn } = envelope(response);
  if (!text(accessToken) || /[^!-~]/.test(accessToken) || tokenType !== 'Bearer' ||
      !Number.isSafeInteger(expiresIn) || expiresIn <= 0 ||
      !Number.isSafeInteger(Date.now() + expiresIn * 1000)) invalid();
  return { accessToken, tokenType, expiresIn };
}

export function loginResponse(response) {
  return { ...refreshResponse(response), user: publicUser(response.payload.data.user) };
}

export function logoutResponse(response) {
  if (envelope(response).loggedOut !== true) invalid();
  return { loggedOut: true };
}

export function profileResponse(response) {
  return { user: publicUser(envelope(response)) };
}

export function authMessage(error) {
  if (error.status === 429) return 'Too many attempts. Please wait before trying again.';
  if (error.status === 401 && ['AUTH_INVALID_CREDENTIALS', 'INVALID_CREDENTIALS'].includes(error.code)) {
    return 'Check your email and password.';
  }
  if (error.status === 403) return error.code === 'AUTH_USER_INACTIVE'
    ? 'This account is unavailable.' : 'Access to this workspace was denied.';
  if (error.status === 0) return 'Cannot reach the authentication service. Check your connection.';
  if (error.status === 200 || error.code === 'INVALID_RESPONSE') return 'The sign-in response could not be verified.';
  return 'Sign-in is temporarily unavailable. Try again later.';
}
