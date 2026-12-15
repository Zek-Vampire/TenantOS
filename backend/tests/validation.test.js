'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const {
  validateInput,
  validateBody,
  validateParams,
  validateQuery,
  createValidationMiddleware,
  VALIDATION_ERROR_CODE,
} = require('../src/validators/validation');
const { isValidSlug } = require('../src/utils/tenant-slug');
const errorHandler = require('../src/middleware/error.middleware');

// --- helpers -------------------------------------------------------------

function request(port, { requestPath = '/', method = 'GET', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const allHeaders = { Host: 'tenantos.local', Connection: 'close', ...headers };

    if (body !== undefined) {
      allHeaders['Content-Type'] = 'application/json';
      allHeaders['Content-Length'] = Buffer.byteLength(body);
    }

    const req = http.request(
      { host: '127.0.0.1', port, path: requestPath, method, headers: allHeaders },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, body: parsed, raw });
        });
      }
    );

    req.on('error', reject);

    if (body !== undefined) {
      req.write(body);
    }

    req.end();
  });
}

async function call(expressApp, options) {
  const server = expressApp.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    return await request(server.address().port, options);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function buildMiddlewareApp(routes) {
  const mini = express();
  mini.use(express.json({ limit: '1kb' }));

  for (const [method, routePath, middleware, handler] of routes) {
    mini[method](routePath, middleware, handler || ((req, res) => res.status(200).json({ success: true })));
  }

  mini.use(errorHandler);
  return mini;
}

const emailSlugSchema = {
  email: { required: true, minLength: 3, maxLength: 254 },
  slug: { required: true, slug: true },
};

// --- pure validator ------------------------------------------------------

test('validation: a valid input passes and unknown fields are omitted from the value', () => {
  const input = Object.freeze({ email: 'a@b.co', slug: 'acme-corp', extra: 'ignored' });

  const result = validateInput(input, emailSlugSchema, { rejectUnknownFields: false });

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.value, { email: 'a@b.co', slug: 'acme-corp' });
  assert.equal(input.extra, 'ignored');
});

test('validation: a missing required field is reported with its field name', () => {
  const result = validateInput({ slug: 'acme' }, emailSlugSchema);

  assert.equal(result.valid, false);
  assert.deepEqual(result.errors, ['"email" is required']);
});

test('validation: wrong types are rejected', () => {
  for (const value of [123, true, {}, []]) {
    const result = validateInput({ email: value, slug: 'acme' }, emailSlugSchema);
    assert.equal(result.valid, false);
    assert.equal(result.errors.includes('"email" must be a string'), true, `value: ${JSON.stringify(value)}`);
  }

  const nullRequired = validateInput({ email: null, slug: 'acme' }, emailSlugSchema);
  assert.deepEqual(nullRequired.errors, ['"email" is required']);
});

test('validation: a required string must not be blank', () => {
  for (const value of ['', '   ', '\t\n']) {
    const result = validateInput({ email: value, slug: 'acme' }, emailSlugSchema);
    assert.equal(result.valid, false);
    assert.equal(result.errors[0], '"email" must not be blank');
  }
});

test('validation: length limits are inclusive and report the configured bounds', () => {
  const schema = { name: { required: true, minLength: 2, maxLength: 4 } };

  assert.equal(validateInput({ name: 'ab' }, schema).valid, true);
  assert.equal(validateInput({ name: 'abcd' }, schema).valid, true);
  assert.deepEqual(validateInput({ name: 'a' }, schema).errors, [
    '"name" must be at least 2 characters',
  ]);
  assert.deepEqual(validateInput({ name: 'abcde' }, schema).errors, [
    '"name" must be at most 4 characters',
  ]);
});

test('validation: a pattern rule is applied', () => {
  const schema = { code: { required: true, pattern: /^[A-Z]{3}$/ } };

  assert.equal(validateInput({ code: 'ABC' }, schema).valid, true);
  assert.deepEqual(validateInput({ code: 'abc' }, schema).errors, ['"code" has an invalid format']);
});

test('validation: optional fields may be absent but must have the right type when sent', () => {
  const schema = { nickname: { maxLength: 10 } };

  assert.equal(validateInput({}, schema).valid, true);
  assert.equal(validateInput({ nickname: 'ace' }, schema).valid, true);
  assert.deepEqual(validateInput({ nickname: 5 }, schema).errors, ['"nickname" must be a string']);
});

