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

// Origins are checked per request: the exact CLIENT_URL, the root domain and
// its tenant subdomains (plus localhost in development). Never "*".
app.use(
  cors({
    origin: (origin, callback) => {
      const allowed = isAllowedOrigin(origin, {
        clientUrl: config.clientUrl,
        rootDomain: config.rootDomain,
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

app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

app.use(config.apiPrefix, routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
