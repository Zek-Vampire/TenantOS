import { ApiError } from '../../services/apiError.js';
import { isValidIsoDate } from '../../utils/format.js';

/**
 * Candidate billing HTTP routes observed on origin/Godson (2a40498edacc4aa28eec5d737a53cd7b7d18d330).
 * These are CANDIDATE paths only — NOT approved shared live contracts.
 * `GET /billing/subscription` and `GET /billing/usage` do not exist on origin/Godson yet.
 * `POST /billing/usage` is a usage-reporting mutation (never called from browser views).
 * `POST /billing/webhook` is server-side only (no frontend caller).
 */
export const LIVE_BILLING_ENABLED = false;

export const CANDIDATE_BILLING_ENDPOINTS = Object.freeze({
  subscribe: '/api/v1/billing/subscribe',
  cancel: '/api/v1/billing/cancel',
  reportUsage: '/api/v1/billing/usage',
  invoices: '/api/v1/billing/invoices',
  portal: '/api/v1/billing/portal',
  // Server-side Stripe webhook only — listed for contract tracking, never called from browser.
  webhookServerOnly: '/api/v1/billing/webhook',
});

export const SUBSCRIPTION_STATUS_META = Object.freeze({
  active: { label: 'Active', badge: 'badge--active' },
  trialing: { label: 'Trialing', badge: 'badge--pending' },
  past_due: { label: 'Past due', badge: 'badge--danger' },
  canceled: { label: 'Canceled', badge: 'badge--danger' },
  cancelled: { label: 'Canceled', badge: 'badge--danger' },
  unavailable: { label: 'Unavailable', badge: '' },
  unknown: { label: 'Unknown status', badge: '' },
});

