'use strict';

const { ServiceError } = require('../../utils/service-error');

/**
 * Branding validator - reusable business validation for stored tenant
 * branding. This module is business validation, not Express request
 * validation.
 *
 * Supported allowlisted branding properties:
 *   - displayName
 *   - primaryColor
 *   - secondaryColor
 *   - logoUrl
 *   - supportEmail
 *
 * All five properties are required as own properties. Unexpected properties
 * are rejected. Input is never mutated; a fresh validated object is
 * returned. Malformed stored branding is treated as a server-side data
 * integrity problem (500 INVALID_BRANDING_RECORD), not an HTTP client
 * validation failure.
 *
 * Display names are treated as plain text; HTML/markup is rejected.
 * Optional fields accept only the exact empty string to represent absence;
 * whitespace-only values are rejected.
 */

const DISPLAY_NAME_MAX_LENGTH = 100;
const LOGO_URL_MAX_LENGTH = 2048;
const SUPPORT_EMAIL_MAX_LENGTH = 254;
const DEFAULT_DISPLAY_NAME_FALLBACK = 'Tenant';

const ALLOWLISTED_BRANDING_FIELDS = [
  'displayName',
  'primaryColor',
  'secondaryColor',
  'logoUrl',
  'supportEmail',
];

const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const EMAIL_LOCAL_PART_PATTERN = /^[A-Za-z0-9!#$%&'*+\/=?^_`{|}~.-]+$/;
const EMAIL_DOMAIN_LABEL_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f-\u009f]/;

const DEFAULT_PRIMARY_COLOR = '#4F46E5';
const DEFAULT_SECONDARY_COLOR = '#0EA5E9';

const hasOwn = Object.prototype.hasOwnProperty.call.bind(
  Object.prototype.hasOwnProperty,
);

/**
 * Validates and sanitizes a single hex colour value.
 *
 * Accepted: #2563EB, #4f46e5, #000000, #FFFFFF (case-insensitive).
 * Rejected: named colours, short hex, rgb(), var(), url(), non-strings.
 *
 * Colour normalization (uppercasing hex digits) is applied only after
 * successful validation and is documented here for future integration.
 *
 * @param {unknown} value
 * @param {string} fieldName
 * @returns {string} the normalized colour (uppercase hex digits)
 */
function validateColor(value, fieldName) {
  if (typeof value !== 'string') {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: `Branding field ${fieldName} must be a string`,
      statusCode: 500,
    });
  }

  if (!COLOR_PATTERN.test(value)) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: `Branding field ${fieldName} must be a six-digit hexadecimal colour with a leading #`,
      statusCode: 500,
    });
  }

  // Normalise hex digits to uppercase after validation passes.
  return '#' + value.slice(1).toUpperCase();
}

/**
 * Validates a display name. Display names are treated as plain text;
 * HTML/markup is rejected.
 *
 * @param {unknown} value
 * @returns {string} the validated display name
 */
function validateDisplayName(value) {
  if (typeof value !== 'string') {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field displayName must be a string',
      statusCode: 500,
    });
  }

  if (value.trim().length === 0) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field displayName must not be empty or whitespace-only',
      statusCode: 500,
    });
  }

  if (value.length > DISPLAY_NAME_MAX_LENGTH) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: `Branding field displayName must not exceed ${DISPLAY_NAME_MAX_LENGTH} characters`,
      statusCode: 500,
    });
  }

  if (CONTROL_CHAR_PATTERN.test(value)) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field displayName must not contain control characters',
      statusCode: 500,
    });
  }

  // Branding names are plain text; reject all angle brackets so incomplete
  // or malformed tag-like input cannot slip through as text.
  if (value.includes('<') || value.includes('>')) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field displayName must be plain text without angle brackets',
      statusCode: 500,
    });
  }

  return value;
}

/**
 * Validates a logo URL. Accepts an empty string (no custom logo) or a
 * properly formed absolute HTTPS URL. No network request is made.
 *
 * The raw string is pre-validated before being passed to the URL
 * constructor, so malformed inputs that the URL constructor might
 * normalise are rejected rather than silently transformed.
 *
 * @param {unknown} value
 * @returns {string} the validated logo URL
 */
