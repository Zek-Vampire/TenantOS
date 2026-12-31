import { ApiError } from '../../services/apiError.js';
import { isValidIsoDate } from '../../utils/format.js';

/**
 * Candidate billing HTTP routes & M2 service projection contracts.
 * - M1 snapshot (origin/Godson @ c180d9b) mounts legacy subscribe/cancel/usage/invoices/portal/webhook.
 * - M2 snapshot (origin/Siddharth @ cc4a30f) publishes Subscription, Usage, and InvoicePage projections.
 * - M4 snapshot (origin/Rojin @ e944d00) provides tenant-scoped billing persistence.
 * `GET /billing/subscription` and `GET /billing/usage` are NOT mounted on origin/Godson yet.
 * `POST /billing/usage` is server-side only (never called from browser views).
 * `POST /billing/webhook` is server-side only (no frontend caller).
 */
export const LIVE_BILLING_ENABLED = false;

export const CANDIDATE_BILLING_ENDPOINTS = Object.freeze({
  subscription: '/api/v1/billing/subscription',
  usage: '/api/v1/billing/usage',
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
  incomplete: { label: 'Incomplete', badge: 'badge--pending' },
  incomplete_expired: { label: 'Incomplete (expired)', badge: 'badge--danger' },
  past_due: { label: 'Past due', badge: 'badge--danger' },
  unpaid: { label: 'Unpaid', badge: 'badge--danger' },
  paused: { label: 'Paused', badge: 'badge--pending' },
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
const isPositiveInt = (value) => Number.isSafeInteger(value) && value >= 1;
const isValidDateValue = (value) => isValidIsoDate(value);

/** Human-readable billing interval label without naive pluralization ("Dayly"). */
export function formatBillingInterval(interval, intervalCount = 1) {
  if (typeof interval !== 'string' || !ALLOWED_INTERVALS.has(interval.trim().toLowerCase())) {
    return 'Interval unavailable';
  }
  const unit = interval.trim().toLowerCase();
  const count = isPositiveInt(intervalCount) ? intervalCount : 1;
  return count === 1 ? `Every ${unit}` : `Every ${count} ${unit}s`;
}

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
 * Strict allowlist normalizer for M2 and legacy demo subscription DTOs.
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
  const intervalCount = isPositiveInt(raw.intervalCount) ? raw.intervalCount : null;
  const status = normalizeSubscriptionStatus(raw.status);
  return {
    ...(isNonEmptyString(raw.id) ? { id: raw.id.trim() } : {}),
    ...(isNonEmptyString(raw.tier) ? { tier: raw.tier.trim() } : {}),
    planName: raw.planName.trim(),
    status,
    priceCents,
    currency,
    interval,
    intervalCount,
    metered: typeof raw.metered === 'boolean' ? raw.metered : null,
    cancelAtPeriodEnd: typeof raw.cancelAtPeriodEnd === 'boolean' ? raw.cancelAtPeriodEnd : null,
    seats: isNonNegativeInt(raw.seats) ? raw.seats : null,
    renewsOn: isValidDateValue(raw.renewsOn) ? raw.renewsOn : null,
    periodStart: isValidDateValue(raw.periodStart) ? raw.periodStart : null,
    periodEnd: isValidDateValue(raw.periodEnd) ? raw.periodEnd : null,
    canceledAt: isValidDateValue(raw.canceledAt) ? raw.canceledAt : null,
    paymentMethod: allowlistedCardSummary(raw.paymentMethod),
  };
}

/**
 * Supports M2's GET /billing/subscription contract where `null` legitimately means
 * the workspace has no subscription yet, while malformed payloads still throw.
 */
export function normalizeNullableSubscription(raw) {
  if (raw === null) return null;
  return normalizeSubscriptionDto(raw);
}

/**
 * Supports both provisional Day 4/5 demo invoice fixtures and published M2
 * InvoicePage rows (`{ id, status, created, amountDue, amountPaid, currency }`).
 * Signed safe-integer amounts are preserved on M2 rows (never coerced to 0).
 * Intentionally strips any unapproved URLs (PDF, hosted invoice links) and raw Stripe internals.
 */
export function normalizeInvoiceDto(raw) {
  if (!isPlainObject(raw)) throw invalidBillingResponse('Malformed invoice record.');
  const id = isNonEmptyString(raw.id) ? raw.id.trim() : isNonEmptyString(raw.reference) ? raw.reference.trim() : '';
  if (!id) throw invalidBillingResponse('Invoice record is missing an identifier.');
  const reference = isNonEmptyString(raw.reference) ? raw.reference.trim() : id;
  const currency = typeof raw.currency === 'string' && CURRENCY_PATTERN.test(raw.currency.trim().toUpperCase())
    ? raw.currency.trim().toUpperCase()
    : null;
  const isM2Shape = Object.hasOwn(raw, 'amountDue') || Object.hasOwn(raw, 'amountPaid') || Object.hasOwn(raw, 'created');
  if (isM2Shape) {
    const amountDue = Number.isSafeInteger(raw.amountDue) ? raw.amountDue : null;
    const amountPaid = Number.isSafeInteger(raw.amountPaid) ? raw.amountPaid : null;
    const created = isValidDateValue(raw.created) ? raw.created : isValidDateValue(raw.date) ? raw.date : null;
    return {
      format: 'm2',
      id,
      reference,
      created,
      date: created,
      periodStart: null,
      periodEnd: null,
      amountDue,
      amountPaid,
      amountCents: null,
      currency,
      status: normalizeInvoiceStatus(raw.status),
    };
  }
  const amountCents = isNonNegativeInt(raw.amountCents) ? raw.amountCents : null;
  return {
    format: 'demo',
    id,
    reference,
    created: null,
    date: isValidDateValue(raw.date) ? raw.date : null,
    periodStart: isValidDateValue(raw.periodStart) ? raw.periodStart : null,
    periodEnd: isValidDateValue(raw.periodEnd) ? raw.periodEnd : null,
    amountDue: null,
    amountPaid: null,
    amountCents,
    currency,
    status: normalizeInvoiceStatus(raw.status),
  };
}

/** Normalizes invoice list envelope while preserving M2's `hasMore` pagination indicator. */
export function normalizeInvoicePageEnvelope(envelope) {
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
  const invoices = rawList.map((raw) => {
    const normalized = normalizeInvoiceDto(raw);
    if (seen.has(normalized.id)) {
      throw invalidBillingResponse('Duplicate invoice identifier in response payload.');
    }
    seen.add(normalized.id);
    return normalized;
  });
  return {
    invoices,
    hasMore: payload?.hasMore === true,
  };
}

export function normalizeInvoiceListEnvelope(envelope) {
  return normalizeInvoicePageEnvelope(envelope).invoices;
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
