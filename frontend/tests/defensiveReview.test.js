import { expect, it, vi } from 'vitest';
import { buildApiBaseUrl, createApiClient } from '../src/services/apiClient.js';
import { runMock } from '../src/services/mock/mockHandlers.js';
import { onAccent } from '../src/utils/branding.js';

it.each(['get','delete'])('blocks pending %s feature calls before transport', async method => {
  const fetchImpl = vi.fn();
  const client = createApiClient({ useMocks:false, confirmedOnly:true, fetchImpl });
  await expect(client[method]('/users/123', {tenantSlug:'acme'})).rejects.toMatchObject({
    code:'INTEGRATION_PENDING',
  });
  expect(fetchImpl).not.toHaveBeenCalled();
});

it('rejects malformed base paths and mismatched tenant labels', () => {
  expect(() => buildApiBaseUrl('acme', '/\\wrong')).toThrow();
  expect(() => buildApiBaseUrl('acme', 'https://other.{tenant}.tenantos.local/api')).toThrow();
});

it('never promotes an arbitrary email containing admin', () => {
  localStorage.clear();
  const result = runMock({method:'POST',path:'/auth/login',tenantSlug:'acme',
    body:{email:'admin-helper@example.test',password:'demo'}});
  expect(result.user.role).toBe('Viewer');
});

it('supports dark and light tenant action backgrounds', () => {
  expect(onAccent('#ffffff')).toBe('#000000');
  expect(onAccent('#0f766e')).toBe('#ffffff');
});

it('does not record a cancelled demo response', async () => {
  const controller = new AbortController();
  const record = vi.fn();
  const client = createApiClient({ useMocks:true, sources:{record}, mockRunner:() => {
    controller.abort();
    return {};
  }});
  await expect(client.get('/users', {tenantSlug:'acme', signal:controller.signal}))
    .rejects.toMatchObject({code:'CANCELLED'});
  expect(record).not.toHaveBeenCalled();
});
