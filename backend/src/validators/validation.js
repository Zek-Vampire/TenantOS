'use strict';

// Reusable request validation helpers.
//
// The pure validator (validateInput) does not need Express. The middleware
// factories validate req.body, req.params or req.query, then pass a
// ServiceError (400 VALIDATION_ERROR) to the centralized error middleware.
//
// Validation never coerces values and never mutates the input. Error messages
// contain only schema field names and fixed sentences; client-supplied field
// names and values are never echoed.
//
// After a successful check the middleware sets a frozen req.validated object:
//   req.validated.body, req.validated.params, req.validated.query
// Each entry holds only schema-approved fields. Handlers should read validated
// input from req.validated.<source>, not from raw req.body/params/query.

const { ServiceError } = require('../utils/service-error');
const { isValidSlug } = require('../utils/tenant-slug');

const VALIDATION_ERROR_CODE = 'VALIDATION_ERROR';
const REQUEST_SHAPE_ERROR = 'Request data must be a JSON object';
const UNEXPECTED_FIELD_ERROR = 'Request contains an unexpected field';
const FALLBACK_ERROR = 'Request validation failed';

const FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const ALLOWED_RULES = new Set(['type', 'required', 'minLength', 'maxLength', 'pattern', 'slug']);

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Validates and freezes a schema. Bad schemas are programming errors and throw
 * a TypeError at setup time, not at request time.
 *
 * Field rules:
 * - type: 'string' (the default and the only supported type for now)
 * - required: boolean (default false). A required string must not be blank.
 * - minLength / maxLength: non-negative integers
 * - pattern: RegExp without the g or y flag
 * - slug: boolean. Uses the shared tenant slug rule from
 *   backend/src/utils/tenant-slug.js.
 *
 * @param {object} schema
 * @returns {Readonly<object>}
 */
function normalizeSchema(schema) {
  if (!isPlainObject(schema)) {
    throw new TypeError('Validation schema must be an object');
  }

  const fields = {};

  for (const name of Object.keys(schema)) {
    if (!FIELD_NAME_PATTERN.test(name)) {
      throw new TypeError(`Invalid validation schema field name: ${name}`);
    }

    const raw = schema[name];

    if (!isPlainObject(raw)) {
      throw new TypeError(`Validation rules for "${name}" must be an object`);
    }

    for (const rule of Object.keys(raw)) {
      if (!ALLOWED_RULES.has(rule)) {
        throw new TypeError(`Unknown validation rule "${rule}" for "${name}"`);
      }
    }

    const type = raw.type === undefined ? 'string' : raw.type;
    if (type !== 'string') {
      throw new TypeError(`Unsupported validation type for "${name}"`);
    }

    const required = raw.required === undefined ? false : raw.required;
    if (typeof required !== 'boolean') {
      throw new TypeError(`Validation rule "required" for "${name}" must be a boolean`);
    }

    const slug = raw.slug === undefined ? false : raw.slug;
    if (typeof slug !== 'boolean') {
      throw new TypeError(`Validation rule "slug" for "${name}" must be a boolean`);
    }

    for (const lengthRule of ['minLength', 'maxLength']) {
      const value = raw[lengthRule];
      if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
        throw new TypeError(`Validation rule "${lengthRule}" for "${name}" must be a non-negative integer`);
      }
    }

    if (
      raw.minLength !== undefined &&
      raw.maxLength !== undefined &&
      raw.minLength > raw.maxLength
    ) {
      throw new TypeError(`Validation rules for "${name}" have minLength above maxLength`);
    }

    const pattern = raw.pattern;
    if (pattern !== undefined) {
      if (!(pattern instanceof RegExp)) {
        throw new TypeError(`Validation rule "pattern" for "${name}" must be a RegExp`);
      }
      if (pattern.global || pattern.sticky) {
        throw new TypeError(`Validation rule "pattern" for "${name}" must not use the g or y flag`);
      }
    }

    fields[name] = Object.freeze({
      type,
      required,
      minLength: raw.minLength,
      maxLength: raw.maxLength,
      pattern,
      slug,
    });
  }

  return Object.freeze(fields);
}

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function validateCompiled(input, fields, { rejectUnknownFields = true } = {}) {
  if (!isPlainObject(input)) {
    return { valid: false, errors: [REQUEST_SHAPE_ERROR] };
  }

  if (typeof rejectUnknownFields !== 'boolean') {
    throw new TypeError('rejectUnknownFields must be a boolean');
  }

  const errors = [];

  if (rejectUnknownFields) {
    const hasUnexpectedField = Object.keys(input).some((key) => !hasOwn(fields, key));
    if (hasUnexpectedField) {
      errors.push(UNEXPECTED_FIELD_ERROR);
    }
  }

  const value = {};

  for (const name of Object.keys(fields)) {
    const rules = fields[name];
    const present = hasOwn(input, name) && input[name] !== undefined && input[name] !== null;

    if (!present) {
      if (rules.required) {
        errors.push(`"${name}" is required`);
      }
      continue;
    }

    const fieldValue = input[name];

    if (typeof fieldValue !== 'string') {
      errors.push(`"${name}" must be a string`);
      continue;
    }

    if (rules.required && fieldValue.trim().length === 0) {
      errors.push(`"${name}" must not be blank`);
      continue;
    }

    if (rules.slug && !isValidSlug(fieldValue)) {
      errors.push(`"${name}" must be a valid tenant slug`);
      continue;
    }

    if (rules.minLength !== undefined && fieldValue.length < rules.minLength) {
      errors.push(`"${name}" must be at least ${rules.minLength} characters`);
      continue;
    }

    if (rules.maxLength !== undefined && fieldValue.length > rules.maxLength) {
      errors.push(`"${name}" must be at most ${rules.maxLength} characters`);
      continue;
    }

    if (rules.pattern !== undefined && !rules.pattern.test(fieldValue)) {
      errors.push(`"${name}" has an invalid format`);
      continue;
    }

    value[name] = fieldValue;
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, errors: [], value };
}

