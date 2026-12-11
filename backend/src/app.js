'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const { rateLimit } = require('express-rate-limit');

const config = require('./config/env');
const routes = require('./routes');
const { isAllowedOrigin } = require('./utils/origin-policy');
const notFound = require('./middleware/not-found.middleware');
const errorHandler = require('./middleware/error.middleware');

const app = express();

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

// Rate limiting sits before the routes so it also covers future endpoints.
app.use(
  rateLimit({
    windowMs: config.rateLimit.windowMs,
    limit: config.rateLimit.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests, please try again later',
      },
    },
  })
);

if (config.isDevelopment) {
  app.use(morgan('dev'));
}

app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

app.use(config.apiPrefix, routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
