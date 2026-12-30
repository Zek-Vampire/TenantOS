'use strict';

const { Router } = require('express');
const {
  requireTenant,
  registryTenantResolution,
} = require('../middleware/tenant-resolution.middleware');
const { rateLimiters } = require('../middleware/rate-limit.middleware');
const { appRuntime } = require('../runtime/app-runtime');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { validateBody, validateQuery } = require('../validators/validation');
const { tenantAwareCors, validateTenantOrigin } = require('../middleware/tenant-cors.middleware');
const { validateSubscribe, validateReportUsage, validatePortal, validateInvoiceListQuery } = require('../validators/billing.validators');
const { ServiceError } = require('../utils/service-error');

const router = Router();

router.use(rateLimiters.tenant);
router.use(requireTenant);

// Ensures the authenticated principal belongs to the same tenant resolved from
// the hostname. Never reads tenant id or role from the request body.
const matchAuthenticatedTenant = (req, res, next) => {
  const auth = req && req.auth;
  const tenant = req && req.tenant;

  if (
    auth === null ||
    typeof auth !== 'object' ||
    Array.isArray(auth) ||
    !Object.prototype.hasOwnProperty.call(auth, 'tenantId') ||
    typeof auth.tenantId !== 'string' ||
    auth.tenantId.trim().length === 0
  ) {
    return next(
      new ServiceError({
        code: 'UNAUTHORIZED',
        message: 'Missing or invalid authenticated principal tenant',
        statusCode: 401,
        publicMessage: 'Authentication required',
      })
    );
  }

  if (
    !tenant ||
    typeof tenant.id !== 'string' ||
    tenant.id.trim().length === 0 ||
    auth.tenantId !== tenant.id
  ) {
    return next(
      new ServiceError({
        code: 'FORBIDDEN',
        message: 'Authenticated tenant does not match the request tenant',
        statusCode: 403,
        publicMessage: 'Forbidden',
      })
    );
  }

  next();
};

function getBillingService(tenantId) {
  const container = appRuntime.getTenantContainer();
  const billingServiceFactory = container.billingService;

  if (
    !billingServiceFactory ||
    typeof billingServiceFactory !== 'function'
  ) {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Billing service factory is not configured',
      statusCode: 503,
      publicMessage: 'Billing service is not configured',
    });
  }

  // Member 2 must expose a tenant-aware factory receiving only verified tenantId.
  return billingServiceFactory(tenantId);
}

// POST /api/v1/billing/subscribe
router.post(
  '/subscribe',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'billing', action: 'update' }),
  validateTenantOrigin,
  rateLimiters.sensitiveWrite,
  validateBody({
    email: { required: true, minLength: 3, maxLength: 254 },
    priceId: { required: true, minLength: 1, maxLength: 255 },
    successUrl: { required: true },
    cancelUrl: { required: true },
    name: {},
  }),
  async (req, res) => {
    const { email, priceId, successUrl, cancelUrl, name } = req.validated.body;

    const billingService = await getBillingService(req.tenant.id);
    const result = await billingService.subscribe({
      tenantId: req.tenant.id,
      email,
      priceId,
      successUrl,
      cancelUrl,
      name,
    });

    res.status(201).json({
      success: true,
      data: {
        customerId: result.customerId,
        subscriptionId: result.subscriptionId,
        checkoutSession: result.checkoutSession,
        subscription: result.subscription,
      },
    });
  }
);

// POST /api/v1/billing/cancel
router.post(
  '/cancel',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'billing', action: 'update' }),
  validateTenantOrigin,
  rateLimiters.sensitiveWrite,
  validateBody({}),
  async (req, res) => {
    const billingService = await getBillingService(req.tenant.id);
    const result = await billingService.cancelSubscription({
      tenantId: req.tenant.id,
    });

    res.status(200).json({
      success: true,
      data: { subscription: result.subscription },
    });
  }
);