function validateLogoUrl(value) {
  if (typeof value !== 'string') {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field logoUrl must be a string',
      statusCode: 500,
    });
  }

  if (value.length === 0) {
    return value;
  }

  if (value.length > LOGO_URL_MAX_LENGTH) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: `Branding field logoUrl must not exceed ${LOGO_URL_MAX_LENGTH} characters`,
      statusCode: 500,
    });
  }

  // Pre-validate the raw string before URL constructor normalisation. The
  // WHATWG URL parser strips ASCII tabs/newlines and treats backslashes as
  // slashes for special schemes, so these checks must happen first.
  if (
    /\s/.test(value) ||
    CONTROL_CHAR_PATTERN.test(value) ||
    value.includes('\\') ||
    !/^https:\/\//i.test(value)
  ) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field logoUrl must be a properly formed absolute HTTPS URL',
      statusCode: 500,
    });
  }

  // Require a nonempty authority immediately after the two scheme slashes.
  // This rejects forms such as https:////host that URL may normalize.
  const authority = value.slice('https://'.length).split(/[/?#]/, 1)[0];
  if (!authority || authority.includes('@')) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field logoUrl must include a hostname and no embedded credentials',
      statusCode: 500,
    });
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch (error) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field logoUrl must be a valid absolute URL',
      statusCode: 500,
    });
  }

  if (parsed.protocol !== 'https:') {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field logoUrl must use the https scheme',
      statusCode: 500,
    });
  }

  if (!parsed.hostname) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field logoUrl must include a hostname',
      statusCode: 500,
    });
  }

  if (parsed.username || parsed.password) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field logoUrl must not contain embedded credentials',
      statusCode: 500,
    });
  }

  return value;
}

/**
 * Validates a support email. Accepts only the exact empty string to
 * represent absence; whitespace-only values are rejected. Syntax-only
 * validation; no DNS or deliverability check.
 *
 * This intentionally supports ordinary business contact addresses rather
 * than every theoretically valid email representation.
 *
 * @param {unknown} value
 * @returns {string} the validated support email
 */
function validateSupportEmail(value) {
  if (typeof value !== 'string') {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field supportEmail must be a string',
      statusCode: 500,
    });
  }

  // Only the exact empty string represents an absent support email.
  if (value.length === 0) {
    return value;
  }

  if (value.length > SUPPORT_EMAIL_MAX_LENGTH) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: `Branding field supportEmail must not exceed ${SUPPORT_EMAIL_MAX_LENGTH} characters`,
      statusCode: 500,
    });
  }

  if (CONTROL_CHAR_PATTERN.test(value)) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field supportEmail must not contain control characters',
      statusCode: 500,
    });
  }

  // Reject embedded whitespace.
  if (/\s/.test(value)) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field supportEmail must not contain whitespace',
      statusCode: 500,
    });
  }

  if (value.trim().length === 0) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field supportEmail must not be whitespace-only',
      statusCode: 500,
    });
  }

  const atIndex = value.indexOf('@');
  const localPart = value.slice(0, atIndex);
  const domainPart = value.slice(atIndex + 1);

  // Reject multiple @ characters or missing local/domain parts.
  if (atIndex <= 0 || atIndex === value.length - 1 || value.indexOf('@', atIndex + 1) !== -1) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field supportEmail must be a valid email address',
      statusCode: 500,
    });
  }

  // Reject consecutive dots, leading or trailing dots in the local part.
  if (
    localPart.includes('..') ||
    localPart.startsWith('.') ||
    localPart.endsWith('.')
  ) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field supportEmail must be a valid email address',
      statusCode: 500,
    });
  }

  // Support ordinary business mailboxes rather than every theoretical RFC
  // local-part form. Domain labels use hostname syntax.
  if (!EMAIL_LOCAL_PART_PATTERN.test(localPart)) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field supportEmail must be a valid email address',
      statusCode: 500,
    });
  }

  // Require a dotted domain and reject empty, malformed, or oversized labels.
  const domainLabels = domainPart.split('.');
  if (domainLabels.length < 2) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field supportEmail must be a valid email address',
      statusCode: 500,
    });
  }

  for (const label of domainLabels) {
    if (
      label.length > 63 ||
      !EMAIL_DOMAIN_LABEL_PATTERN.test(label)
    ) {
      throw new ServiceError({
        code: 'INVALID_BRANDING_RECORD',
        publicMessage: 'Branding field supportEmail must be a valid email address',
        statusCode: 500,
      });
    }
  }

  // A practical business-address contract requires a two-character or
  // longer alphabetic top-level label (or an IDNA ASCII label).
  const topLevelLabel = domainLabels[domainLabels.length - 1];
  if (!/^(?:[A-Za-z]{2,}|xn--[A-Za-z0-9-]{2,})$/i.test(topLevelLabel)) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding field supportEmail must be a valid email address',
      statusCode: 500,
    });
  }

  return value;
}

