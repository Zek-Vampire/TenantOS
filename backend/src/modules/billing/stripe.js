'use strict';

const Stripe = require('stripe');
const { stripeCurrency, isUnitAmount } = require('./currency');
const { createHash } = require('node:crypto');
const { ServiceError } = require('../../utils/service-error');

const statuses = {
  BILLING_CONFIGURATION_ERROR: 500, BILLING_UNAVAILABLE: 503, BILLING_FORBIDDEN: 403,
  BILLING_INVALID_INPUT: 400, BILLING_NOT_FOUND: 404, BILLING_CONFLICT: 409,
  BILLING_INVALID_SIGNATURE: 400, BILLING_RECONCILE: 409, BILLING_PROVIDER_ERROR: 502,
};

function fail(code = 'BILLING_UNAVAILABLE') {
  throw new ServiceError({ code, statusCode: statuses[code], message: code,
    publicMessage: 'Billing operation could not be completed' });
}

function key(...parts) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function loadBillingConfig(env = process.env) {
  const { BILLING_ENABLED: enabled, STRIPE_SECRET_KEY: secret, STRIPE_WEBHOOK_SECRET: webhook,
    STRIPE_PRICE_ID: priceId, STRIPE_PORTAL_RETURN_URL: returnUrl,
    BILLING_SYNC_INTERVAL_MS: interval, BILLING_MODE: mode = 'test' } = env;
  if (enabled === 'false' || (enabled === undefined &&
      [secret, webhook, priceId, returnUrl, interval, env.BILLING_MODE].every(v => v === undefined))) return;
  const url = typeof returnUrl === 'string' && URL.parse(returnUrl);
  const intervalMs = Number(interval ?? 60000);
  if (enabled !== 'true' || !['test', 'live'].includes(mode) ||
      typeof secret !== 'string' || !secret.startsWith('sk_' + mode + '_') ||
      !/^sk_(test|live)_[A-Za-z0-9]{16,}$/.test(secret) || !/^whsec_[A-Za-z0-9]{16,}$/.test(webhook) ||
      !/^price_[A-Za-z0-9]+$/.test(priceId) || !url || url.username || url.password ||
      (url.protocol !== 'https:' && !(mode === 'test' && url.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(url.hostname))) ||
      !Number.isSafeInteger(intervalMs) || intervalMs < 1000 || intervalMs > 86400000) {
    fail('BILLING_CONFIGURATION_ERROR');
  }
  return Object.freeze(Object.defineProperties({ priceId, returnUrl, intervalMs, live: mode === 'live' },
    { secret: { value: secret }, webhook: { value: webhook } }));
}

function clientFor(config) {
  return new Stripe(config.secret, { timeout: 10000, maxNetworkRetries: 0 });
}

function category(error) {
  if (error?.statusCode === 429 || error?.type === 'StripeRateLimitError') return 'rate_limit';
  if (error?.type === 'StripeConnectionError' || ['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN'].includes(error?.code)) {
    return 'network';
  }
  if (error?.code === 'BILLING_CONFIGURATION_ERROR') return 'configuration';
  if (!error?.statusCode && !error?.type) return 'temporary';
  if (error?.statusCode >= 500 || error?.code === 'idempotency_key_in_use') return 'temporary';
  return 'rejected';
}

async function safe(fn) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ServiceError && Object.hasOwn(statuses, error.code)) fail(error.code);
    if (error?.type?.startsWith?.('Stripe') && category(error) === 'rejected') fail('BILLING_PROVIDER_ERROR');
    fail();
  }
}

async function inspectPrice(stripe, config) {
  const price = await stripe.prices.retrieve(config.priceId, { expand: ['product'] });
  const recurring = price?.recurring;
  const currency = stripeCurrency(price?.currency);
  if (price?.id !== config.priceId || price.livemode !== config.live || price.active !== true ||
      price.product?.active !== true || typeof price.product.name !== 'string' || !price.product.name.trim() ||
      !Number.isSafeInteger(recurring?.interval_count) || recurring.interval_count < 1 || !['licensed', 'metered'].includes(recurring.usage_type) ||
      !['day', 'week', 'month', 'year'].includes(recurring.interval) || !currency ||
      !isUnitAmount(price.unit_amount)) {
    fail('BILLING_CONFIGURATION_ERROR');
  }
  const plan = { priceId: price.id, planName: price.product.name, interval: recurring.interval,
    intervalCount: recurring.interval_count, currency,
    priceCents: price.unit_amount, meter: null };
  if (recurring.usage_type === 'licensed') return plan;
  if (!/^mtr_[a-zA-Z0-9]+$/.test(recurring.meter)) fail('BILLING_CONFIGURATION_ERROR');
  const meter = await stripe.billing.meters.retrieve(recurring.meter);
  const customerKey = meter.customer_mapping?.event_payload_key;
  const valueKey = meter.value_settings?.event_payload_key;
  if (meter.id !== recurring.meter || meter.livemode !== config.live || meter.status !== 'active' ||
      meter.default_aggregation?.formula !== 'sum' || meter.event_time_window != null ||
      meter.customer_mapping?.type !== 'by_id' || !customerKey || !valueKey || customerKey === valueKey ||
      !meter.event_name) fail('BILLING_CONFIGURATION_ERROR');
  plan.meter = { id: meter.id, eventName: meter.event_name, customerKey, valueKey };
  return plan;
}

module.exports = { fail, key, category, safe, loadBillingConfig, clientFor, inspectPrice };
