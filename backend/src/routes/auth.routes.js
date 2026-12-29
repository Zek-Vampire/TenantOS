'use strict';

const { Router } = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const {
  validateLogin,
  validateRegister,
  validateRefresh,
  validateLogout,
  validateLogoutAll,
} = require('../validators/auth.validators');
const { rateLimiters } = require('../middleware/rate-limit.middleware');
const { appRuntime } = require('../runtime/app-runtime');
const { tenantResolution, registryTenantResolution } = require('../middleware/tenant-resolution.middleware');
const { tenantAwareCors } = require('../middleware/tenant-cors.middleware');
const config = require('../config/env');
const { parseOrigin } = require('../utils/origin-policy');
const { ServiceError } = require('../utils/service-error');

function createAuthRouter(rateLimiter = rateLimiters.auth) {
  const REFRESH_COOKIE_NAME = 'tenantos_refresh';
  const REFRESH_COOKIE_PATH = '/api/v1/auth';

  const remainingCookieMaxAge = (expiresAt) => {
    if (!(expiresAt instanceof Date) || !Number.isFinite(expiresAt.getTime())) {
      return 0;
    }
    const remaining = expiresAt.getTime() - Date.now();
    return remaining > 0 ? remaining : 0;
  };

  const refreshCookieOptions = (expiresAt) => ({
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'Lax',
    path: REFRESH_COOKIE_PATH,
    maxAge: remainingCookieMaxAge(expiresAt),
  });

  const clearRefreshCookieOptions = () => ({
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'Lax',
    path: REFRESH_COOKIE_PATH,
    expires: new Date(0),
  });

  // Tenant-specific Origin validation for cookie-authenticated state-changing requests.
  // Uses the verified tenant's registered frontendOrigin, never the global CLIENT_URL.
  function validateTenantOrigin(req, res, next) {
    const origin = req.headers.origin;
    const tenant = req.tenant;

    // Fail closed if no verified tenant context.
    if (!tenant || typeof tenant !== 'object' || Array.isArray(tenant)) {
      return next(
        new ServiceError({
          code: 'FORBIDDEN',
          message: 'Verified tenant context is required',
          statusCode: 403,
          publicMessage: 'Forbidden',
        })
      );
    }

    const frontendOrigin = tenant.frontendOrigin;

    // Fail closed if the tenant has no registered frontend origin.
    if (!frontendOrigin || typeof frontendOrigin !== 'string') {
      return next(
        new ServiceError({
          code: 'FORBIDDEN',
          message: 'Tenant frontend origin is not configured',
          statusCode: 403,
          publicMessage: 'Forbidden',
        })
      );
    }

    // Missing Origin header must not be treated as a trusted non-browser request.
    if (!origin || typeof origin !== 'string') {
      return next(
        new ServiceError({
          code: 'FORBIDDEN',
          message: 'Origin header required',
          statusCode: 403,
          publicMessage: 'Forbidden',
        })
      );
    }

    const parsedRequestOrigin = parseOrigin(origin);
    if (!parsedRequestOrigin) {
      return next(
        new ServiceError({
          code: 'FORBIDDEN',
          message: 'Origin not allowed',
          statusCode: 403,
          publicMessage: 'Forbidden',
        })
      );
    }

    const parsedTenantOrigin = parseOrigin(frontendOrigin);
    if (!parsedTenantOrigin) {
      return next(
        new ServiceError({
          code: 'FORBIDDEN',
          message: 'Tenant frontend origin is invalid',
          statusCode: 403,
          publicMessage: 'Forbidden',
        })
      );
    }

    // Exact normalized origin equality: scheme + host + port must match exactly.
    if (parsedRequestOrigin.origin !== parsedTenantOrigin.origin) {
      return next(
        new ServiceError({
          code: 'FORBIDDEN',
          message: 'Origin not allowed',
          statusCode: 403,
          publicMessage: 'Forbidden',
        })
      );
    }

    next();
  }

  function extractRefreshToken(req) {
    const cookieHeader = req.headers.cookie;
    if (!cookieHeader) {
      return null;
    }

    const cookies = cookieHeader.split(';');
    for (const cookie of cookies) {
      const [name, ...valueParts] = cookie.trim().split('=');
      if (name === REFRESH_COOKIE_NAME) {
        return valueParts.join('=');
      }
    }

    return null;
  }

  const setRefreshCookie = (res, token, expiresAt) => {
    res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions(expiresAt));
  };

  const clearRefreshCookie = (res) => {
    res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
  };

  const authRouter = Router();
  authRouter.use(rateLimiter);
  authRouter.use(tenantResolution);
  authRouter.use(registryTenantResolution);
  authRouter.use(tenantAwareCors);

  authRouter.get('/me', authenticate, async (req, res) => {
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

  // GET /api/v1/auth/permissions - Current user's effective permissions.
  //
  // Evaluates every permission in the catalogue for the authenticated actor
  // and returns the subset that are allowed. Uses the permission service
  // which re-queries membership and role state from the database on every
  // call, so stale JWT role claims cannot grant permissions.
  authRouter.get('/permissions', authenticate, async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const permissionService = container.permissionService;

    if (!permissionService || typeof permissionService.evaluate !== 'function') {
      throw new ServiceError({
        code: 'AUTHORIZATION_SERVICE_ERROR',
        message: 'Permission service is not available',
        statusCode: 500,
        publicMessage: 'Authorization service is unavailable',
      });
    }

    const { catalogue } = require('../modules/rbac/policy');

    const results = await Promise.all(
      catalogue.map(async (permission) => {
        const evaluation = permissionService.evaluate({
          principal: {
            userId: req.auth.userId,
            tenantId: req.auth.tenantId,
            role: req.auth.role,
          },
          resource: permission.resource,
          action: permission.action,
        });
        const resolved =
          evaluation !== null &&
          typeof evaluation === 'object' &&
          typeof evaluation.then === 'function'
            ? await evaluation
            : evaluation;
        return {
          key: permission.key,
          resource: permission.resource,
          action: permission.action,
          allowed:
            resolved !== null &&
            typeof resolved === 'object' &&
            !Array.isArray(resolved) &&
            typeof resolved.allowed === 'boolean'
              ? resolved.allowed
              : false,
        };
      })
    );

    res.status(200).json({
      success: true,
      data: {
        permissions: results,
        allowed: results.filter((p) => p.allowed).map((p) => p.key),
      },
    });
  });


  authRouter.post('/login', validateLogin, validateTenantOrigin, async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const authService = container.authService;

    const { email, password } = req.validated.body;
    const result = await authService.login({
      email,
      password,
      tenantId: req.tenant.id,
    });

    setRefreshCookie(res, result.refreshToken, result.expiresAt);

    res.status(200).json({
      success: true,
      data: {
        accessToken: result.accessToken,
        tokenType: result.tokenType,
        expiresIn: result.expiresIn,
        user: {
          id: result.user.id,
          email: result.user.email,
          role: result.user.role,
        },
      },
    });
  });

  authRouter.post('/register', validateRegister, validateTenantOrigin, async (req, res) => {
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

  authRouter.post(
    '/refresh',
    validateRefresh,
    validateTenantOrigin,
    async (req, res) => {
      const container = appRuntime.getTenantContainer();
      const authService = container.authService;

      const refreshToken = extractRefreshToken(req);
      if (!refreshToken) {
        clearRefreshCookie(res);
        throw new ServiceError({
          code: 'UNAUTHORIZED',
          message: 'Missing refresh token',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }

      let parsedToken;
      try {
        parsedToken = refreshToken;
        if (typeof refreshToken !== 'string' || refreshToken.length !== 43 ||
            Buffer.from(refreshToken, 'base64url').toString('base64url') !== refreshToken) {
          throw new ServiceError({
            code: 'SESSION_INVALID',
            message: 'Invalid refresh token format',
            statusCode: 401,
            publicMessage: 'Authentication required',
          });
        }
      } catch (error) {
        if (error instanceof ServiceError) {
          throw error;
        }
        throw new ServiceError({
          code: 'SESSION_INVALID',
          message: 'Invalid refresh token',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }

      const result = await authService.refreshSession({
        tenantId: req.tenant.id,
        refreshToken: parsedToken,
      });

      setRefreshCookie(res, result.refreshToken, result.expiresAt);

      res.status(200).json({
        success: true,
        data: {
          accessToken: result.accessToken,
          tokenType: result.tokenType,
          expiresIn: result.expiresIn,
        },
      });
    }
  );

  authRouter.post(
    '/logout',
    validateLogout,
    authenticate,
    validateTenantOrigin,
    async (req, res) => {
      const container = appRuntime.getTenantContainer();
      const authService = container.authService;

      await authService.logoutSession({
        tenantId: req.auth.tenantId,
        userId: req.auth.userId,
        sessionId: req.auth.sessionId,
      });

      clearRefreshCookie(res);

      res.status(200).json({
        success: true,
        data: {
          loggedOut: true,
        },
      });
    }
  );

  authRouter.post(
    '/logout-all',
    authenticate,
    validateTenantOrigin,
    validateLogoutAll,
    async (req, res) => {
      const container = appRuntime.getTenantContainer();
      const authService = container.authService;

      await authService.logoutAllSessions({
        tenantId: req.auth.tenantId,
        userId: req.auth.userId,
        sessionId: req.auth.sessionId,
      });

      clearRefreshCookie(res);

      res.status(200).json({
        success: true,
        data: {
          loggedOut: true,
        },
      });
    }
  );

  return authRouter;
}

module.exports = createAuthRouter();
module.exports.createAuthRouter = createAuthRouter;