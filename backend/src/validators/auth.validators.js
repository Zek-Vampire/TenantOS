'use strict';

// Authentication request-body validators.
//
// Rules come from docs/AUTH_CONTRACT.md:
// - Shared rules: unknown body fields are rejected.
// - Register: required email string, length 3-254, email format pattern;
//   required password string, length 8-128.
// - Login: required email and password strings; email length 3-254;
//   password length 8-128. No email format pattern is documented for login.
// - Refresh: no body, or an empty JSON object. Unknown body fields are rejected.
// - Logout: no body. Any body field is an unknown field.
//
// The contract does not define an exact email pattern or a refresh-token body
// schema. The email pattern below is a minimal format check. Refresh tokens are
// read from the cookie, not from the request body.
//
// This module only validates request bodies. It does not authenticate users,
// hash passwords, verify tokens, or access the database.

const { validateBody } = require('./validation');

// Minimal registration email format rule: nonempty local and domain parts,
// one "@" sign, and no whitespace. The exact pattern still needs team
// confirmation.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;

const REGISTER_EMAIL_RULES = Object.freeze({
  required: true,
  minLength: 3,
  maxLength: 254,
  pattern: EMAIL_PATTERN,
});

// The login contract defines only required, minimum length, and maximum length
// for email. It does not specify an email format pattern for login.
const LOGIN_EMAIL_RULES = Object.freeze({
  required: true,
  minLength: 3,
  maxLength: 254,
});

const PASSWORD_RULES = Object.freeze({
  required: true,
  minLength: 8,
  maxLength: 128,
});

const registerBodySchema = Object.freeze({
  email: REGISTER_EMAIL_RULES,
  password: PASSWORD_RULES,
});

const loginBodySchema = Object.freeze({
  email: LOGIN_EMAIL_RULES,
  password: PASSWORD_RULES,
});

const refreshBodySchema = Object.freeze({});
const logoutBodySchema = Object.freeze({});
const logoutAllBodySchema = Object.freeze({});

// Prebuilt Express body-validation middleware. Each route uses the matching
// validator once. Successful requests get a frozen req.validated.body that
// contains only the approved fields.
const validateRegister = validateBody(registerBodySchema);
const validateLogin = validateBody(loginBodySchema);
const validateRefresh = validateBody(refreshBodySchema);
const validateLogout = validateBody(logoutBodySchema);
const validateLogoutAll = validateBody(logoutAllBodySchema);

module.exports = {
  EMAIL_PATTERN,
  registerBodySchema,
  loginBodySchema,
  refreshBodySchema,
  logoutBodySchema,
  logoutAllBodySchema,
  validateRegister,
  validateLogin,
  validateRefresh,
  validateLogout,
  validateLogoutAll,
};
