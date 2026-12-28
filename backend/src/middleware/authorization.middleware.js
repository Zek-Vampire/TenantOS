'use strict';

// Role-based authorization middleware.
//
// It reads only the server-created req.auth object. It never reads roles from
// the request body, query parameters, headers, or JWT claims. It does not
// authenticate the request and does not access services or the database.
//
// Mount this middleware after authentication. Missing or invalid req.auth
// fails closed with 401. A missing, invalid, or non-matching role fails closed
// with 403. Role matching is exact and case-sensitive. There is no implicit
// admin or owner hierarchy and no wildcard role support.

const { ServiceError } = require('../utils/service-error');

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const unauthorizedError = () =>
  new ServiceError({
    code: 'UNAUTHORIZED',
    message: 'Missing or invalid authenticated principal',
    statusCode: 401,
    publicMessage: 'Authentication required',
  });

const forbiddenError = () =>
  new ServiceError({
    code: 'FORBIDDEN',
    message: 'Role is not permitted',
    statusCode: 403,
    publicMessage: 'Forbidden',
  });

/**
 * Builds middleware that allows only the listed exact roles.
 *
 * @param {...string} allowedRoles
 * @returns {Function} Express middleware
 */
function requireRole(...allowedRoles) {
  if (allowedRoles.length === 0) {
    throw new TypeError('requireRole requires at least one allowed role');
  }

  for (const role of allowedRoles) {
    if (typeof role !== 'string' || role.trim().length === 0) {
      throw new TypeError('Allowed roles must be non-empty strings');
    }
  }

  // Copy the values into a private Set. The caller cannot change the policy
  // later, and the original role strings are kept without trimming or case
  // conversion.
  const allowedRoleSet = new Set(allowedRoles);

  return function requireRoleMiddleware(req, res, next) {
    const auth = req && req.auth;

    if (auth === null || typeof auth !== 'object' || Array.isArray(auth)) {
      next(unauthorizedError());
      return;
    }

    if (!hasOwn(auth, 'role') || typeof auth.role !== 'string' || auth.role.trim().length === 0) {
      next(forbiddenError());
      return;
    }

    if (!allowedRoleSet.has(auth.role)) {
      next(forbiddenError());
      return;
    }

    next();
  };
}

module.exports = {
  requireRole,
};
