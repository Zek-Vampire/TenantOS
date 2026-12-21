'use strict';

const { Router } = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const {
  validateLogin,
  validateRegister,
  validateRefresh,
  validateLogout,
} = require('../validators/auth.validators');
const { rateLimiters } = require('../middleware/rate-limit.middleware');
const { appRuntime } = require('../runtime/app-runtime');
const { tenantResolution, registryTenantResolution } = require('../middleware/tenant-resolution.middleware');
const config = require('../config/env');
const { isAllowedOrigin } = require('../utils/origin-policy');
const { ServiceError } = require('../utils/service-error');

// Refresh-token cookie lifetime matches the configured refresh-token TTL
// (AUTH_REFRESH_TOKEN_TTL_DAYS). Defaults to 7 days when unset. This keeps
// cookie expiry aligned with server-side session expiry so the cookie does
// not outlive or expire before its corresponding session.
// Computed inside createAuthRouter so it picks up the current
// AUTH_REFRESH_TOKEN_TTL_DAYS value from config each time a router is created.
function createAuthRouter(rateLimiter = rateLimiters.auth) {
  const REFRESH_COOKIE_MAX_AGE = (config.auth?.days ?? 7) * 24 * 60 * 60 * 1000;

  const REFRESH_COOKIE_NAME = 'tenantos_refresh';
  const REFRESH_COOKIE_PATH = '/api/v1/auth';

  const refreshCookieOptions = () => ({
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'Lax',
    path: REFRESH_COOKIE_PATH,
    maxAge: REFRESH_COOKIE_MAX_AGE,
  });

  const clearRefreshCookieOptions = () => ({
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'Lax',
    path: REFRESH_COOKIE_PATH,
    expires: new Date(0),
  });

  // CSRF/origin validation for cookie-authenticated state-changing requests.
  function validateOrigin(req, res, next) {
    const origin = req.headers.origin;

    if (!origin) {
      return next(
        new ServiceError({
          code: 'FORBIDDEN',
          message: 'Origin header required',
          statusCode: 403,
          publicMessage: 'Forbidden',
        })
      );
    }

    const allowed = isAllowedOrigin(origin, {
      clientUrl: config.clientUrl,
      rootDomain: config.rootDomain,
      allowLocalDevelopmentHosts: config.isDevelopment,
    });

    if (!allowed) {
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

  const setRefreshCookie = (res, token) => {
    res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions());
  };

  const clearRefreshCookie = (res) => {
    res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
  };

  const authRouter = Router();
  authRouter.use(rateLimiter);
  authRouter.use(tenantResolution);
  authRouter.use(registryTenantResolution);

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

  authRouter.post('/login', validateLogin, validateOrigin, async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const authService = container.authService;

    const { email, password } = req.validated.body;
    const result = await authService.login({
      email,
      password,
      tenantId: req.tenant.id,
    });

    setRefreshCookie(res, result.refreshToken);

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

  authRouter.post('/register', validateRegister, async (req, res) => {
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
    validateOrigin,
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

      setRefreshCookie(res, result.refreshToken);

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
    validateOrigin,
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

  return authRouter;
}

module.exports = createAuthRouter();
module.exports.createAuthRouter = createAuthRouter;