test('validation: slug validation uses the shared tenant slug rule', () => {
  const schema = { slug: { required: true, slug: true } };
  const validSlugs = ['a', 'acme', 'acme-corp', 'a--b', `${'a'.repeat(63)}`];
  const invalidSlugs = [
    '',
    'ACME',
    'acme_corp',
    '-acme',
    'acme-',
    'acme corp',
    'acme.corp',
    'a'.repeat(64),
  ];

  for (const slug of validSlugs) {
    assert.equal(isValidSlug(slug), true, `shared rule accepts ${slug}`);
    assert.equal(validateInput({ slug }, schema).valid, true, `validator accepts ${slug}`);
  }

  for (const slug of invalidSlugs) {
    assert.equal(isValidSlug(slug), false, `shared rule rejects ${slug}`);
    const result = validateInput({ slug }, schema);
    assert.equal(result.valid, false, `validator rejects ${slug}`);
  }

  assert.deepEqual(validateInput({ slug: 'ACME' }, schema).errors, [
    '"slug" must be a valid tenant slug',
  ]);
});

test('validation: unknown fields are rejected without echoing the field name or value', () => {
  const result = validateInput(
    { email: 'a@b.co', slug: 'acme', unexpected_field: 'secret-value' },
    emailSlugSchema
  );

  assert.equal(result.valid, false);
  assert.deepEqual(result.errors, ['Request contains an unexpected field']);
  assert.equal(result.errors.join(' ').includes('unexpected_field'), false);
  assert.equal(result.errors.join(' ').includes('secret-value'), false);
});

test('validation: non-object input is rejected', () => {
  for (const input of [null, undefined, [], 'text', 42]) {
    const result = validateInput(input, emailSlugSchema);
    assert.equal(result.valid, false);
    assert.deepEqual(result.errors, ['Request data must be a JSON object']);
  }
});

test('validation: invalid schemas are rejected at setup time', () => {
  assert.throws(() => validateInput({}, null), TypeError);
  assert.throws(() => validateInput({}, []), TypeError);
  assert.throws(() => validateInput({}, { name: { type: 'number' } }), TypeError);
  assert.throws(() => validateInput({}, { name: { unknownRule: true } }), TypeError);
  assert.throws(() => validateInput({}, { name: { required: 'yes' } }), TypeError);
  assert.throws(() => validateInput({}, { name: { slug: 'yes' } }), TypeError);
  assert.throws(() => validateInput({}, { name: { minLength: -1 } }), TypeError);
  assert.throws(() => validateInput({}, { name: { minLength: 1.5 } }), TypeError);
  assert.throws(() => validateInput({}, { name: { minLength: 5, maxLength: 2 } }), TypeError);
  assert.throws(() => validateInput({}, { name: { pattern: 'not-a-regexp' } }), TypeError);
  assert.throws(() => validateInput({}, { name: { pattern: /abc/g } }), TypeError);
  assert.throws(() => validateInput({}, { 'bad field': { required: true } }), TypeError);
});

test('validation: invalid options are rejected', () => {
  assert.throws(() => validateInput({}, {}, { rejectUnknownFields: 'yes' }), TypeError);
  assert.throws(() => createValidationMiddleware({}, { source: 'cookies' }), TypeError);
  assert.throws(() => createValidationMiddleware({}, { rejectUnknownFields: 'yes' }), TypeError);
});

// --- middleware integration ---------------------------------------------

const bodySchema = {
  email: { required: true, minLength: 3, maxLength: 10, pattern: /^[^\s@]+@[^\s@]+$/ },
};

const bodyApp = buildMiddlewareApp([
  ['post', '/body', validateBody(bodySchema), (req, res) => res.status(200).json({ success: true, data: { email: req.body.email } })],
]);

