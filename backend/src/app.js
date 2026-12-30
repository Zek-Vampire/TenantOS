'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');

const config = require('./config/env');
const routes = require('./routes');
const { isAllowedOrigin } = require('./utils/origin-policy');
const { rateLimiters } = require('./middleware/rate-limit.middleware');
const notFound = require('./middleware/not-found.middleware');
const errorHandler = require('./middleware/error.middleware');

const app = express();

// Trust proxy is configured from the validated TRUST_PROXY value. It is false
// by default, so forwarded headers from clients are ignored. Never "true".
app.set('trust proxy', config.trustProxy);

// Do not leak the Express version in responses.
app.disable('x-powered-by');

app.use(helmet());

// Origins are checked per request: only the exact CLIENT_URL origin is
// trusted, plus localhost in development. Never "*".
app.use(
  cors({
    origin: (origin, callback) => {
      const allowed = isAllowedOrigin(origin, {
        clientUrl: config.clientUrl,
        allowLocalDevelopmentHosts: config.isDevelopment,
      });

      // Denied origins get no CORS headers. They are not an error response.
      callback(null, allowed);
    },
    credentials: true,
  })
);

// Global rate limiting sits before the routes so it also covers future
// endpoints. Route-specific limiters (for example tenant lookup) are an
// additional, stricter ceiling mounted once at their router.
app.use(rateLimiters.global);

if (config.isDevelopment) {
  app.use(morgan('dev'));
}

// Capture the raw request body for Stripe webhook signature verification.
// This runs before express.json() so the raw body is still available as
// req.rawBody for the billing webhook route. The parsed req.body is still
// populated normally by express.json() for all other routes.
app.use((req, res, next) => {
  if (req.path.startsWith('/api/v1/billing/webhook')) {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      req.rawBody = Buffer.concat(chunks);
      next();
    });
    req.on('error', next);
  } else {
    next();
  }
});

app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

app.use(config.apiPrefix, routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
