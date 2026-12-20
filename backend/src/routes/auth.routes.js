'use strict';

const { Router } = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const { validateLogin, validateRegister } = require('../validators/auth.validators');
const { rateLimiters } = require('../middleware/rate-limit.middleware');
const { appRuntime } = require('../runtime/app-runtime');
const { registryTenantResolution } = require('../middleware/tenant-resolution.middleware');

const router = Router();

// Mounted once for every route in this router. Do not add it again per route.
router.use(rateLimiters.auth);
router.use(registryTenantResolution);

// GET /api/v1/auth/me
//
// Returns the authenticated user's profile and tenant context.
// Requires a valid Bearer access token in the Authorization header.
// Cross-tenant access is rejected by the authentication middleware:
// req.auth.tenantId is verified to match req.tenant.id before the handler runs.
router.get('/me', authenticate, async (req, res) => {
  const container = appRuntime.getTenantContainer();
  const authService = container.authService;

  const user = await authService.getCurrentUser({
    tenantId: req.auth.tenantId,
    userId: req.auth.userId,
  });

  res.status(200).json({
    success: true,
    data: {
      id: user.id,
      email: user.email,
      role: user.role,
    },
  });
});

// POST /api/v1/auth/login
//
// Public endpoint; no access-token authentication required. Tenant resolution
// is required: the tenant slug comes only from the Host header via the mounted
// tenant-resolution middleware. Rate limiting (rateLimiters.auth) applies once
// at the router level. Request body is validated by validateLogin.
//
// Refresh-token transport is unresolved (docs/AUTH_CONTRACT.md section 9).
// The login service returns a refresh token, but it is not exposed in the
// response body and no cookie is set until the team confirms the transport.
router.post('/login', validateLogin, async (req, res) => {
  const container = appRuntime.getTenantContainer();
  const authService = container.authService;

  const { email, password } = req.validated.body;
  const { accessToken, tokenType, expiresIn, user } = await authService.login({
    email,
    password,
    tenantId: req.tenant.id,
  });

  res.status(200).json({
    success: true,
    data: {
      accessToken,
      tokenType,
      expiresIn,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    },
  });
});

module.exports = router;
//
// Public endpoint; no access-token authentication required. Tenant resolution
// is required: the tenant slug comes only from the Host header via the mounted
// tenant-resolution middleware. Rate limiting (rateLimiters.auth) applies once
// at the router level. Request body is validated by validateRegister.
//
// Refresh-token transport is unresolved (docs/AUTH_CONTRACT.md section 9).
// No token is returned by register; the client uses login.
//
// Role assignment behavior: registerUser assigns role 'member' server-side.
// The role is never taken from the request body.
// Registration policy (deps.registrationPolicy) decides whether registration
// is allowed and what name to use; the route does not invent policy behavior.
//
// Duplicate-account behavior: registerUser throws USER_EXISTS (HTTP 409,
// code AUTH_USER_EXISTS, publicMessage 'Registration unavailable') when the
// database reports DUPLICATE. This code is proposed in AUTH_CONTRACT.md §9
// and requires team agreement before being treated as final.
router.post('/register', validateRegister, async (req, res) => {
  const container = appRuntime.getTenantContainer();
  const authService = container.authService;

  const { email, password } = req.validated.body;
  const { user } = await authService.registerUser({
    email,
    password,
    tenantId: req.tenant.id,
  });

  res.status(201).json({
    success: true,
    data: {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    },
  });
});

module.exports = router;
