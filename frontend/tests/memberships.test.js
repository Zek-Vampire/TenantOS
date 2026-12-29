import { beforeEach, expect, it, vi } from 'vitest';
import { resolveDemoUser, runMock } from '../src/services/mock/mockHandlers.js';
import { createApiClient } from '../src/services/apiClient.js';

const email = 'shared@example.test';
const invite = (tenantSlug, roleKey) => runMock({
  tenantSlug, method: 'POST', path: '/rbac/users/invitations', body: { email, roleKey },
});
const resolve = tenantSlug => resolveDemoUser({ tenantSlug, email });
beforeEach(() => localStorage.clear());

it('keeps the same identity independent across membership edits', () => {
  const { user } = invite('acme', 'viewer');
  invite('globex', 'manager');
  expect(resolve('acme').role).toBe('Viewer');
  expect(resolve('globex').role).toBe('Manager');
  const rolePatch = body => runMock({ tenantSlug: 'acme', method: 'PATCH', path: '/rbac/memberships/' + user.id + '/role', body });
  const statusPatch = body => runMock({ tenantSlug: 'acme', method: 'PATCH', path: '/rbac/memberships/' + user.id, body });
  rolePatch({roleKey: 'admin'});
  expect(resolve('acme').role).toBe('Admin');
  statusPatch({status: 'suspended'});
  expect(resolve('acme')).toBeNull();
  statusPatch({status: 'active'});
  expect(resolve('acme').role).toBe('Admin');
  runMock({ tenantSlug: 'acme', method: 'DELETE', path: '/rbac/memberships/' + user.id });
  expect(resolve('acme')).toBeNull();
  expect(resolve('globex').role).toBe('Manager');
});

it('rejects duplicate invitations and failed storage writes', () => {
  invite('acme', 'viewer');
  expect(() => invite('acme', 'viewer')).toThrow(/already/);
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error(); });
  try {
    expect(() => invite('globex', 'manager')).toThrow(/could not be saved/);
  } finally {
    spy.mockRestore();
  }
});

it('rejects a duplicate custom role rename', () => {
  expect(() => runMock({tenantSlug:'acme',method:'PATCH',path:'/rbac/roles/role-billing',body:{name:'Viewer'}})).toThrow(/unique/);
});

it('prevents demo membership commands from reaching live transport', async () => {
  const fetchImpl = vi.fn();
  const client = createApiClient({useMocks:false,fetchImpl});
  await expect(client.patch('/users/id', {status:'active'}, {tenantSlug:'acme',mockOnly:true}))
    .rejects.toMatchObject({code:'DEMO_ONLY'});
  expect(fetchImpl).not.toHaveBeenCalled();
});
