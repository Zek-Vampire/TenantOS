import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tenant: {
    slug: 'acme',
    usingMocks: true,
    tenantSearch: '',
    baseDomain: 'tenantos.local',
    workspaceHost: 'acme.tenantos.local',
    status: 'ready',
    error: null,
    tenant: { name: 'Acme', status: 'active' },
    branding: {
      displayName: 'Acme',
      primaryColor: '#2563eb',
      secondaryColor: '#38bdf8',
      logoUrl: '',
    },
    reloadTenant: vi.fn(),
    updateBranding: vi.fn(),
  },
  auth: {
    user: {
      id: 'usr-admin',
      name: 'Ada Okafor',
      email: 'admin@acme.tenantos.local',
      role: 'Admin',
      permissions: ['users.read', 'users.update', 'users.invite', 'roles.assign', 'roles.read', 'branding.update'],
    },
    can: vi.fn(() => true),
  },
  usersService: {
    getUsers: vi.fn(),
    inviteUser: vi.fn(),
    updateUserRole: vi.fn(),
    updateMembership: vi.fn(),
    removeUser: vi.fn(),
  },
  rolesService: {
    getRoles: vi.fn(),
  },
}));

vi.mock('../src/hooks/useTenant.js', () => ({ useTenant: () => mocks.tenant }));
vi.mock('../src/contexts/AuthContext.jsx', () => ({ useAuthContext: () => mocks.auth }));
vi.mock('../src/hooks/usePermission.js', () => ({ usePermission: (p) => mocks.auth.can(p) }));
vi.mock('../src/features/users/services/users.service.js', () => ({ usersService: mocks.usersService }));
vi.mock('../src/features/roles/services/roles.service.js', () => ({ rolesService: mocks.rolesService }));

import UsersPage from '../src/features/users/pages/UsersPage.jsx';
import InviteUserDialog from '../src/features/users/components/InviteUserDialog.jsx';
import FeatureFlagsPanel from '../src/features/branding/components/FeatureFlagsPanel.jsx';
import { ToastProvider } from '../src/components/ToastProvider.jsx';
import {
  LIVE_RBAC_ENABLED,
  buildMembershipAssignmentPayload,
  gatedLiveRbacAdapter,
  isConflictOrStaleError,
  normalizeMembershipDto,
  normalizeMembershipListEnvelope,
  normalizePermissionCatalogueEnvelope,
  normalizeRoleDto,
  normalizeRoleListEnvelope,
  rbacErrorMessage,
} from '../src/features/roles/rbacContract.js';
import { runMock } from '../src/services/mock/mockHandlers.js';
import { getTenantDb, saveTenantDb } from '../src/services/mock/mockDb.js';
import { hasPermission } from '../src/utils/authorization.js';

const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true };

const BASE_ROLES = [
  { id: 'role-admin', key: 'admin', name: 'Admin', description: 'Full access', isSystem: true, isActive: true, revision: 0, permissions: [] },
  { id: 'role-manager', key: 'manager', name: 'Manager', description: 'Team manager', isSystem: true, isActive: true, revision: 0, permissions: [] },
  { id: 'role-viewer', key: 'viewer', name: 'Viewer', description: 'Read-only', isSystem: true, isActive: true, revision: 0, permissions: [] },
  { id: 'role-billing', key: 'billing_manager', name: 'Billing Manager', description: 'Custom billing access', isSystem: false, isActive: true, revision: 1, permissions: ['billing.read'] },
  { id: 'role-inactive', key: 'legacy_ops', name: 'Legacy Ops', description: 'Inactive role', isSystem: false, isActive: false, revision: 2, permissions: [] },
];

const BASE_USERS = [
  { id: 'usr-admin', name: 'Ada Okafor', email: 'admin@acme.tenantos.local', roleId: 'role-admin', role: 'Admin', status: 'active', revision: 0, lastActiveAt: '2026-12-10T10:00:00Z' },
  { id: 'usr-3', name: 'Chidi Mensah', email: 'viewer@acme.tenantos.local', roleId: 'role-viewer', role: 'Viewer', status: 'active', revision: 0, lastActiveAt: '2026-12-09T10:00:00Z' },
  { id: 'usr-4', name: 'Dana Ruiz', email: 'billing@acme.tenantos.local', roleId: 'role-billing', role: 'Billing Manager', status: 'invited', revision: 0, lastActiveAt: null },
  { id: 'usr-5', name: 'Eli Stone', email: 'suspended@acme.tenantos.local', roleId: 'role-viewer', role: 'Viewer', status: 'suspended', revision: 1, lastActiveAt: '2026-12-01T10:00:00Z' },
];

