'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  validateSubscribe,
  validateReportUsage,
  validatePortal,
  validateInvoiceListQuery,
} = require('../src/validators/billing.validators');

test('validateSubscribe rejects missing email', () => {
  const req = { body: { priceId: 'price_123', successUrl: 'https://x.com/success', cancelUrl: 'https://x.com/cancel' } };
  const calls = [];
  const next = (err) => calls.push(err);
  validateSubscribe(req, {}, next);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].code, 'VALIDATION_ERROR');
});

test('validateSubscribe rejects missing priceId', () => {
  const req = { body: { email: 'a@b.com', successUrl: 'https://x.com/success', cancelUrl: 'https://x.com/cancel' } };
  const calls = [];
  const next = (err) => calls.push(err);
  validateSubscribe(req, {}, next);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].code, 'VALIDATION_ERROR');
});

test('validateSubscribe rejects unknown fields', () => {
  const req = { body: { email: 'a@b.com', priceId: 'price_123', successUrl: 'https://x.com/success', cancelUrl: 'https://x.com/cancel', extra: 'nope' } };
  const calls = [];
  const next = (err) => calls.push(err);
  validateSubscribe(req, {}, next);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].code, 'VALIDATION_ERROR');
});

test('validateSubscribe accepts valid body', () => {
  const req = { body: { email: 'a@b.com', priceId: 'price_123', successUrl: 'https://x.com/success', cancelUrl: 'https://x.com/cancel' } };
  const calls = [];
  const next = () => calls.push('ok');
  validateSubscribe(req, {}, next);
  assert.equal(calls.length, 1);
  assert.equal(calls[0], 'ok');
  assert.equal(req.validated.body.email, 'a@b.com');
  assert.equal(req.validated.body.priceId, 'price_123');
});

test('validateReportUsage rejects missing metric', () => {
  const req = { body: { quantity: 5 } };
  const calls = [];
  const next = (err) => calls.push(err);
  validateReportUsage(req, {}, next);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].code, 'VALIDATION_ERROR');
});

test('validateReportUsage rejects non-string quantity', () => {
  const req = { body: { metric: 'api_calls', quantity: -1 } };
  const calls = [];
  const next = (err) => calls.push(err);
  validateReportUsage(req, {}, next);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].code, 'VALIDATION_ERROR');
});

test('validateReportUsage accepts valid body', () => {
  const req = { body: { metric: 'api_calls', quantity: '5', idempotencyKey: 'key_123' } };
  const calls = [];
  const next = () => calls.push('ok');
  validateReportUsage(req, {}, next);
  assert.equal(calls.length, 1);
  assert.equal(calls[0], 'ok');
  assert.equal(req.validated.body.metric, 'api_calls');
  assert.equal(req.validated.body.quantity, '5');
});

test('validatePortal rejects missing returnUrl', () => {
  const req = { body: {} };
  const calls = [];
  const next = (err) => calls.push(err);
  validatePortal(req, {}, next);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].code, 'VALIDATION_ERROR');
});

test('validateInvoiceListQuery accepts empty query', () => {
  const req = { query: {} };
  const calls = [];
  const next = () => calls.push('ok');
  validateInvoiceListQuery(req, {}, next);
  assert.equal(calls.length, 1);
});
