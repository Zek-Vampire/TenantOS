'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTenantService } = require('../src/modules/tenant/tenant.service');
const { createTenantIntegration } = require('../src/tenant-integration');

const scope = { tenantId: 'a', slug: 'acme' };
const remove = { ...scope, frontendOrigin: null };
const write = { ...scope, frontendOrigin: 'https://APP.example:443/' };
const safe = { slug: 'acme', name: 'Acme', status: 'active' };
const invalid = { code: 'INVALID_FRONTEND_ORIGIN', statusCode: 400 };
const malformed = { code: 'INVALID_TENANT_RECORD' };

function fixture(update, isDevelopment = false) {
  const record = { ...safe, id: 'a', frontendOrigin: 'https://old.example', _internal: { database: 'private' } };
  const writes = [];
  const normalized = [];
  const service = createTenantService({
    isDevelopment,
    resolveOriginSlug(id) {
      assert.equal(id, 'a');
      return 'acme';
    },
    normalizeFrontendOrigin(value) {
      normalized.push(value);
      return URL.parse(value)?.origin ?? null;
    },
    tenantRepository: {
      findBySlug: () => record,
      updateFrontendOrigin(input) {
        writes.push(input);
        if (update) return update(input);
        const result = { ...record, metadata: 'private' };
        if (input.frontendOrigin === undefined) delete result.frontendOrigin;
        else result.frontendOrigin = input.frontendOrigin;
        return result;
      },
    },
  });
  const integration = createTenantIntegration({ tenantService: service });
  return { record, service, integration, writes, normalized };
}

test('explicit removal preserves public null and sends an own undefined property without normalization', async () => {
  const { service, integration, writes, normalized } = fixture();
  for (const api of [service, integration]) {
    const response = await api.updateFrontendOrigin(remove);
    assert.deepEqual(response, { ...safe, frontendOrigin: null });
    assert.deepEqual(JSON.parse(JSON.stringify(response)), response);
    assert.ok(Object.hasOwn(writes.at(-1), 'frontendOrigin'));
    assert.deepEqual(writes.at(-1), { tenantId: 'a', frontendOrigin: undefined });
  }
  assert.equal(writes.length, 2);
  assert.deepEqual(normalized, []);
});

test('trusted ID resolver and active slug binding apply to both set and removal', async () => {
  const { service, writes } = fixture();
  const adapter = createTenantIntegration({ tenantService: {
    ...service, resolveOriginSlug(id) { assert.equal(id, 'a'); return 'acme'; },
  } });
  for (const frontendOrigin of [write.frontendOrigin, null]) {
    const expected = frontendOrigin === null ? null : 'https://app.example';
    assert.deepEqual(await adapter.updateFrontendOrigin({ tenantId: 'a', frontendOrigin }),
      { ...safe, frontendOrigin: expected });
    assert.deepEqual(writes.at(-1), { tenantId: 'a', frontendOrigin: expected ?? undefined });
  }
  const wrong = createTenantIntegration({ tenantService: { ...service, resolveOriginSlug: () => 'globex' } });
  await assert.rejects(wrong.updateFrontendOrigin({ tenantId: 'a', frontendOrigin: null }), malformed);
  assert.equal(writes.length, 2);
});

test('only own, explicit origin instructions are accepted at both boundaries', async () => {
  const { service, integration, writes } = fixture();
  for (const api of [service, integration]) {
    for (const input of [undefined, null, {}, scope, Object.create(remove), { ...remove, database: 'other' },
      { ...scope, get frontendOrigin() { assert.fail(); } },
      ...[undefined, '', '  ', false, 1, [], {}, 'ftp://app.example', 'not-a-url', 'https://a.example/p',
        'https://a.example/..', 'https://u:p@a.example', 'https://a.example?q', 'https://a.example#f',
        'https://a.example?', 'https://a.example#', 'https://*.example', 'http://acme.localhost:5173']
        .map(frontendOrigin => ({ ...scope, frontendOrigin }))]) {
      await assert.rejects(api.updateFrontendOrigin(input), invalid);
    }
  }
  assert.deepEqual(writes, []);
  const dev = fixture(undefined, true).integration;
  const frontendOrigin = 'http://acme.localhost:5173';
  assert.deepEqual(await dev.updateFrontendOrigin({ ...scope, frontendOrigin }), { ...safe, frontendOrigin });
  await assert.rejects(dev.updateFrontendOrigin({ ...scope, frontendOrigin: 'http://other.localhost' }), invalid);
});

test('set and removal reject invalid identity and lifecycle before writing', async () => {
  for (const operation of [remove, write]) {
    const { service, integration, record, writes } = fixture();
    for (const api of [service, integration]) {
      for (const tenantId of [undefined, '']) {
        await assert.rejects(api.updateFrontendOrigin({ ...operation, tenantId }), { statusCode: 400 });
      }
      await assert.rejects(api.updateFrontendOrigin({ frontendOrigin: operation.frontendOrigin }), { statusCode: 400 });
      await assert.rejects(api.updateFrontendOrigin({ ...operation, slug: 'Bad.slug' }), { code: 'INVALID_TENANT_SLUG' });
      await assert.rejects(api.updateFrontendOrigin({ tenantId: 'a', frontendOrigin: operation.frontendOrigin }));
    }
    for (record.status of ['suspended', 'provisioning']) {
      await assert.rejects(integration.updateFrontendOrigin(operation), { code: 'TENANT_INACTIVE' });
    }
    assert.deepEqual(writes, []);
  }
});

test('post-write receipts must confirm the expected active tenant and exact requested change', async () => {
  for (const operation of [remove, write]) {
    const row = { ...safe, id: 'a', frontendOrigin: operation === remove ? undefined : 'https://app.example' };
    for (const result of [undefined, {}, { ...row, id: 'b' }, { ...row, slug: 'other' }, { ...row, name: '' },
      { ...row, frontendOrigin: 'https://old.example' }, { ...row, frontendOrigin: null },
      { ...row, get frontendOrigin() { assert.fail(); } }]) {
      await assert.rejects(fixture(() => result).service.updateFrontendOrigin(operation), malformed);
    }
    await assert.rejects(fixture(() => ({ ...row, status: 'suspended' })).service.updateFrontendOrigin(operation),
      { code: 'TENANT_INACTIVE' });
    await assert.rejects(fixture(() => null).service.updateFrontendOrigin(operation), { code: 'TENANT_NOT_FOUND' });
    await assert.rejects(fixture(() => { throw Error('private driver'); }).service.updateFrontendOrigin(operation),
      error => error.statusCode === 503 && !JSON.stringify(error).includes('private'));
  }
});

test('adapter rejects partial or inconsistent service responses and strips private metadata', async () => {
  const adapt = result => createTenantIntegration({ tenantService: { updateFrontendOrigin: () => result } });
  const row = { ...safe, frontendOrigin: null, _internal: { database: 'private' }, id: 'a' };
  for (const result of [null, safe, { ...row, name: ' ' }, { ...row, slug: 'other' }, { ...row, id: 'b' },
    { ...row, status: 'inactive' }, { ...row, frontendOrigin: undefined }, { ...row, frontendOrigin: 'https://old.example' }]) {
    await assert.rejects(adapt(result).updateFrontendOrigin(remove), malformed);
  }
  await assert.rejects(adapt(row).updateFrontendOrigin(write), malformed);
  await assert.rejects(adapt({ ...row, frontendOrigin: 'https://other.example' }).updateFrontendOrigin(write), malformed);
  assert.deepEqual(await adapt(row).updateFrontendOrigin(remove), { ...safe, frontendOrigin: null });
});
