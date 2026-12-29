'use strict';

const { allowedFrontendOrigin, isSerializedOrigin } = require('./frontend-origin');

const { hasFields } = require('../auth/validation');
const { ServiceError } = require('../../utils/service-error');
const { validId } = require('../auth/errors');

/**
 * Slug contract compatible with Godson's hostname/subdomain label parser.
 *
 * Godson's parser uses:
 *   const MAX_LABEL_LENGTH = 63;
 *   const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
 *
 * Tenant slugs are derived from hostnames, so they must:
 * - Be between 1 and 63 characters long.
 * - Start and end with a lowercase alphanumeric character.
 * - Contain only lowercase ASCII letters, digits, and internal hyphens.
 * - Allow consecutive internal hyphens.
 * - Reject leading or trailing hyphens, whitespace, dots, underscores, and
 *   any other invalid characters.
 *
 * Malformed input is rejected; it is never silently normalized.
 */
const MIN_SLUG_LENGTH = 1;
const MAX_SLUG_LENGTH = 63;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const REQUIRED_FIELDS = ['id', 'slug', 'name', 'status'];
const PUBLIC_FIELDS = ['slug', 'name', 'status', 'frontendOrigin'];
const ACTIVE_STATUS = 'active';

/**
 * Validates that a supplied slug conforms to the documented contract.
 * Throws ServiceError (400 INVALID_TENANT_SLUG) on invalid input.
 * This runs before any repository query so invalid input never reaches
 * the data layer.
 *
 * @param {unknown} slug
 * @returns {string} the validated slug
 */
function validateSlug(slug) {
  if (slug === undefined || slug === null) {
    throw new ServiceError({
      code: 'INVALID_TENANT_SLUG',
      message: 'Tenant slug is required',
      statusCode: 400,
    });
  }

  if (typeof slug !== 'string') {
    throw new ServiceError({
      code: 'INVALID_TENANT_SLUG',
      message: 'Tenant slug must be a string',
      statusCode: 400,
    });
  }

  if (slug.length < MIN_SLUG_LENGTH || slug.length > MAX_SLUG_LENGTH) {
    throw new ServiceError({
      code: 'INVALID_TENANT_SLUG',
      message: `Tenant slug must be between ${MIN_SLUG_LENGTH} and ${MAX_SLUG_LENGTH} characters`,
      statusCode: 400,
    });
  }

  if (!SLUG_PATTERN.test(slug)) {
    throw new ServiceError({
      code: 'INVALID_TENANT_SLUG',
      message: 'Tenant slug must start and end with an alphanumeric character and contain only lowercase alphanumeric characters and internal hyphens',
      statusCode: 400,
    });
  }

  return slug;
}

/**
 * Validates that a tenant record contains the minimum required fields as
 * own properties with valid values, and corresponds to the requested slug.
 * Throws ServiceError (500 INVALID_TENANT_RECORD) on malformed records.
 * Never mutates the record.
 *
 * Required field contract:
 * - id: nonempty string
 * - slug: nonempty string matching the requested slug exactly
 * - name: nonempty string
 * - status: nonempty string
 *
 * Fields inherited through a prototype are not accepted; only own
 * properties count.
 *
 * @param {object} record
 * @param {string} requestedSlug
 * @returns {object} the validated record
 */
function validateTenantRecord(record, requestedSlug) {
  if (record === null || record === undefined || typeof record !== 'object' || Array.isArray(record)) {
    throw new ServiceError({
      code: 'INVALID_TENANT_RECORD',
      message: 'Tenant record is malformed',
      statusCode: 500,
    });
  }

  const hasOwn = Object.prototype.hasOwnProperty.call.bind(Object.prototype.hasOwnProperty);

  for (const field of REQUIRED_FIELDS) {
    if (!hasOwn(record, field)) {
      throw new ServiceError({
        code: 'INVALID_TENANT_RECORD',
        message: `Tenant record missing required field: ${field}`,
        statusCode: 500,
      });
    }
  }

  const { id, slug: recordSlug, name, status } = record;

  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new ServiceError({
      code: 'INVALID_TENANT_RECORD',
      message: 'Tenant record id must be a nonempty string',
      statusCode: 500,
    });
  }

  if (typeof recordSlug !== 'string' || recordSlug.trim().length === 0) {
    throw new ServiceError({
      code: 'INVALID_TENANT_RECORD',
      message: 'Tenant record slug must be a nonempty string',
      statusCode: 500,
    });
  }

  if (recordSlug !== requestedSlug) {
    throw new ServiceError({
      code: 'INVALID_TENANT_RECORD',
      message: 'Tenant record slug does not match requested slug',
      statusCode: 500,
    });
  }

  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new ServiceError({
      code: 'INVALID_TENANT_RECORD',
      message: 'Tenant record name must be a nonempty string',
      statusCode: 500,
    });
  }

  if (typeof status !== 'string' || status.trim().length === 0) {
    throw new ServiceError({
      code: 'INVALID_TENANT_RECORD',
      message: 'Tenant record status must be a nonempty string',
      statusCode: 500,
    });
  }

  return record;
}