export const INVOICE_STATUS_META = Object.freeze({
  paid: { label: 'Paid', badge: 'badge--active' },
  open: { label: 'Open', badge: 'badge--pending' },
  draft: { label: 'Draft', badge: '' },
  void: { label: 'Void', badge: '' },
  uncollectible: { label: 'Uncollectible', badge: 'badge--danger' },
  pending: { label: 'Pending', badge: 'badge--pending' },
  unknown: { label: 'Unknown', badge: '' },
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const ALLOWED_INTERVALS = new Set(['month', 'year', 'week', 'day']);
const DEFAULT_STRIPE_PORTAL_HOSTS = Object.freeze(['billing.stripe.com', 'checkout.stripe.com']);

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
const isNonNegativeInt = (value) => Number.isSafeInteger(value) && value >= 0;
const isValidDateValue = (value) => isValidIsoDate(value);

export function normalizeSubscriptionStatus(status) {
  if (!isNonEmptyString(status)) return 'unknown';
  const normalized = status.trim().toLowerCase();
  if (normalized === 'cancelled') return 'canceled';
  return Object.hasOwn(SUBSCRIPTION_STATUS_META, normalized) ? normalized : 'unknown';
}

export function getSubscriptionStatusMeta(status) {
  const key = normalizeSubscriptionStatus(status);
  return { key, ...SUBSCRIPTION_STATUS_META[key] };
}

export function normalizeInvoiceStatus(status) {
  if (!isNonEmptyString(status)) return 'unknown';
  const normalized = status.trim().toLowerCase();
  return Object.hasOwn(INVOICE_STATUS_META, normalized) ? normalized : 'unknown';
}

export function getInvoiceStatusMeta(status) {
  const key = normalizeInvoiceStatus(status);
  return { key, ...INVOICE_STATUS_META[key] };
}

function allowlistedCardSummary(card) {
  if (!isPlainObject(card)) return null;
  if (!isNonEmptyString(card.brand) || !/^\d{4}$/.test(String(card.last4 ?? ''))) return null;
  return { brand: card.brand.trim().slice(0, 32), last4: String(card.last4) };
}

function invalidBillingResponse(message) {
  return new ApiError({
    status: 502,
    code: 'INVALID_BILLING_RESPONSE',
    message,
    retryable: false,
  });
}

/**
 * Strict allowlist normalizer for candidate subscription DTOs.
 * Never passes raw Stripe objects into UI and never turns missing amounts into zero.
 */
export function normalizeSubscriptionDto(raw) {
  if (!isPlainObject(raw)) throw invalidBillingResponse('Malformed subscription payload.');
  if (!isNonEmptyString(raw.planName)) throw invalidBillingResponse('Subscription is missing a plan name.');
  const currency = typeof raw.currency === 'string' && CURRENCY_PATTERN.test(raw.currency.trim().toUpperCase())
    ? raw.currency.trim().toUpperCase()
    : null;
  const priceCents = isNonNegativeInt(raw.priceCents) ? raw.priceCents : null;
  const interval = typeof raw.interval === 'string' && ALLOWED_INTERVALS.has(raw.interval.trim().toLowerCase())
    ? raw.interval.trim().toLowerCase()
    : null;
  const status = normalizeSubscriptionStatus(raw.status);
  return {
    ...(isNonEmptyString(raw.id) ? { id: raw.id.trim() } : {}),
    ...(isNonEmptyString(raw.tier) ? { tier: raw.tier.trim() } : {}),
    planName: raw.planName.trim(),
    status,
    priceCents,
    currency,
    interval,
    seats: isNonNegativeInt(raw.seats) ? raw.seats : null,
    renewsOn: isValidDateValue(raw.renewsOn) ? raw.renewsOn : null,
    periodEnd: isValidDateValue(raw.periodEnd) ? raw.periodEnd : null,
    canceledAt: isValidDateValue(raw.canceledAt) ? raw.canceledAt : null,
    paymentMethod: allowlistedCardSummary(raw.paymentMethod),
  };
}

/**
 * Provisional invoice DTO normalizer.
 * Intentionally strips any unapproved URLs (PDF, hosted invoice links) and raw Stripe internals.
 */
export function normalizeInvoiceDto(raw) {
  if (!isPlainObject(raw)) throw invalidBillingResponse('Malformed invoice record.');
  const id = isNonEmptyString(raw.id) ? raw.id.trim() : isNonEmptyString(raw.reference) ? raw.reference.trim() : '';
  if (!id) throw invalidBillingResponse('Invoice record is missing an identifier.');
  const reference = isNonEmptyString(raw.reference) ? raw.reference.trim() : id;
  const amountCents = isNonNegativeInt(raw.amountCents) ? raw.amountCents : null;
  const currency = typeof raw.currency === 'string' && CURRENCY_PATTERN.test(raw.currency.trim().toUpperCase())
    ? raw.currency.trim().toUpperCase()
    : null;
  return {
    id,
    reference,
    date: isValidDateValue(raw.date) ? raw.date : null,
    periodStart: isValidDateValue(raw.periodStart) ? raw.periodStart : null,
    periodEnd: isValidDateValue(raw.periodEnd) ? raw.periodEnd : null,
    amountCents,
    currency,
    status: normalizeInvoiceStatus(raw.status),
  };
}

export function normalizeInvoiceListEnvelope(envelope) {
  const payload = isPlainObject(envelope) && envelope.success === true && isPlainObject(envelope.data)
    ? envelope.data
    : envelope;
  const rawList = Array.isArray(payload?.invoices)
    ? payload.invoices
    : Array.isArray(payload?.items)
      ? payload.items
      : null;
  if (!rawList) throw invalidBillingResponse('Malformed invoice list response envelope.');
  const seen = new Set();
  return rawList.map((raw) => {
    const normalized = normalizeInvoiceDto(raw);
    if (seen.has(normalized.id)) {
      throw invalidBillingResponse('Duplicate invoice identifier in response payload.');
    }
    seen.add(normalized.id);
    return normalized;
  });
}

/**
 * Validates redirect / return URLs before any future Stripe checkout or portal navigation.
 * Requires HTTPS, forbids embedded credentials, and checks an explicit host allowlist.
 */
export function validateRedirectUrl(rawUrl, { allowedHosts = DEFAULT_STRIPE_PORTAL_HOSTS } = {}) {
  if (!isNonEmptyString(rawUrl)) {
    throw new ApiError({ status: 400, code: 'UNSAFE_REDIRECT_URL', message: 'Redirect URL is required.' });
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ApiError({ status: 400, code: 'UNSAFE_REDIRECT_URL', message: 'Redirect URL is malformed.' });
  }
  if (parsed.protocol !== 'https:') {
    throw new ApiError({ status: 400, code: 'UNSAFE_REDIRECT_URL', message: 'Redirect URL must use HTTPS.' });
  }
  if (parsed.username || parsed.password) {
    throw new ApiError({ status: 400, code: 'UNSAFE_REDIRECT_URL', message: 'Redirect URL must not contain credentials.' });
  }
  const normalizedHost = parsed.hostname.toLowerCase();
  const normalizedAllowlist = (Array.isArray(allowedHosts) ? allowedHosts : []).map((h) => String(h).trim().toLowerCase()).filter(Boolean);
  if (!normalizedAllowlist.length || !normalizedAllowlist.includes(normalizedHost)) {
    throw new ApiError({ status: 400, code: 'UNSAFE_REDIRECT_URL', message: 'Redirect destination host is not allowlisted.' });
  }
  return parsed.toString();
}

/**
 * Prepares the candidate POST /api/v1/billing/subscribe request payload.
 * Never accepts tenantId or raw card details.
 */
export function buildSubscribePayload(input = {}, { allowedHosts = [] } = {}) {
  if (!isPlainObject(input) || Object.hasOwn(input, 'tenantId')) {
    throw new ApiError({ status: 400, code: 'INVALID_BILLING_INPUT', message: 'Invalid subscription request.' });
  }
  const email = isNonEmptyString(input.email) ? input.email.trim().toLowerCase() : '';
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    throw new ApiError({ status: 400, code: 'INVALID_BILLING_INPUT', message: 'Enter a valid billing email address.' });
  }
  const priceId = isNonEmptyString(input.priceId) ? input.priceId.trim() : '';
  if (!priceId || priceId.length > 255) {
    throw new ApiError({ status: 400, code: 'INVALID_BILLING_INPUT', message: 'A valid approved priceId is required.' });
  }
  const successUrl = validateRedirectUrl(input.successUrl, { allowedHosts });
  const cancelUrl = validateRedirectUrl(input.cancelUrl, { allowedHosts });
  return {
    email,
    priceId,
    successUrl,
    cancelUrl,
    ...(isNonEmptyString(input.name) ? { name: input.name.trim().slice(0, 120) } : {}),
  };
}

/**
 * Prepares the candidate POST /api/v1/billing/portal request payload.
 * Never accepts tenantId from browser input.
 */
export function buildPortalPayload(input = {}, { allowedHosts = [] } = {}) {
  if (!isPlainObject(input) || Object.hasOwn(input, 'tenantId')) {
    throw new ApiError({ status: 400, code: 'INVALID_BILLING_INPUT', message: 'Invalid portal request.' });
  }
  const returnUrl = validateRedirectUrl(input.returnUrl, { allowedHosts });
  return { returnUrl };
}

function assertLiveBillingEnabled(operationName = 'This billing action') {
  if (!LIVE_BILLING_ENABLED) {
    throw new ApiError({
      status: 501,
      code: 'BILLING_CONTRACT_PENDING',
      message: `${operationName} is unavailable until the live billing contract is approved. No request was sent.`,
      retryable: false,
      source: 'live',
    });
  }
}

/**
 * Gated live Stripe billing adapter following the Day 3 RBAC adapter pattern.
 * Remains inert while `LIVE_BILLING_ENABLED === false`. Never falls back to mocks.
 */
export const gatedLiveBillingAdapter = Object.freeze({
  enabled: LIVE_BILLING_ENABLED,
  subscribe: async () => { assertLiveBillingEnabled('Subscription checkout'); },
  cancel: async () => { assertLiveBillingEnabled('Subscription cancellation'); },
  openPortal: async () => { assertLiveBillingEnabled('Customer portal'); },
  listInvoices: async () => { assertLiveBillingEnabled('Live invoice listing'); },
  reportUsage: async () => {
    throw new ApiError({
      status: 403,
      code: 'SERVER_ONLY_OPERATION',
      message: 'Usage metering is a server-side responsibility and is never sent from the browser.',
      retryable: false,
      source: 'live',
    });
  },
});