/**
 * Pure validation function. Independent of Express and easy to unit test.
 *
 * @param {unknown} input
 * @param {object} schema
 * @param {{ rejectUnknownFields?: boolean }} [options]
 * @returns {{ valid: true, errors: string[], value: object } | { valid: false, errors: string[] }}
 */
function validateInput(input, schema, options = {}) {
  const fields = normalizeSchema(schema);
  const { rejectUnknownFields = true } = options;

  if (typeof rejectUnknownFields !== 'boolean') {
    throw new TypeError('rejectUnknownFields must be a boolean');
  }

  return validateCompiled(input, fields, { rejectUnknownFields });
}

const validationError = (errors) => {
  const list = Array.isArray(errors) && errors.length > 0 ? errors : [FALLBACK_ERROR];

  return new ServiceError({
    code: VALIDATION_ERROR_CODE,
    message: `Request validation failed: ${list.join('; ')}`,
    statusCode: 400,
    publicMessage: list[0],
  });
};

const READERS = {
  body: (req) => req.body,
  params: (req) => req.params,
  query: (req) => req.query,
};

function createValidationMiddleware(schema, { source = 'body', rejectUnknownFields = true } = {}) {
  const fields = normalizeSchema(schema);
  const read = READERS[source];

  if (!read) {
    throw new TypeError('Validation source must be "body", "params" or "query"');
  }

  if (typeof rejectUnknownFields !== 'boolean') {
    throw new TypeError('rejectUnknownFields must be a boolean');
  }

  return (req, res, next) => {
    let input = read(req);

    // No JSON body is treated as an empty object, so missing required fields
    // are reported as validation errors instead of a shape error.
    if (source === 'body' && input === undefined) {
      input = {};
    }

    const result = validateCompiled(input, fields, { rejectUnknownFields });

    if (!result.valid) {
      next(validationError(result.errors));
      return;
    }

    const existing = isPlainObject(req.validated) ? req.validated : {};
    req.validated = Object.freeze({
      ...existing,
      [source]: Object.freeze(result.value),
    });

    next();
  };
}

const validateBody = (schema, options = {}) =>
  createValidationMiddleware(schema, { ...options, source: 'body' });

const validateParams = (schema, options = {}) =>
  createValidationMiddleware(schema, { ...options, source: 'params' });

const validateQuery = (schema, options = {}) =>
  createValidationMiddleware(schema, { ...options, source: 'query' });

module.exports = {
  validateInput,
  validateBody,
  validateParams,
  validateQuery,
  createValidationMiddleware,
  normalizeSchema,
  VALIDATION_ERROR_CODE,
};
