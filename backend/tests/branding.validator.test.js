'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateBranding,
  validateColor,
  validateDisplayName,
  validateLogoUrl,
  validateSupportEmail,
  buildDefaultBranding,
} = require('../src/modules/tenant/branding.validator');
const { ServiceError } = require('../src/utils/service-error');

function assertInvalidBranding(fn, expectedMessagePart) {
  return assert.throws(
    fn,
    (err) => {
      assert.ok(err instanceof ServiceError);
      assert.strictEqual(err.code, 'INVALID_BRANDING_RECORD');
      assert.strictEqual(err.statusCode, 500);
      if (expectedMessagePart !== undefined) {
        assert.ok(err.message.includes(expectedMessagePart));
      }
      return true;
    }
  );
}

// --- 1. Valid complete branding ---

test('valid complete branding is accepted and normalised', () => {
  const result = validateBranding({
    displayName: 'Acme',
    primaryColor: '#2563eb',
    secondaryColor: '#60a5fa',
    logoUrl: 'https://assets.example.com/logo.svg',
    supportEmail: 'support@acme.example',
  });
  assert.deepStrictEqual(result, {
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: 'https://assets.example.com/logo.svg',
    supportEmail: 'support@acme.example',
  });
});

// --- 2 & 3. Valid uppercase / lowercase hex colours ---

test('valid uppercase hex colours are accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#FF0000',
    secondaryColor: '#00FF00',
    logoUrl: '',
    supportEmail: '',
  });
  assert.strictEqual(result.primaryColor, '#FF0000');
  assert.strictEqual(result.secondaryColor, '#00FF00');
});

test('valid lowercase hex colours are accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#ff0000',
    secondaryColor: '#00ff00',
    logoUrl: '',
    supportEmail: '',
  });
  assert.strictEqual(result.primaryColor, '#FF0000');
  assert.strictEqual(result.secondaryColor, '#00FF00');
});

// --- 4 & 5. Invalid colour lengths and non-hex characters ---

test('invalid colour lengths are rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#12345',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FAA',
      logoUrl: '',
      supportEmail: '',
    })
  );
});

test('non-hexadecimal colour characters are rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#GGGGGG',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
});

// --- 6. CSS injection-like strings ---

test('CSS injection-like colour strings are rejected', () => {
  for (const value of [
    'red',
    'rgb(10,20,30)',
    'var(--unknown)',
    'url(example.com)',
    '#12345; background: red',
    'expression(alert(1))',
  ]) {
    assertInvalidBranding(() =>
      validateBranding({
        displayName: 'T',
        primaryColor: value,
        secondaryColor: '#60A5FA',
        logoUrl: '',
        supportEmail: '',
      })
    );
  }
});

// --- 7. Non-string colours ---

test('non-string colours are rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: null,
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: 123,
      logoUrl: '',
      supportEmail: '',
    })
  );
});

// --- 8, 9, 10, 11. Display name validation ---

test('empty display name is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: '',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
});

test('whitespace-only display name is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: '   ',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
});

test('excessively long display name is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'A'.repeat(101),
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
});

test('object-valued display name is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: { _secret: 'private' },
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
});

// --- 12 & 13. Logo URL validation ---

test('valid HTTPS logo URLs are accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: 'https://assets.example.com/logo.svg',
    supportEmail: '',
  });
  assert.strictEqual(result.logoUrl, 'https://assets.example.com/logo.svg');
});

test('empty logo URL is accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  });
  assert.strictEqual(result.logoUrl, '');
});

// --- 14, 15, 16, 17. Disallowed URL schemes and malformed URLs ---

test('disallowed URL schemes are rejected', () => {
  for (const value of [
    'javascript:alert(1)',
    'data:image/svg+xml;base64,abc',
    'file:///etc/passwd',
    'blob:https://example.com/abc',
    'http://assets.example.com/logo.svg',
    '//assets.example.com/logo.svg',
    '/relative/logo.svg',
    'logo.svg',
  ]) {
    assertInvalidBranding(() =>
      validateBranding({
        displayName: 'T',
        primaryColor: '#2563EB',
        secondaryColor: '#60A5FA',
        logoUrl: value,
        supportEmail: '',
      })
    );
  }
});

test('URLs containing embedded credentials are rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'https://user:pass@assets.example.com/logo.svg',
      supportEmail: '',
    })
  );
});

test('malformed URLs are rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'not-a-url',
      supportEmail: '',
    })
  );
});

test('excessively long URLs are rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'https://' + 'a'.repeat(2040) + '.com/',
      supportEmail: '',
    })
  );
});

// --- 18, 19, 20. Support email validation ---