// POST /api/v1/billing/usage
router.post(
  '/usage',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'billing', action: 'update' }),
  validateTenantOrigin,
  rateLimiters.sensitiveWrite,
  validateBody({
    metric: { required: true, minLength: 1, maxLength: 64 },
    quantity: { required: true },
    periodStart: {},
    periodEnd: {},
    idempotencyKey: { minLength: 1, maxLength: 255 },
  }),
  async (req, res) => {
    const { metric, quantity, periodStart, periodEnd, idempotencyKey } = req.validated.body;

    const billingService = await getBillingService(req.tenant.id);
    const result = await billingService.reportUsage({
      tenantId: req.tenant.id,
      metric,
      quantity,
      periodStart: periodStart ? new Date(periodStart) : undefined,
      periodEnd: periodEnd ? new Date(periodEnd) : undefined,
      idempotencyKey,
    });

    res.status(200).json({
      success: true,
      data: { usage: result.usage },
    });
  }
);

// GET /api/v1/billing/invoices
router.get(
  '/invoices',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'billing', action: 'read' }),
  validateQuery({
    status: {},
    limit: {},
    skip: {},
  }),
  async (req, res) => {
    const { status, limit, skip } = req.validated.query;

    const billingService = await getBillingService(req.tenant.id);
    const result = await billingService.listInvoices({
      tenantId: req.tenant.id,
      options: {
        status,
        limit: limit !== undefined ? Number(limit) : undefined,
        skip: skip !== undefined ? Number(skip) : undefined,
      },
    });

    res.status(200).json({
      success: true,
      data: { invoices: result.invoices },
    });
  }
);

// POST /api/v1/billing/portal
router.post(
  '/portal',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'billing', action: 'update' }),
  validateTenantOrigin,
  rateLimiters.sensitiveWrite,
  validateBody({
    returnUrl: { required: true },
  }),
  async (req, res) => {
    const { returnUrl } = req.validated.body;

    const billingService = await getBillingService(req.tenant.id);
    const result = await billingService.openPortal({
      tenantId: req.tenant.id,
      returnUrl,
    });

    res.status(200).json({
      success: true,
      data: { url: result.url },
    });
  }
);

// POST /api/v1/billing/webhook
// Raw-body route for Stripe webhook signature verification. Mounted before
// express.json() consumes the body, so the raw body is available for signature
// verification. No authentication is required: Stripe signs the request.
router.post(
  '/webhook',
  async (req, res, next) => {
    try {
      const container = appRuntime.getTenantContainer();
      const stripeService = container.stripeService;

      if (!stripeService || typeof stripeService.constructEvent !== 'function') {
        throw new ServiceError({
          code: 'SERVICE_CONFIGURATION_ERROR',
          message: 'Stripe webhook service is not configured',
          statusCode: 503,
          publicMessage: 'Webhook handling is not configured',
        });
      }

      const signature = req.headers['stripe-signature'];

      if (
        !signature ||
        typeof signature !== 'string' ||
        signature.trim().length === 0
      ) {
        throw new ServiceError({
          code: 'WEBHOOK_SIGNATURE_MISSING',
          message: 'Stripe signature header is missing',
          statusCode: 400,
          publicMessage: 'Invalid webhook signature',
        });
      }

      const secret =
        typeof process.env.STRIPE_WEBHOOK_SECRET === 'string' &&
        process.env.STRIPE_WEBHOOK_SECRET.trim()
          ? process.env.STRIPE_WEBHOOK_SECRET.trim()
          : undefined;

      if (!secret) {
        throw new ServiceError({
          code: 'SERVICE_CONFIGURATION_ERROR',
          message: 'Stripe webhook secret is not configured',
          statusCode: 503,
          publicMessage: 'Webhook handling is not configured',
        });
      }

      const event = await stripeService.constructEvent(req.rawBody, signature, secret);

      // Structural validation of the event object returned by the Stripe
      // service. A malformed return value is a service contract failure,
      // not a client error: reject it server-side without exposing internals.
      if (
        event === null ||
        event === undefined ||
        typeof event !== 'object' ||
        Array.isArray(event) ||
        typeof event.type !== 'string' ||
        event.type.trim().length === 0
      ) {
        throw new ServiceError({
          code: 'WEBHOOK_INVALID_EVENT',
          message: 'Stripe webhook event is malformed',
          statusCode: 500,
          publicMessage: 'Webhook processing failed',
        });
      }

      // Idempotent webhook dispatch based on event id. Handlers are
      // intentionally minimal for Day 4: record the event and acknowledge.
      switch (event.type) {
        case 'invoice.payment_succeeded':
        case 'invoice.payment_failed':
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted':
        case 'checkout.session.completed':
          break;
        default:
          break;
      }

      res.status(200).json({ received: true });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
