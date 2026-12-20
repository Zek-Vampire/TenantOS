import { beforeEach, expect, it, vi } from 'vitest';
import { resolveDemoUser, runMock } from '../src/services/mock/mockHandlers.js';
import { createApiClient } from '../src/services/apiClient.js';

const email = 'shared@example.test';
const invite = (tenantSlug, roleId) => runMock({
  tenantSlug, method: 'POST', path: '/users/invitations', body: { email, roleId },
});
const resolve = tenantSlug => resolveDemoUser({ tenantSlug, email });
beforeEach(() => localStorage.clear());

it('keeps the same identity independent across membership edits', () => {
  const { user } = invite('acme', 'role-viewer');
  invite('globex', 'role-manager');
  expect(resolve('acme').role).toBe('Viewer');
  expect(resolve('globex').role).toBe('Manager');
  const patch = body => runMock({ tenantSlug: 'acme', method: 'PATCH', path: '/users/' + user.id, body });
  patch({roleId: 'role-admin'});
  expect(resolve('acme').role).toBe('Admin');
  patch({status: 'suspended'});
  expect(resolve('acme')).toBeNull();
  patch({status: 'active'});
  expect(resolve('acme').role).toBe('Admin');
  runMock({ tenantSlug: 'acme', method: 'DELETE', path: '/users/' + user.id });
  expect(resolve('acme')).toBeNull();
  expect(resolve('globex').role).toBe('Manager');
});

it('rejects duplicate invitations and failed storage writes', () => {
  invite('acme', 'role-viewer');
  expect(() => invite('acme', 'role-viewer')).toThrow(/already/);
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error(); });
  try {
    expect(() => invite('globex', 'role-manager')).toThrow(/could not be saved/);
  } finally {
    spy.mockRestore();
  }
});

it('rejects a duplicate custom role rename', () => {
  expect(() => runMock({tenantSlug:'acme',method:'PUT',path:'/roles/role-billing',body:{name:'Viewer'}})).toThrow(/unique/);
});

it('prevents demo membership commands from reaching live transport', async () => {
  const fetchImpl = vi.fn();
  const client = createApiClient({useMocks:false,fetchImpl});
  await expect(client.patch('/users/id', {status:'active'}, {tenantSlug:'acme',mockOnly:true}))
    .rejects.toMatchObject({code:'DEMO_ONLY'});
  expect(fetchImpl).not.toHaveBeenCalled();
});