test('validation middleware: a valid body reaches the route handler', async () => {
  const response = await call(bodyApp, {
    requestPath: '/body',
    method: 'POST',
    body: JSON.stringify({ email: 'a@b.co' }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { success: true, data: { email: 'a@b.co' } });
});

test('validation middleware: a missing field returns a structured 400 without a stack', async () => {
  const response = await call(bodyApp, {
    requestPath: '/body',
    method: 'POST',
    body: JSON.stringify({}),
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  assert.equal(response.body.error.message, '"email" is required');
  assert.deepEqual(Object.keys(response.body.error).sort(), ['code', 'message']);
  assert.equal(Object.hasOwn(response.body.error, 'stack'), false);
  assert.equal(response.raw.includes('node_modules'), false);
});

test('validation middleware: a request with no body reports missing required fields', async () => {
  const response = await call(bodyApp, {
    requestPath: '/body',
    method: 'POST',
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, VALIDATION_ERROR_CODE);
  assert.equal(response.body.error.message, '"email" is required');
});

test('validation middleware: a wrong type returns 400', async () => {
  const response = await call(bodyApp, {
    requestPath: '/body',
    method: 'POST',
    body: JSON.stringify({ email: 123 }),
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  assert.equal(response.body.error.message, '"email" must be a string');
});

test('validation middleware: an invalid value returns 400 with a safe message', async () => {
  const response = await call(bodyApp, {
    requestPath: '/body',
    method: 'POST',
    body: JSON.stringify({ email: 'no-at' }),
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.message, '"email" has an invalid format');
  assert.equal(response.raw.includes('no-at'), false);
});

test('validation middleware: an unexpected field returns a generic 400', async () => {
  const response = await call(bodyApp, {
    requestPath: '/body',
    method: 'POST',
    body: JSON.stringify({ email: 'a@b.co', role: 'admin-secret' }),
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  assert.equal(response.body.error.message, 'Request contains an unexpected field');
  assert.equal(response.raw.includes('role'), false);
  assert.equal(response.raw.includes('admin-secret'), false);
});

test('validation middleware: malformed JSON is still handled as INVALID_JSON before validation', async () => {
  const response = await call(bodyApp, {
    requestPath: '/body',
    method: 'POST',
    body: '{"email":',
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'INVALID_JSON');
  assert.equal(response.body.error.message, 'Request body contains invalid JSON');
});

const paramsApp = buildMiddlewareApp([
  ['get', '/items/:slug', validateParams({ slug: { required: true, slug: true } })],
]);

test('validation middleware: route params accept a valid slug', async () => {
  const response = await call(paramsApp, { requestPath: '/items/acme-corp' });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { success: true });
});

test('validation middleware: route params reject an invalid slug', async () => {
  const response = await call(paramsApp, { requestPath: '/items/BAD_SLUG' });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  assert.equal(response.body.error.message, '"slug" must be a valid tenant slug');
});

const queryApp = buildMiddlewareApp([
  ['get', '/query', validateQuery({ limit: { required: true, minLength: 1, maxLength: 3, pattern: /^\d+$/ } })],
  [
    'get',
    '/query-open',
    validateQuery({ limit: { required: true, minLength: 1, maxLength: 3 } }, { rejectUnknownFields: false }),
  ],
]);

test('validation middleware: query parameters accept a valid value', async () => {
  const response = await call(queryApp, { requestPath: '/query?limit=10' });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { success: true });
});

test('validation middleware: a missing query parameter returns 400', async () => {
  const response = await call(queryApp, { requestPath: '/query' });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  assert.equal(response.body.error.message, '"limit" is required');
});

test('validation middleware: repeated query parameters are rejected as a wrong type', async () => {
  const response = await call(queryApp, { requestPath: '/query?limit=1&limit=2' });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  assert.equal(response.body.error.message, '"limit" must be a string');
});

test('validation middleware: an excessive query length returns 400', async () => {
  const response = await call(queryApp, { requestPath: '/query?limit=1234' });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  assert.equal(response.body.error.message, '"limit" must be at most 3 characters');
});

test('validation middleware: unknown query parameters are rejected by default and allowed when configured', async () => {
  const rejected = await call(queryApp, { requestPath: '/query?limit=10&extra=1' });
  assert.equal(rejected.status, 400);
  assert.equal(rejected.body.error.message, 'Request contains an unexpected field');

  const allowed = await call(queryApp, { requestPath: '/query-open?limit=10&extra=1' });
  assert.equal(allowed.status, 200);
});

// --- req.validated contract ---------------------------------------------

const validatedApp = buildMiddlewareApp([
  [
    'post',
    '/validated-body',
    validateBody({ email: { required: true, minLength: 3 } }, { rejectUnknownFields: false }),
    (req, res) =>
      res.status(200).json({
        success: true,
        data: {
          validated: req.validated,
          validatedFrozen: Object.isFrozen(req.validated),
          bodyFrozen: Object.isFrozen(req.validated.body),
        },
      }),
  ],
  [
    'get',
    '/validated-combined/:slug',
    [
      validateParams({ slug: { required: true, slug: true } }),
      validateQuery({ limit: { required: true, minLength: 1, maxLength: 3 } }),
    ],
    (req, res) => res.status(200).json({ success: true, data: req.validated }),
  ],
]);

test('validation middleware: req.validated exposes only schema-approved body fields and is frozen', async () => {
  const response = await call(validatedApp, {
    requestPath: '/validated-body',
    method: 'POST',
    body: JSON.stringify({ email: 'a@b.co', extra: 'secret-value' }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.validated, { body: { email: 'a@b.co' } });
  assert.equal(response.body.data.validatedFrozen, true);
  assert.equal(response.body.data.bodyFrozen, true);
  assert.equal(response.raw.includes('extra'), false);
  assert.equal(response.raw.includes('secret-value'), false);
});

test('validation middleware: multiple validated sources merge under req.validated', async () => {
  const response = await call(validatedApp, {
    requestPath: '/validated-combined/acme-corp?limit=10',
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data, {
    params: { slug: 'acme-corp' },
    query: { limit: '10' },
  });
});