/**
 * Builds a public tenant context from a validated active tenant record.
 * Only explicitly allowlisted primitive string fields are copied into a new
 * object. Nested private objects and non-string values are never exposed.
 *
 * @param {object} record - a validated active tenant record
 * @returns {object} public tenant metadata
 */
function buildPublicTenantContext(record) {
  const context = {};
  for (const field of PUBLIC_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(record, field)) {
      const value = record[field];
      if (typeof value === 'string') {
        context[field] = value;
      }
    }
  }
  return context;
}

/**
 * Factory that creates a tenant business service. The tenant repository
 * dependency is injected explicitly so the service remains independent of
 * Member 4's MongoDB implementation and can be tested in isolation.
 *
 * @param {object} params
 * @param {object} params.tenantRepository - repository exposing findBySlug(slug)
 * @param {function} [params.isValidTenantId] - optional repository-specific ID predicate
 * @returns {object} service with getTenantBySlug, getActiveTenant,
 *   getPublicTenantContext
 */
function createTenantService(params) {
  if (params === null || params === undefined || typeof params !== 'object' || Array.isArray(params)) {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Service configuration is required',
      statusCode: 500,
    });
  }

  const { tenantRepository, isValidTenantId, normalizeFrontendOrigin, isDevelopment } = params;
  if (isValidTenantId !== undefined && typeof isValidTenantId !== 'function') {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Tenant ID validator must be a function',
      statusCode: 500,
    });
  }

  if (tenantRepository === undefined || tenantRepository === null) {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Tenant repository is required',
      statusCode: 500,
    });
  }

  if (typeof tenantRepository.findBySlug !== 'function') {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Tenant repository must expose findBySlug(slug)',
      statusCode: 500,
    });
  }

  /**
   * Retrieves a tenant record by slug after validating input and the
   * returned record. Rejects nonexistent and malformed tenants.
   *
   * All repository failures are sanitized at the boundary: the original
   * error is preserved only as an internal cause, never exposed publicly.
   *
   * @param {string} slug
   * @returns {Promise<object>} the tenant record
   */
  async function getTenantBySlug(slug) {
    validateSlug(slug);

    let record;
    try {
      record = await tenantRepository.findBySlug(slug);
    } catch (error) {
      if (error?.code === 'INVALID_TENANT_RECORD') {
        throw new ServiceError({
          code: 'INVALID_TENANT_RECORD', statusCode: 500, cause: error,
          message: 'Malformed registry record', publicMessage: 'Tenant configuration is unavailable',
        });
      }
      throw new ServiceError({
        code: 'TENANT_REPOSITORY_FAILURE',
        message: 'Tenant repository lookup failed',
        statusCode: 503,
        publicMessage: 'Unable to look up tenant',
        cause: error,
      });
    }

    if (record === null) {
      throw new ServiceError({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant not found',
        statusCode: 404,
        publicMessage: 'Tenant not found',
      });
    }

    validateTenantRecord(record, slug);
    if (isValidTenantId && isValidTenantId(record.id) !== true) {
      throw new ServiceError({
        code: 'INVALID_TENANT_RECORD',
        message: 'Invalid tenant identifier',
        statusCode: 500,
      });
    }
    return record;
  }

  /**
   * Retrieves a tenant and verifies its status is exactly active.
   * Fail-closed: suspended, provisioning, missing, and unexpected
   * statuses are all rejected. Unknown statuses never authorize access.
   *
   * @param {string} slug
   * @returns {Promise<object>} the active tenant record
   */
  async function getActiveTenant(slug) {
    const record = await getTenantBySlug(slug);

    if (record.status !== ACTIVE_STATUS) {
      throw new ServiceError({
        code: 'TENANT_INACTIVE',
        message: 'Tenant is not active',
        statusCode: 403,
        publicMessage: 'Tenant is not active',
      });
    }

    return record;
  }

  /**
   * Retrieves an active tenant and constructs a public context object
   * containing only explicitly allowlisted primitive string fields.
   * Never returns the full database record. Never exposes private
   * configuration, credentials, or nested objects.
   *
   * @param {string} slug
   * @returns {Promise<object>} public tenant metadata
   */
  async function getPublicTenantContext(slug) {
    const record = await getActiveTenant(slug);
    return buildPublicTenantContext(record);
  }

  // The caller derives slug from the verified Host. Never accept a browser-
  // supplied tenant record or reuse a decision across requests.
  async function allowsBrowserOrigin(slug, origin, tenantId) {
    if (!isSerializedOrigin(origin)) return false;
    const tenant = await getActiveTenant(slug);
    if (tenantId !== undefined && tenant.id !== tenantId) return false;
    return origin === allowedFrontendOrigin(tenant.frontendOrigin, normalizeFrontendOrigin, isDevelopment, slug);
  }

  async function updateFrontendOrigin(input) {
    const { tenantId, slug, frontendOrigin } = validateOriginUpdate(input);
    if (typeof normalizeFrontendOrigin !== 'function' ||
        typeof tenantRepository.updateFrontendOrigin !== 'function') {
      throw new ServiceError({ code: 'SERVICE_CONFIGURATION_ERROR', message: 'Origin updates unavailable' });
    }
    // Only an explicit public null becomes an own undefined property for M4.
    const normalized = frontendOrigin === null ? undefined :
      allowedFrontendOrigin(frontendOrigin, normalizeFrontendOrigin, isDevelopment, slug);
    if (frontendOrigin !== null && (!normalized || normalized !== URL.parse(frontendOrigin)?.origin)) {
      throw invalidOrigin();
    }

    // Recheck the host binding immediately before the ID-only repository write.
    const tenant = await getActiveTenant(slug);
    if (tenant.id !== tenantId) {
      throw new ServiceError({ code: 'FORBIDDEN', statusCode: 403,
        message: 'Tenant mismatch', publicMessage: 'Forbidden' });
    }
    let updated;
    try {
      updated = await tenantRepository.updateFrontendOrigin({ tenantId, frontendOrigin: normalized });
    } catch (cause) {
      if (cause?.code === 'INVALID_TENANT_RECORD') {
        throw new ServiceError({ code: 'INVALID_TENANT_RECORD', message: 'Malformed update result', cause });
      }
      throw new ServiceError({ code: 'TENANT_REPOSITORY_FAILURE', statusCode: 503,
        message: 'Origin update failed', publicMessage: 'Unable to update tenant', cause });
    }
    if (updated === null) {
      throw new ServiceError({ code: 'TENANT_NOT_FOUND', statusCode: 404, message: 'Tenant not found' });
    }
    if (!hasFields(updated, REQUIRED_FIELDS, ['frontendOrigin']) ||
        updated.id !== tenantId || updated.frontendOrigin !== normalized) {
      throw new ServiceError({ code: 'INVALID_TENANT_RECORD', message: 'Unexpected origin update result' });
    }
    validateTenantRecord(updated, slug);
    if (updated.status !== ACTIVE_STATUS) {
      throw new ServiceError({ code: 'TENANT_INACTIVE', statusCode: 403, message: 'Tenant is not active' });
    }
    return { ...buildPublicTenantContext(updated), frontendOrigin: normalized ?? null };
  }

  return {
    getTenantBySlug,
    getActiveTenant,
    getPublicTenantContext,
    allowsBrowserOrigin,
    updateFrontendOrigin,
  };
}

