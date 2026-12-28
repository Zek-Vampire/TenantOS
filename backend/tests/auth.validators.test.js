'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const {
  registerBodySchema,
  loginBodySchema,
  refreshBodySchema,
  logoutBodySchema,
  validateRegister,
  validateLogin,
  validateRefresh,
  validateLogout,
} = require('../src/validators/auth.validators');
const {
  validateInput,
  VALIDATION_ERROR_CODE,
} = require('../src/validators/validation');
const errorHandler = require('../src/middleware/error.middleware');

// --- helpers -------------------------------------------------------------

function request(port, { requestPath = '/', method = 'POST', body, headers = {} } = {}) {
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

function buildAuthApp() {
  const mini = express();
  mini.use(express.json({ limit: '10kb' }));

  const handler = (req, res) =>
    res.status(200).json({
      success: true,
      data: {
        validated: req.validated,
        validatedFrozen: Object.isFrozen(req.validated),
        bodyFrozen: Object.isFrozen(req.validated.body),
      },
    });

  mini.post('/register', validateRegister, handler);
  mini.post('/login', validateLogin, handler);
  mini.post('/refresh', validateRefresh, handler);
  mini.post('/logout', validateLogout, handler);
  mini.use(errorHandler);

  return mini;
}

const authApp = buildAuthApp();
const validBody = {
  email: 'person@example.com',
  password: 'correct horse battery staple',
};

// --- pure validation -----------------------------------------------------

test('auth validators: valid register input passes and values are not modified', () => {
  const password = '  Keep Case And Spaces!  ';
  const input = Object.freeze({
    email: 'Person@Example.COM',
    password,
  });

  const result = validateInput(input, registerBodySchema);

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.value, {
    email: 'Person@Example.COM',
    password,
  });
  assert.equal(result.value.password, password);
  assert.equal(result.value.password.trim(), 'Keep Case And Spaces!');
});

test('auth validators: valid login input passes and the password is unchanged', () => {
  const password = '  login pass  ';
  const result = validateInput(
    { email: 'person@example.com', password },
    loginBodySchema
  );

  assert.equal(result.valid, true);
  assert.deepEqual(result.value, {
    email: 'person@example.com',
    password,
  });
  assert.equal(result.value.password, password);
});

test('auth validators: register and login require email and password', () => {
  for (const schema of [registerBodySchema, loginBodySchema]) {
    assert.deepEqual(validateInput({}, schema).errors, [
      '"email" is required',
      '"password" is required',
    ]);
    assert.deepEqual(validateInput({ email: 'person@example.com' }, schema).errors, [
      '"password" is required',
    ]);
    assert.deepEqual(validateInput({ password: 'password123' }, schema).errors, [
      '"email" is required',
    ]);
  }
});

test('auth validators: email and password must be strings', () => {
  for (const schema of [registerBodySchema, loginBodySchema]) {
    const result = validateInput(
      { email: 123, password: true },
      schema
    );

    assert.equal(result.valid, false);
    assert.deepEqual(result.errors, [
      '"email" must be a string',
      '"password" must be a string',
    ]);
  }
});

test('auth validators: registration rejects invalid email formats without echo', () => {
  const invalidEmails = ['not-an-email', '@b.com', 'a b@c.com', 'a@@b.com'];

  for (const email of invalidEmails) {
    const result = validateInput(
      { email, password: 'password123' },
      registerBodySchema
    );

    assert.equal(result.valid, false, `register schema should reject ${email}`);
    assert.deepEqual(result.errors, ['"email" has an invalid format']);
    assert.equal(result.errors.join(' ').includes(email), false);
  }
});

test('auth validators: login applies only the documented email constraints', () => {
  const nonEmailStrings = ['not-an-email', '@b.com', 'a b@c.com', 'a@@b.com'];

  for (const email of nonEmailStrings) {
    const result = validateInput(
      { email, password: 'password123' },
      loginBodySchema
    );

    assert.equal(result.valid, true, `login schema should accept ${email}`);
    assert.deepEqual(result.value, { email, password: 'password123' });
  }

  assert.deepEqual(
    validateInput({ email: 'a@', password: 'password123' }, loginBodySchema).errors,
    ['"email" must be at least 3 characters']
  );
  assert.deepEqual(
    validateInput(
      { email: `${'a'.repeat(253)}@b`, password: 'password123' },
      loginBodySchema
    ).errors,
    ['"email" must be at most 254 characters']
  );
});