/**
 * Collects unexpected own-property keys from a branding record, including
 * non-enumerable and symbol-keyed properties, so they cannot bypass the
 * allowlist.
 *
 * @param {object} branding
 * @returns {Array<string|symbol>}
 */
function getUnexpectedKeys(branding) {
  const allowed = new Set(ALLOWLISTED_BRANDING_FIELDS);
  const unexpected = [];

  const ownKeys = Reflect.ownKeys(branding);
  for (const key of ownKeys) {
    if (!allowed.has(key)) {
      unexpected.push(key);
    }
  }

  return unexpected;
}

/**
 * Validates a complete branding object and constructs a fresh object
 * containing only the allowlisted properties.
 *
 * @param {unknown} branding
 * @returns {object} validated branding object
 */
function validateBranding(branding) {
  if (branding === null || branding === undefined || typeof branding !== 'object' || Array.isArray(branding)) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding record must be an object',
      statusCode: 500,
    });
  }

  const unexpected = getUnexpectedKeys(branding);

  if (unexpected.length > 0) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      publicMessage: 'Branding record contains unexpected properties',
      statusCode: 500,
    });
  }

  for (const field of ALLOWLISTED_BRANDING_FIELDS) {
    if (!hasOwn(branding, field)) {
      throw new ServiceError({
        code: 'INVALID_BRANDING_RECORD',
        publicMessage: `Branding record missing required field: ${field}`,
        statusCode: 500,
      });
    }
  }

  return {
    displayName: validateDisplayName(branding.displayName),
    primaryColor: validateColor(branding.primaryColor, 'primaryColor'),
    secondaryColor: validateColor(branding.secondaryColor, 'secondaryColor'),
    logoUrl: validateLogoUrl(branding.logoUrl),
    supportEmail: validateSupportEmail(branding.supportEmail),
  };
}

/**
 * Builds default branding for an active tenant that has no custom branding
 * configuration. Returns a fresh object on every invocation.
 *
 * The verified tenant's name is used only when it satisfies display-name
 * validation; otherwise a documented safe fallback ('Tenant') is used.
 * The final default branding object is validated using the same branding
 * validation rules as custom branding.
 *
 * @param {string} tenantName
 * @returns {object} validated default branding
 */
function buildDefaultBranding(tenantName) {
  let displayName = DEFAULT_DISPLAY_NAME_FALLBACK;

  try {
    displayName = validateDisplayName(tenantName);
  } catch (error) {
    // Registered tenant names remain valid tenant data even when they cannot
    // be used as a branding display name; use the documented safe fallback.
    displayName = DEFAULT_DISPLAY_NAME_FALLBACK;
  }

  const defaults = {
    displayName,
    primaryColor: DEFAULT_PRIMARY_COLOR,
    secondaryColor: DEFAULT_SECONDARY_COLOR,
    logoUrl: '',
    supportEmail: '',
  };

  return validateBranding(defaults);
}

module.exports = {
  validateBranding,
  buildDefaultBranding,
  validateColor,
  validateDisplayName,
  validateLogoUrl,
  validateSupportEmail,
  ALLOWLISTED_BRANDING_FIELDS,
  DEFAULT_PRIMARY_COLOR,
  DEFAULT_SECONDARY_COLOR,
};
