/**
 * Strict validation for the public tenant identity contract:
 *   GET /api/v1/tenant -> 200 { success: true, data: { slug, name, status } }
 *
 * The public data object has exactly three fields. Internal identifiers,
 * branding, feature flags and plan are not part of this response.
 */
import { ApiError } from '../services/apiError.js';
import { isReservedSlug, isValidSlug } from './hostname.js';

export const TENANT_IDENTITY_FIELDS = Object.freeze(['slug', 'name', 'status']);

function invalidResponse(message) {
  return new ApiError({
    status: 200,
    code: 'INVALID_TENANT_RESPONSE',
    message,
  });
}

/**
 * Validates a raw tenant identity response envelope.
 * Throws ApiError with code INVALID_TENANT_RESPONSE for malformed data and
 * TENANT_INACTIVE for a valid record whose status is not "active".
 *
 * @param {unknown} payload - Raw response body (not unwrapped).
 * @param {{requestedSlug?: string, httpStatus?: number}} [options]
 * @returns {{slug: string, name: string, status: 'active'}}
 */
export function validateTenantIdentityResponse(payload, { requestedSlug, httpStatus = 200 } = {}) {
  if (httpStatus !== 200) {
    throw invalidResponse('The server did not return a successful workspace response.');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw invalidResponse('The server returned an invalid workspace response.');
  }
  if (payload.success !== true) {
    throw invalidResponse('The server returned an invalid workspace response.');
  }

  const data = payload.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw invalidResponse('The server returned an invalid workspace response.');
  }

  const unexpected = Object.keys(data).filter((key) => !TENANT_IDENTITY_FIELDS.includes(key));
  if (unexpected.length) {
    throw invalidResponse('The workspace response contains unexpected identity fields.');
  }

  if (typeof data.slug !== 'string' || !isValidSlug(data.slug) || isReservedSlug(data.slug)) {
    throw invalidResponse('The workspace response has an invalid slug.');
  }
  if (requestedSlug && data.slug !== requestedSlug) {
    throw invalidResponse('The workspace response does not match the requested workspace.');
  }
  if (typeof data.name !== 'string' || !data.name.trim()) {
    throw invalidResponse('The workspace response has an invalid name.');
  }
  if (typeof data.status !== 'string' || !data.status.trim()) {
    throw invalidResponse('The workspace response has no status.');
  }
  if (data.status !== 'active') {
    throw new ApiError({
      status: 403,
      code: 'TENANT_INACTIVE',
      message: 'This workspace is inactive or suspended.',
    });
  }

  return { slug: data.slug, name: data.name.trim(), status: data.status };
}
