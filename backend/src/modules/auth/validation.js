'use strict';

const { failure } = require('./errors');

function hasFields(value, required, optional = [], exact = false) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return false;
  }
  if (exact && Reflect.ownKeys(value).some(key => !required.includes(key) && !optional.includes(key))) {
    return false;
  }
  return [...required, ...optional].every(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor ? Object.hasOwn(descriptor, 'value') : optional.includes(key);
  });
}

function input(value, required, optional = [], reason = 'INVALID_CREDENTIALS') {
  if (!hasFields(value, required, optional, true)) throw failure(reason);
  return value;
}

function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email) ? email : null;
}

const validName = name => typeof name === 'string' && Boolean(name.trim()) && !/[\x00-\x1f\x7f]/.test(name);
module.exports = { hasFields, input, normalizeEmail, validName };