test('valid support email syntax is accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: 'support@acme.example',
  });
  assert.strictEqual(result.supportEmail, 'support@acme.example');
});

test('empty support email is accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  });
  assert.strictEqual(result.supportEmail, '');
});

test('invalid support email syntax is rejected', () => {
  for (const value of ['not-an-email', '@example.com', 'user@', 'user @example.com', 'us\n@example.com']) {
    assertInvalidBranding(() =>
      validateBranding({
        displayName: 'T',
        primaryColor: '#2563EB',
        secondaryColor: '#60A5FA',
        logoUrl: '',
        supportEmail: value,
      })
    );
  }
});

// --- 21. Missing required properties ---

test('missing required branding properties are rejected', () => {
  for (const field of [
    'displayName',
    'primaryColor',
    'secondaryColor',
    'logoUrl',
    'supportEmail',
  ]) {
    const branding = {
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    };
    delete branding[field];
    assertInvalidBranding(() => validateBranding(branding), field);
  }
});

// --- 22. Unexpected branding properties ---

test('unexpected branding properties are rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
      extraField: 'not allowed',
    })
  );
});

// --- 23. Inherited required properties ---

test('inherited required branding properties are rejected', () => {
  const proto = {
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  };
  const record = Object.create(proto);
  assertInvalidBranding(() => validateBranding(record));
});

// --- 24. Null, arrays and malformed objects ---

test('null, arrays and malformed objects are rejected', () => {
  assertInvalidBranding(() => validateBranding(null));
  assertInvalidBranding(() => validateBranding(undefined));
  assertInvalidBranding(() => validateBranding([]));
  assertInvalidBranding(() => validateBranding('not an object'));
  assertInvalidBranding(() => validateBranding(42));
});

// --- 25. Input objects remain unmodified ---

test('input branding object remains unmodified', () => {
  const input = {
    displayName: 'Acme',
    primaryColor: '#2563eb',
    secondaryColor: '#60a5fa',
    logoUrl: 'https://assets.example.com/logo.svg',
    supportEmail: 'support@acme.example',
  };
  const before = JSON.stringify(input);
  validateBranding(input);
  assert.strictEqual(JSON.stringify(input), before);
  // Values are not normalised in place; a new object is returned.
  assert.strictEqual(input.primaryColor, '#2563eb');
  assert.strictEqual(input.secondaryColor, '#60a5fa');
});

// --- buildDefaultBranding ---

test('buildDefaultBranding derives displayName from tenant name', () => {
  const result = buildDefaultBranding('Acme Corporation');
  assert.deepStrictEqual(result, {
    displayName: 'Acme Corporation',
    primaryColor: '#4F46E5',
    secondaryColor: '#0EA5E9',
    logoUrl: '',
    supportEmail: '',
  });
});

test('buildDefaultBranding returns a fresh object each call', () => {
  const a = buildDefaultBranding('Acme');
  const b = buildDefaultBranding('Acme');
  assert.notStrictEqual(a, b);
  assert.deepStrictEqual(a, b);
});

test('buildDefaultBranding uses fallback for missing tenant name', () => {
  const result = buildDefaultBranding('');
  assert.strictEqual(result.displayName, 'Tenant');
});

test('buildDefaultBranding uses fallback for non-string tenant name', () => {
  const result = buildDefaultBranding(null);
  assert.strictEqual(result.displayName, 'Tenant');
});

// --- Logo URL strict validation regressions ---

test('logo URL missing double slashes is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'https:example.com/logo.png',
      supportEmail: '',
    })
  );
});

test('logo URL with leading whitespace is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: ' https://example.com/logo.png',
      supportEmail: '',
    })
  );
});

test('logo URL with trailing whitespace is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'https://example.com/logo.png ',
      supportEmail: '',
    })
  );
});

test('logo URL with raw spaces is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'https://example.com/logo file.png',
      supportEmail: '',
    })
  );
});

test('logo URL with backslash-based form is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'https:\\example.com\\logo.png',
      supportEmail: '',
    })
  );
});

test('logo URL with malformed authority separators is rejected', () => {
  for (const value of [
    'https:/example.com/logo.png',
    'https:////example.com/logo.png',
  ]) {
    assertInvalidBranding(() =>
      validateBranding({
        displayName: 'T',
        primaryColor: '#2563EB',
        secondaryColor: '#60A5FA',
        logoUrl: value,
        supportEmail: '',
      })
    );
  }
});