function polyfillDialog() {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
  }
}

function renderUsersPage() {
  return render(
    <MemoryRouter future={routerFuture}>
      <ToastProvider>
        <UsersPage filter="" onFilter={() => {}} />
      </ToastProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  polyfillDialog();
  mocks.tenant.slug = 'acme';
  mocks.tenant.usingMocks = true;
  mocks.auth.can.mockReturnValue(true);
  mocks.usersService.getUsers.mockResolvedValue({ items: BASE_USERS, total: BASE_USERS.length });
  mocks.rolesService.getRoles.mockResolvedValue({ items: BASE_ROLES });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Day 3 RBAC contract normalization & gated adapter', () => {
  it('normalizes candidate Role, Membership, and Permission catalogue DTOs strictly without fabricating fields', () => {
    const roles = normalizeRoleListEnvelope({
      success: true,
      data: {
        roles: [
          { _id: 'role_1', key: 'support_lead', name: 'Support Lead', description: 'Handles tickets', isSystem: false, isActive: true, revision: 2, deletedAt: null },
        ],
      },
    });
    expect(roles).toEqual([
      { id: 'role_1', _id: 'role_1', key: 'support_lead', name: 'Support Lead', description: 'Handles tickets', isSystem: false, isActive: true, revision: 2, deletedAt: null },
    ]);

    // Missing revision stays absent (never fabricated as 0). Missing email/name stay absent.
    const memberships = normalizeMembershipListEnvelope({
      success: true,
      data: { memberships: [{ userId: 'u-1', role: 'viewer', status: 'active' }] },
    });
    expect(memberships).toEqual([{ userId: 'u-1', role: 'viewer', status: 'active' }]);
    expect(Object.hasOwn(memberships[0], 'revision')).toBe(false);
    expect(Object.hasOwn(memberships[0], 'email')).toBe(false);

    // Godson catalogue without IDs flags hasIds: false.
    const catalogue = normalizePermissionCatalogueEnvelope({
      success: true,
      data: { permissions: [{ key: 'users.read', resource: 'users', action: 'read' }] },
    });
    expect(catalogue.hasIds).toBe(false);

    // Malformed envelopes reject cleanly.
    expect(() => normalizeRoleDto({ _id: 'r1', key: 'BAD KEY', name: 'Bad', isSystem: false, isActive: true, revision: 0 })).toThrow();
    expect(() => normalizeMembershipDto({ userId: 'u-1', role: 'viewer', status: 'invited' })).toThrow();
    expect(() => normalizeMembershipDto({ userId: 'u-1', role: 'viewer', status: 'active', revision: -1 })).toThrow();
    expect(() => normalizeRoleListEnvelope({ success: true, data: {} })).toThrow();
  });

  it('keeps the live RBAC adapter strictly gated with no mock fallback and builds safe payloads', async () => {
    expect(LIVE_RBAC_ENABLED).toBe(false);
    await expect(gatedLiveRbacAdapter.listRoles()).rejects.toMatchObject({ code: 'RBAC_CONTRACT_PENDING', source: 'live' });
    await expect(gatedLiveRbacAdapter.assignRole()).rejects.toMatchObject({ code: 'RBAC_CONTRACT_PENDING', source: 'live' });
    await expect(gatedLiveRbacAdapter.removePermission()).rejects.toMatchObject({ code: 'RBAC_CONTRACT_PENDING', source: 'live' });

    expect(buildMembershipAssignmentPayload({ roleKey: 'manager', expectedRole: 'viewer', expectedRevision: 0, includeStringRevision: true }))
      .toEqual({ role: 'manager', expectedRole: 'viewer', expectedRevision: '0' });
    expect(() => buildMembershipAssignmentPayload({ roleKey: 'owner', expectedRole: 'viewer' }))
      .toThrow(expect.objectContaining({ code: 'ROLE_PROTECTED' }));
    expect(() => buildMembershipAssignmentPayload({ roleKey: 'manager', expectedRole: 'owner' }))
      .toThrow(expect.objectContaining({ code: 'ROLE_PROTECTED' }));
  });

  it('maps all 10 RBAC error codes to safe messages and flags conflict codes for reload', () => {
    const codes = [
      'MEMBERSHIP_ROLE_CONFLICT',
      'MEMBERSHIP_REVISION_CONFLICT',
      'ROLE_NOT_FOUND',
      'MEMBERSHIP_NOT_FOUND',
      'ROLE_PROTECTED',
      'MEMBERSHIP_INACTIVE',
      'INSUFFICIENT_AUTHORITY',
      'PERMISSION_DENIED',
      'INVALID_RBAC_INPUT',
      'AUTHORIZATION_SERVICE_ERROR',
    ];
    for (const code of codes) {
      const msg = rbacErrorMessage({ code, message: 'internal stack leak' });
      expect(msg.length).toBeGreaterThan(10);
      expect(msg).not.toContain('internal stack leak');
    }
    expect(isConflictOrStaleError({ code: 'MEMBERSHIP_ROLE_CONFLICT' })).toBe(true);
    expect(isConflictOrStaleError({ code: 'MEMBERSHIP_REVISION_CONFLICT' })).toBe(true);
    expect(isConflictOrStaleError({ code: 'ROLE_PROTECTED' })).toBe(false);
  });
});

