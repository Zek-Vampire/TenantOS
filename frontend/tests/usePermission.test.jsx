import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const state = vi.hoisted(() => ({ user: null }));

vi.mock('../src/contexts/AuthContext.jsx', () => ({
  useAuthContext: () => ({
    can: (permission) =>
      !permission || Boolean(state.user?.permissions?.includes(permission)),
  }),
}));

import { usePermission } from '../src/hooks/usePermission.js';

const ADMIN = {
  role: 'Admin',
  permissions: [
    'users.read',
    'users.invite',
    'users.update',
    'users.remove',
    'roles.read',
    'roles.assign',
    'roles.manage',
    'branding.update',
    'billing.read',
  ],
};

const MANAGER = {
  role: 'Manager',
  permissions: ['users.read', 'users.invite', 'users.update', 'users.remove', 'roles.read', 'roles.assign', 'branding.update'],
};

const VIEWER = { role: 'Viewer', permissions: ['users.read', 'roles.read'] };

function check(permission) {
  return renderHook(() => usePermission(permission)).result.current;
}

describe('usePermission', () => {
  beforeEach(() => {
    state.user = null;
  });

  it('gives Admin every permission', () => {
    state.user = ADMIN;
    expect(check('billing.read')).toBe(true);
    expect(check('roles.manage')).toBe(true);
    expect(check('users.remove')).toBe(true);
  });

  it('keeps billing and role management away from Manager', () => {
    state.user = MANAGER;
    expect(check('users.invite')).toBe(true);
    expect(check('branding.update')).toBe(true);
    expect(check('billing.read')).toBe(false);
    expect(check('roles.manage')).toBe(false);
  });

  it('gives Viewer read-only access', () => {
    state.user = VIEWER;
    expect(check('users.read')).toBe(true);
    expect(check('roles.read')).toBe(true);
    expect(check('users.invite')).toBe(false);
    expect(check('branding.update')).toBe(false);
  });

  it('treats a missing permission as allowed and no user as denied', () => {
    state.user = VIEWER;
    expect(check(undefined)).toBe(true);
    state.user = null;
    expect(check('users.read')).toBe(false);
  });
});
