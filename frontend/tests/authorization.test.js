import { expect, it } from 'vitest';
import { hasPermission, routePermissions } from '../src/utils/authorization.js';
import { resolveDemoUser } from '../src/services/mock/mockHandlers.js';

it.each(['Admin', 'owner', 'unknown', undefined])('ignores unverified live grants for %s', role => {
  expect(hasPermission({ role, permissions: ['billing.read'] }, 'billing.read')).toBe(false);
  expect(hasPermission({ role }, 'billing.read', true)).toBe(false);
});
it.each([['admin', true, true], ['manager', false, true], ['viewer', false, false]])(
  'checks demo %s permissions', (name, billing, invite) => {
    const user = resolveDemoUser({tenantSlug:'acme', email: name + '@acme.tenantos.local'});
    expect(hasPermission(user, routePermissions['/billing'], true)).toBe(billing);
    expect(hasPermission(user, 'users.invite', true)).toBe(invite);
  }
);