test('auth validators: password length limits are inclusive', () => {
  for (const schema of [registerBodySchema, loginBodySchema]) {
    const tooShort = 'a'.repeat(7);
    const minimum = 'a'.repeat(8);
    const maximum = 'a'.repeat(128);
    const tooLong = 'a'.repeat(129);

    const shortResult = validateInput(
      { email: 'person@example.com', password: tooShort },
      schema
    );
    assert.equal(shortResult.valid, false);
    assert.deepEqual(shortResult.errors, ['"password" must be at least 8 characters']);
    assert.equal(shortResult.errors.join(' ').includes(tooShort), false);

    const minResult = validateInput(
      { email: 'person@example.com', password: minimum },
      schema
    );
    assert.equal(minResult.valid, true);
    assert.equal(minResult.value.password, minimum);

    const maxResult = validateInput(
      { email: 'person@example.com', password: maximum },
      schema
    );
    assert.equal(maxResult.valid, true);
    assert.equal(maxResult.value.password, maximum);

    const longResult = validateInput(
      { email: 'person@example.com', password: tooLong },
      schema
    );
    assert.equal(longResult.valid, false);
    assert.deepEqual(longResult.errors, ['"password" must be at most 128 characters']);
    assert.equal(longResult.errors.join(' ').includes(tooLong), false);
  }
});

test('auth validators: email length limits are inclusive', () => {
  for (const schema of [registerBodySchema, loginBodySchema]) {
    const minimum = 'a@b';
    const maximum = `${'a'.repeat(252)}@b`; // 254 characters

    const tooShort = 'a@';
    const tooLong = `${'a'.repeat(253)}@b`; // 255 characters

    const shortResult = validateInput({ email: tooShort, password: 'password123' }, schema);
    assert.equal(shortResult.valid, false);
    assert.deepEqual(shortResult.errors, ['"email" must be at least 3 characters']);

    const minResult = validateInput({ email: minimum, password: 'password123' }, schema);
    assert.equal(minResult.valid, true);
    assert.equal(minResult.value.email, minimum);

    const maxResult = validateInput({ email: maximum, password: 'password123' }, schema);
    assert.equal(maxResult.valid, true);
    assert.equal(maxResult.value.email, maximum);

    const longResult = validateInput({ email: tooLong, password: 'password123' }, schema);
    assert.equal(longResult.valid, false);
    assert.deepEqual(longResult.errors, ['"email" must be at most 254 characters']);
  }
});

test('auth validators: empty and blank values are rejected with safe messages', () => {
  for (const schema of [registerBodySchema, loginBodySchema]) {
    for (const value of ['', '   ', '\t\n']) {
      const result = validateInput(
        { email: value, password: value },
        schema
      );

      assert.equal(result.valid, false);
      assert.deepEqual(result.errors, [
        '"email" must not be blank',
        '"password" must not be blank',
      ]);
    }
  }
});

test('auth validators: unexpected and privilege fields are rejected without echo', () => {
  const privilegeFields = [
    'tenantId',
    'tenantSlug',
    'role',
    'permissions',
    'isAdmin',
    'isSuperAdmin',
  ];

  for (const schema of [registerBodySchema, loginBodySchema]) {
    for (const field of privilegeFields) {
      const secret = `privilege-${field}-secret`;
      const result = validateInput(
        { ...validBody, [field]: secret },
        schema
      );

      assert.equal(result.valid, false, `schema should reject ${field}`);
      assert.deepEqual(result.errors, ['Request contains an unexpected field']);
      const text = result.errors.join(' ');
      assert.equal(text.includes(field), false);
      assert.equal(text.includes(secret), false);
      assert.equal(text.includes(validBody.password), false);
      assert.equal(text.includes(validBody.email), false);
    }
  }
});

test('auth validators: refresh and logout accept only an empty object', () => {
  for (const schema of [refreshBodySchema, logoutBodySchema]) {
    const emptyResult = validateInput({}, schema);
    assert.equal(emptyResult.valid, true);
    assert.deepEqual(emptyResult.value, {});

    const withField = validateInput({ refreshToken: 'secret-token' }, schema);
    assert.equal(withField.valid, false);
    assert.deepEqual(withField.errors, ['Request contains an unexpected field']);
    assert.equal(withField.errors.join(' ').includes('refreshToken'), false);
    assert.equal(withField.errors.join(' ').includes('secret-token'), false);

    const nonObject = validateInput([], schema);
    assert.equal(nonObject.valid, false);
    assert.deepEqual(nonObject.errors, ['Request data must be a JSON object']);
  }
});

// --- req.validated middleware integration --------------------------------

