'use strict';

// Neutral tenant slug rule. This module has no dependencies, so both the
// tenant service and the request validation helpers can import it without a
// circular dependency.

const MIN_SLUG_LENGTH = 1;
const MAX_SLUG_LENGTH = 63;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Pure slug predicate.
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
 *
 * @param {unknown} slug
 * @returns {boolean}
 */
function isValidSlug(slug) {
  return (
    typeof slug === 'string' &&
    slug.length >= MIN_SLUG_LENGTH &&
    slug.length <= MAX_SLUG_LENGTH &&
    SLUG_PATTERN.test(slug)
  );
}

module.exports = {
  MIN_SLUG_LENGTH,
  MAX_SLUG_LENGTH,
  SLUG_PATTERN,
  isValidSlug,
};