function invalidOrigin() {
  return new ServiceError({ code: 'INVALID_FRONTEND_ORIGIN', statusCode: 400,
    message: 'Invalid frontend origin', publicMessage: 'Invalid frontend origin' });
}

function validateOriginUpdate(input) {
  if (!hasFields(input, [], ['frontendOrigin', 'tenantId', 'slug'], true)) throw invalidOrigin();
  const { frontendOrigin } = input;
  if (frontendOrigin !== undefined && frontendOrigin !== null && frontendOrigin !== '') {
    if (typeof frontendOrigin !== 'string' ||
        !/^https?:\/\/[^\s\\/?#@]+\/?$/i.test(frontendOrigin.trim()) ||
        !isSerializedOrigin(URL.parse(frontendOrigin)?.origin)) throw invalidOrigin();
    const parsed = URL.parse(frontendOrigin);
    if (parsed.port === '0') throw invalidOrigin();
  }
  if (!Object.hasOwn(input, 'tenantId') || typeof input.tenantId !== 'string' || !validId(input.tenantId)) {
    throw invalidOrigin();
  }
  return { tenantId: input.tenantId, slug: Object.hasOwn(input, 'slug') ? input.slug : undefined, frontendOrigin: frontendOrigin === '' ? undefined : frontendOrigin };
}

function validateTenantId(tenantId) {
  if (typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new ServiceError({ code: 'FORBIDDEN', statusCode: 403,
      message: 'Verified tenant required', publicMessage: 'Forbidden' });
  }
  return tenantId;
}

function validateFrontendOrigin(frontendOrigin) {
  if (frontendOrigin === undefined || frontendOrigin === null || frontendOrigin === '') {
    return undefined;
  }
  if (typeof frontendOrigin !== 'string' ||
      !/^https?:\/\/[^\s\\/?#@]+\/?$/i.test(frontendOrigin.trim()) ||
      !isSerializedOrigin(URL.parse(frontendOrigin)?.origin)) throw invalidOrigin();
  return URL.parse(frontendOrigin)?.origin || frontendOrigin;
}

module.exports = { createTenantService, validateSlug, buildPublicTenantContext, validateOriginUpdate, validateTenantId, validateFrontendOrigin };
