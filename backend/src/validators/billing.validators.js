'use strict';

// Billing request validators.
//
// Unknown body fields are rejected by default. All tenant identity comes from
// the verified req.tenant (Host header -> registry); client-supplied tenant ids
// are never accepted in the body.

const { validateBody, validateQuery } = require('./validation');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;

const subscribeBodySchema = Object.freeze({
  email: { required: true, minLength: 3, maxLength: 254, pattern: EMAIL_PATTERN },
  priceId: { required: true, minLength: 1, maxLength: 255 },
  successUrl: { required: true },
  cancelUrl: { required: true },
  name: {},
});

const reportUsageBodySchema = Object.freeze({
  metric: { required: true, minLength: 1, maxLength: 64 },
  quantity: { required: true },
  periodStart: {},
  periodEnd: {},
  idempotencyKey: { minLength: 1, maxLength: 255 },
});

const portalBodySchema = Object.freeze({
  returnUrl: { required: true },
});

const invoiceListQuerySchema = Object.freeze({
  status: {},
  limit: {},
  skip: {},
});

const validateSubscribe = validateBody(subscribeBodySchema);
const validateReportUsage = validateBody(reportUsageBodySchema);
const validatePortal = validateBody(portalBodySchema);
const validateInvoiceListQuery = validateQuery(invoiceListQuerySchema);

module.exports = {
  subscribeBodySchema,
  reportUsageBodySchema,
  portalBodySchema,
  invoiceListQuerySchema,
  validateSubscribe,
  validateReportUsage,
  validatePortal,
  validateInvoiceListQuery,
};
