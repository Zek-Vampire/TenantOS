'use strict';

const OWNER = 'owner';
const ADMIN = 'admin';
const MEMBER = 'member';

const ROLES = Object.freeze([OWNER, ADMIN, MEMBER]);
const ROLE_SET = Object.freeze(new Set(ROLES));

/**
 * Returns true when role is one of the defined canonical roles.
 * @param {unknown} role
 * @returns {boolean}
 */
function isKnownRole(role) {
  return typeof role === 'string' && ROLE_SET.has(role);
}

module.exports = Object.freeze({
  OWNER,
  ADMIN,
  MEMBER,
  ROLES,
  isKnownRole,
});