test('auth middleware: valid register body reaches req.validated unchanged and frozen', async () => {
  const password = '  Keep Me Exactly  ';
  const response = await call(authApp, {
    requestPath: '/register',
    body: JSON.stringify({ email: 'person@example.com', password }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.validated, {
    body: { email: 'person@example.com', password },
  });
  assert.equal(response.body.data.validated.body.password, password);
  assert.equal(response.body.data.validatedFrozen, true);
  assert.equal(response.body.data.bodyFrozen, true);
});

test('auth middleware: valid login body reaches req.validated and is frozen', async () => {
  const response = await call(authApp, {
    requestPath: '/login',
    body: JSON.stringify(validBody),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.validated, {
    body: validBody,
  });
  assert.equal(response.body.data.validatedFrozen, true);
  assert.equal(response.body.data.bodyFrozen, true);
});

test('auth middleware: missing body reports missing required fields without a stack', async () => {
  const response = await call(authApp, {
    requestPath: '/register',
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, VALIDATION_ERROR_CODE);
  assert.equal(response.body.error.message, '"email" is required');
  assert.deepEqual(Object.keys(response.body.error).sort(), ['code', 'message']);
  assert.equal(Object.hasOwn(response.body.error, 'stack'), false);
});

test('auth middleware: registration invalid email and password errors do not echo values', async () => {
  const secretPassword = 'short';
  const invalidEmail = 'not-an-email-secret';

  const emailResponse = await call(authApp, {
    requestPath: '/register',
    body: JSON.stringify({ email: invalidEmail, password: 'password123' }),
  });

  assert.equal(emailResponse.status, 400);
  assert.equal(emailResponse.body.error.code, 'VALIDATION_ERROR');
  assert.equal(emailResponse.body.error.message, '"email" has an invalid format');
  assert.equal(emailResponse.raw.includes(invalidEmail), false);
  assert.equal(emailResponse.raw.includes('password123'), false);

  const passwordResponse = await call(authApp, {
    requestPath: '/register',
    body: JSON.stringify({ email: 'person@example.com', password: secretPassword }),
  });

  assert.equal(passwordResponse.status, 400);
  assert.equal(passwordResponse.body.error.code, 'VALIDATION_ERROR');
  assert.equal(
    passwordResponse.body.error.message,
    '"password" must be at least 8 characters'
  );
  assert.equal(passwordResponse.raw.includes(secretPassword), false);
});

test('auth middleware: login accepts a non-email string within the length limits', async () => {
  const email = 'not-an-email-secret';
  const password = 'password123';
  const response = await call(authApp, {
    requestPath: '/login',
    body: JSON.stringify({ email, password }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.validated, { body: { email, password } });
  assert.equal(response.body.data.validatedFrozen, true);
  assert.equal(response.body.data.bodyFrozen, true);
});

test('auth middleware: client-supplied tenant and privilege fields are rejected', async () => {
  const fields = {
    tenantId: 'tenant-other',
    role: 'admin',
    permissions: ['users:write'],
    isAdmin: true,
  };

  for (const field of Object.keys(fields)) {
    const response = await call(authApp, {
      requestPath: '/register',
      body: JSON.stringify({ ...validBody, [field]: fields[field] }),
    });

    assert.equal(response.status, 400, `register should reject ${field}`);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
    assert.equal(response.body.error.message, 'Request contains an unexpected field');
    assert.equal(response.raw.includes(field), false);
    assert.equal(response.raw.includes(validBody.password), false);
  }
});

test('auth middleware: refresh and logout accept no body or an empty object', async () => {
  for (const requestPath of ['/refresh', '/logout']) {
    const noBody = await call(authApp, { requestPath });
    assert.equal(noBody.status, 200, `${requestPath} should accept no body`);
    assert.deepEqual(noBody.body.data.validated, { body: {} });
    assert.equal(noBody.body.data.validatedFrozen, true);
    assert.equal(noBody.body.data.bodyFrozen, true);

    const emptyObject = await call(authApp, {
      requestPath,
      body: JSON.stringify({}),
    });
    assert.equal(emptyObject.status, 200, `${requestPath} should accept {}`);
    assert.deepEqual(emptyObject.body.data.validated, { body: {} });
  }
});

test('auth middleware: refresh and logout reject unexpected body fields', async () => {
  for (const requestPath of ['/refresh', '/logout']) {
    const secret = `${requestPath}-secret-value`;
    const response = await call(authApp, {
      requestPath,
      body: JSON.stringify({ tenantId: secret }),
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
    assert.equal(response.body.error.message, 'Request contains an unexpected field');
    assert.equal(response.raw.includes('tenantId'), false);
    assert.equal(response.raw.includes(secret), false);
  }
});
