'use strict';

// frontend/src/hooks/useTenant.jsx
//
// Convenience hook that combines TenantContext with permission checks
// for tenant-scoped UI decisions.

import { useTenant } from '../contexts/TenantContext';
import { usePermissions } from './usePermissions';

export function useTenantAuth() {
  const tenant = useTenant();
  const { can, permissions } = usePermissions();

  return {
    ...tenant,
    can,
    permissions,
    canManageRoles: can('roles.manage'),
    canManagePermissions: can('roles.assign'),
    canManageUsers: can('users.update'),
    canReadUsers: can('users.read'),
    canManageBranding: can('branding.update'),
    canManageBilling: can('billing.update'),
  };
}