test('logo URL with raw tabs or control characters is rejected', () => {
  for (const value of [
    'https://example.com/logo\t.png',
    'https://example.com/logo\n.png',
    'https://example.com/\u0001logo.png',
  ]) {
    assertInvalidBranding(() =>
      validateBranding({
        displayName: 'T',
        primaryColor: '#2563EB',
        secondaryColor: '#60A5FA',
        logoUrl: value,
        supportEmail: '',
      })
    );
  }
});

test('logo URL rejects empty user-info authority', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'https://@example.com/logo.png',
      supportEmail: '',
    })
  );
});

test('logo URL with encoded spaces is accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: 'https://example.com/logo%20file.png',
    supportEmail: '',
  });
  assert.strictEqual(result.logoUrl, 'https://example.com/logo%20file.png');
});

test('empty logo URL continues to be accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  });
  assert.strictEqual(result.logoUrl, '');
});

// --- Support email strict validation regressions ---

test('support email exact empty string is accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  });
  assert.strictEqual(result.supportEmail, '');
});

test('support email spaces-only is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '   ',
    })
  );
});

test('support email tabs-only is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '\t\t',
    })
  );
});

test('support email newline-only is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '\n',
    })
  );
});

test('support email with consecutive dots is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: 'a..b@example.com',
    })
  );
});

test('support email with leading dot in local part is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '.user@example.com',
    })
  );
});

test('support email with trailing dot in local part is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: 'user.@example.com',
    })
  );
});

test('support email with invalid domain labels is rejected', () => {
  for (const supportEmail of [
    'user@-x.com',
    'user@x-.com',
    'user@x..com',
    'user@acme!.com',
    'user@acme_company.com',
    'user@acme.123',
  ]) {
    assertInvalidBranding(() =>
      validateBranding({
        displayName: 'T',
        primaryColor: '#2563EB',
        secondaryColor: '#60A5FA',
        logoUrl: '',
        supportEmail,
      })
    );
  }
});

test('support email with multiple @ characters is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: 'a@b@example.com',
    })
  );
});

test('support email valid business address is accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: 'support@acme.example',
  });
  assert.strictEqual(result.supportEmail, 'support@acme.example');
});

test('support email valid plus-addressed email is accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: 'support+billing@acme.example',
  });
  assert.strictEqual(result.supportEmail, 'support+billing@acme.example');
});

test('support email with underscore in the local part is accepted', () => {
  const result = validateBranding({
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: 'tenant_support@acme.example',
  });
  assert.strictEqual(result.supportEmail, 'tenant_support@acme.example');
});

// --- Display name markup validation regressions ---

test('display name with script markup is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: '<script>alert(1)</script>',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
});

test('display name with HTML formatting tags is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: '<b>Acme</b>',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
});

test('display name with image-element markup is rejected', () => {
  assertInvalidBranding(() =>
    validateBranding({
      displayName: '<img src=x onerror=alert(1)>',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    })
  );
});

test('display name with incomplete angle-bracket markup is rejected', () => {
  for (const displayName of ['<script', 'Acme>']) {
    assertInvalidBranding(() =>
      validateBranding({
        displayName,
        primaryColor: '#2563EB',
        secondaryColor: '#60A5FA',
        logoUrl: '',
        supportEmail: '',
      })
    );
  }
});

test('display name ordinary business name is accepted', () => {
  const result = validateBranding({
    displayName: 'Acme Corporation',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  });
  assert.strictEqual(result.displayName, 'Acme Corporation');
});

test('display name with ampersands is accepted', () => {
  const result = validateBranding({
    displayName: 'Acme & Co.',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  });
  assert.strictEqual(result.displayName, 'Acme & Co.');
});

test('display name with international characters is accepted', () => {
  const result = validateBranding({
    displayName: 'Café Múnich',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  });
  assert.strictEqual(result.displayName, 'Café Múnich');
});

// --- buildDefaultBranding validation regressions ---

test('buildDefaultBranding with valid tenant name', () => {
  const result = buildDefaultBranding('Acme Corporation');
  assert.strictEqual(result.displayName, 'Acme Corporation');
});

test('buildDefaultBranding with overlong tenant name uses fallback', () => {
  const result = buildDefaultBranding('x'.repeat(101));
  assert.strictEqual(result.displayName, 'Tenant');
});

test('buildDefaultBranding with tenant name containing markup uses fallback', () => {
  const result = buildDefaultBranding('<script>alert(1)</script>');
  assert.strictEqual(result.displayName, 'Tenant');
});

test('buildDefaultBranding with tenant name containing control characters uses fallback', () => {
  const result = buildDefaultBranding('Acme\nCorp');
  assert.strictEqual(result.displayName, 'Tenant');
});

test('buildDefaultBranding with empty name uses fallback', () => {
  const result = buildDefaultBranding('');
  assert.strictEqual(result.displayName, 'Tenant');
});