describe('Day 3 membership role assignment & conflict recovery', () => {
  it('requires explicit confirmation before assigning a custom role and allows cancelling safely', async () => {
    mocks.usersService.updateUserRole.mockResolvedValue({ user: { ...BASE_USERS[1], roleId: 'role-billing', role: 'Billing Manager' } });
    renderUsersPage();

    const select = await screen.findByLabelText('Role for viewer@acme.tenantos.local');
    // Inactive role must never appear in assignment options.
    expect(select.textContent).not.toContain('Legacy Ops');
    // Immutable key is shown alongside custom role name.
    expect(select.textContent).toContain('Billing Manager (billing_manager)');
    // Self and suspended members have no editable role dropdown.
    expect(screen.queryByLabelText('Role for admin@acme.tenantos.local')).toBeNull();
    expect(screen.queryByLabelText('Role for suspended@acme.tenantos.local')).toBeNull();

    // Cancel leaves role unchanged and never calls updateUserRole.
    fireEvent.change(select, { target: { value: 'role-billing' } });
    expect(screen.getByRole('heading', { name: 'Confirm role change?' })).toBeTruthy();
    expect(mocks.usersService.updateUserRole).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: 'Confirm role change?' })).toBeNull();
    expect(mocks.usersService.updateUserRole).not.toHaveBeenCalled();

    // Confirm submits once with exact tenant-local roleId and original expectedRole key.
    fireEvent.change(select, { target: { value: 'role-billing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign role' }));
    await waitFor(() =>
      expect(mocks.usersService.updateUserRole).toHaveBeenCalledWith('usr-3', 'role-billing', 'acme', 'viewer')
    );
    expect(mocks.usersService.updateUserRole).toHaveBeenCalledTimes(1);
  });

  it('halts on MEMBERSHIP_REVISION_CONFLICT, reloads records, and never silently retries', async () => {
    mocks.usersService.updateUserRole.mockRejectedValueOnce({ code: 'MEMBERSHIP_REVISION_CONFLICT', message: 'secret detail' });
    renderUsersPage();

    const select = await screen.findByLabelText('Role for viewer@acme.tenantos.local');
    fireEvent.change(select, { target: { value: 'role-manager' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign role' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('updated elsewhere');
    expect(alert.textContent).not.toContain('secret detail');
    expect(mocks.usersService.updateUserRole).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mocks.usersService.getUsers.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('enforces owner protection, inactive role, suspended member, revision conflict, same-role no-op, and cross-tenant isolation in mockHandlers', () => {
    const acmeDb = getTenantDb('acme');
    acmeDb.roles.push({
      id: 'role-owner', key: 'owner', name: 'Owner', isSystem: true, isActive: true, revision: 0, permissions: [],
    });
    acmeDb.users.push({
      id: 'usr-owner', name: 'Owner User', email: 'owner@acme.tenantos.local', roleId: 'role-owner', role: 'Owner', status: 'active', revision: 0,
    });
    acmeDb.users.push({
      id: 'usr-susp', name: 'Suspended User', email: 'susp@acme.tenantos.local', roleId: 'role-viewer', role: 'Viewer', status: 'suspended', revision: 1,
    });
    saveTenantDb('acme', acmeDb);

    // Owner assignment & demotion blocked.
    expect(() => runMock({ method: 'PATCH', path: '/users/usr-3', body: { roleId: 'role-owner', expectedRole: 'viewer' }, tenantSlug: 'acme' }))
      .toThrow(expect.objectContaining({ code: 'ROLE_PROTECTED' }));
    expect(() => runMock({ method: 'PATCH', path: '/users/usr-owner', body: { roleId: 'role-manager', expectedRole: 'owner' }, tenantSlug: 'acme' }))
      .toThrow(expect.objectContaining({ code: 'ROLE_PROTECTED' }));

    // Suspended membership blocked.
    expect(() => runMock({ method: 'PATCH', path: '/users/usr-susp', body: { roleId: 'role-manager', expectedRole: 'viewer' }, tenantSlug: 'acme' }))
      .toThrow(expect.objectContaining({ code: 'MEMBERSHIP_INACTIVE' }));

    // Cross-tenant member ID rejected.
    expect(() => runMock({ method: 'PATCH', path: '/users/usr-owner', body: { roleId: 'role-manager', expectedRole: 'viewer' }, tenantSlug: 'globex' }))
      .toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));

    // Stale expectedRevision rejected.
    const usr3 = getTenantDb('acme').users.find((u) => u.id === 'usr-3');
    usr3.revision = 3;
    saveTenantDb('acme', getTenantDb('acme'));
    const updatedDb = getTenantDb('acme');
    updatedDb.users.find((u) => u.id === 'usr-3').revision = 3;
    saveTenantDb('acme', updatedDb);
    expect(() => runMock({ method: 'PATCH', path: '/users/usr-3', body: { roleId: 'role-manager', expectedRole: 'viewer', expectedRevision: 2 }, tenantSlug: 'acme' }))
      .toThrow(expect.objectContaining({ code: 'MEMBERSHIP_REVISION_CONFLICT' }));

    // Same-role no-op preserves revision.
    const noop = runMock({ method: 'PATCH', path: '/users/usr-3', body: { roleId: 'role-viewer', expectedRole: 'viewer', expectedRevision: 3 }, tenantSlug: 'acme' });
    expect(noop.user.revision).toBe(3);

    // Deleted/missing role rejected.
    expect(() => runMock({ method: 'PATCH', path: '/users/usr-3', body: { roleId: 'role-missing', expectedRole: 'viewer', expectedRevision: 3 }, tenantSlug: 'acme' }))
      .toThrow(expect.objectContaining({ code: 'ROLE_NOT_FOUND' }));
  });
});

describe('Day 3 invitation workflow, feature flags & live permission boundary', () => {
  it('clears stale selected roles in InviteUserDialog and keeps demo-only email disclaimer', () => {
    const view = render(
      <InviteUserDialog
        open
        roles={[BASE_ROLES[2], BASE_ROLES[3]]}
        onClose={vi.fn()}
        onInvited={vi.fn()}
      />
    );
    expect(screen.getByText(/without sending email or creating a confirmed live membership/i)).toBeTruthy();
    const roleSelect = screen.getByLabelText('Role');
    fireEvent.change(roleSelect, { target: { value: 'role-billing' } });
    expect(roleSelect.value).toBe('role-billing');

    // Simulate role becoming deleted/inactive while dialog stays open.
    view.rerender(
      <InviteUserDialog
        open
        roles={[BASE_ROLES[2]]}
        onClose={vi.fn()}
        onInvited={vi.fn()}
      />
    );
    expect(roleSelect.value).toBe('');
    expect(screen.getByText(/no longer eligible/i)).toBeTruthy();
  });

  it('shows per-flag pending state, disables concurrent toggles, and labels demo-only state', () => {
    const onToggle = vi.fn();
    render(
      <FeatureFlagsPanel
        flags={[
          { key: 'custom_roles', label: 'Custom roles', description: 'Build roles.', enabled: true },
          { key: 'api_webhooks', label: 'API webhooks', description: 'Webhooks.', enabled: false },
        ]}
        canEdit
        demo
        pendingKey="custom_roles"
        onToggle={onToggle}
      />
    );
    expect(screen.getByText(/Demo-only browser state; flags never grant permissions/i)).toBeTruthy();
    expect(screen.getByText('Updating…')).toBeTruthy();
    const switches = screen.getAllByRole('switch');
    expect(switches[0].disabled).toBe(true);
    expect(switches[1].disabled).toBe(true);
    expect(switches[0].getAttribute('aria-busy')).toBe('true');
  });

  it('never grants granular live permissions from role names, demo arrays, or localStorage', () => {
    localStorage.setItem('tenantos.mockdb.v2', JSON.stringify({ acme: { roles: [{ key: 'admin', permissions: ['roles.assign'] }] } }));
    const liveUser = { id: 'u1', email: 'owner@acme.tenantos.local', role: 'owner', permissions: ['roles.assign', 'users.invite'] };
    expect(hasPermission(liveUser, 'roles.assign', false)).toBe(false);
    expect(hasPermission(liveUser, 'users.invite', false)).toBe(false);
    expect(hasPermission(liveUser, 'users.read', false)).toBe(false);
  });
});