test('buildDefaultBranding with malformed non-string names uses fallback', () => {
  for (const tenantName of [null, { name: 'Acme' }, 42]) {
    assert.strictEqual(buildDefaultBranding(tenantName).displayName, 'Tenant');
  }
});

test('default branding passes the standard branding validator', () => {
  const result = buildDefaultBranding('Acme Corporation');
  const validated = validateBranding(result);
  assert.deepStrictEqual(validated, result);
});

test('buildDefaultBranding returns fresh objects on repeated calls', () => {
  const a = buildDefaultBranding('Acme');
  const b = buildDefaultBranding('Acme');
  assert.notStrictEqual(a, b);
  assert.deepStrictEqual(a, b);
});

// --- Error message sanitization regressions ---

test('unexpected ordinary property produces fixed safe message', () => {
  assert.throws(
    () =>
      validateBranding({
        displayName: 'T',
        primaryColor: '#2563EB',
        secondaryColor: '#60A5FA',
        logoUrl: '',
        supportEmail: '',
        extraField: 'not allowed',
      }),
    (err) => {
      assert.ok(err instanceof ServiceError);
      assert.strictEqual(err.code, 'INVALID_BRANDING_RECORD');
      assert.strictEqual(err.statusCode, 500);
      assert.strictEqual(
        err.message,
        'Branding record contains unexpected properties'
      );
      assert.ok(!err.message.includes('extraField'));
      return true;
    }
  );
});

test('unexpected property containing simulated private information is not serialized', () => {
  assert.throws(
    () =>
      validateBranding({
        displayName: 'T',
        primaryColor: '#2563EB',
        secondaryColor: '#60A5FA',
        logoUrl: '',
        supportEmail: '',
        'postgres://admin:secret@db-host:5432/tenants': 'leak',
      }),
    (err) => {
      assert.strictEqual(err.code, 'INVALID_BRANDING_RECORD');
      assert.strictEqual(err.statusCode, 500);
      assert.ok(!err.message.includes('postgres://'));
      assert.ok(!err.message.includes('secret'));
      assert.ok(!err.message.includes('leak'));
      return true;
    }
  );
});

test('prototype-related unexpected property is rejected', () => {
  const proto = {
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
    inheritedExtra: 'should not count',
  };
  const record = Object.create(proto);
  // No own unexpected keys; all required fields missing as own properties.
  assert.throws(
    () => validateBranding(record),
    (err) => {
      assert.strictEqual(err.code, 'INVALID_BRANDING_RECORD');
      assert.strictEqual(err.statusCode, 500);
      return true;
    }
  );
});

test('own __proto__ property is rejected with a fixed message', () => {
  const branding = {
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  };
  Object.defineProperty(branding, '__proto__', {
    value: 'simulated-private-value',
    enumerable: false,
  });
  assert.throws(
    () => validateBranding(branding),
    (err) => {
      assert.strictEqual(err.code, 'INVALID_BRANDING_RECORD');
      assert.strictEqual(err.statusCode, 500);
      assert.strictEqual(err.message, 'Branding record contains unexpected properties');
      assert.ok(!err.message.includes('__proto__'));
      return true;
    }
  );
});

test('non-enumerable unexpected property is rejected', () => {
  const branding = {
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  };
  Object.defineProperty(branding, 'hiddenField', {
    value: 'secret',
    enumerable: false,
    configurable: true,
  });
  assert.throws(
    () => validateBranding(branding),
    (err) => {
      assert.strictEqual(err.code, 'INVALID_BRANDING_RECORD');
      assert.strictEqual(err.statusCode, 500);
      assert.ok(!err.message.includes('hiddenField'));
      return true;
    }
  );
});

test('symbol-keyed unexpected property is rejected', () => {
  const secretSymbol = Symbol('secret');
  const branding = {
    displayName: 'T',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  };
  branding[secretSymbol] = 'leak';
  assert.throws(
    () => validateBranding(branding),
    (err) => {
      assert.strictEqual(err.code, 'INVALID_BRANDING_RECORD');
      assert.strictEqual(err.statusCode, 500);
      assert.ok(!err.message.includes('leak'));
      return true;
    }
  );
});

test('public error serialization excludes unexpected property names', () => {
  let captured;
  try {
    validateBranding({
      displayName: 'T',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
      sensitiveKey: 'do-not-serialize',
    });
  } catch (err) {
    captured = err.toJSON();
  }
  assert.ok(captured);
  assert.strictEqual(captured.error.message, 'Branding record contains unexpected properties');
  assert.ok(!JSON.stringify(captured).includes('sensitiveKey'));
});

