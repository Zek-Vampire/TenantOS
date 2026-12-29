'use strict';

// frontend/src/hooks/usePermissions.jsx
//
// Permission hook for TenantOS.
//
// Loads the current user's effective permissions from
// GET /api/v1/auth/permissions and provides can(permission) checks.

import { useEffect, useState, useCallback } from 'react';
import { api } from '../services/apiClient';
import { ENDPOINTS } from '../services/endpoints';

export function usePermissions() {
  const [permissions, setPermissions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadPermissions = useCallback(async () => {
    try {
      setIsLoading(true);
      const result = await api.get(ENDPOINTS.PERMISSIONS);
      setPermissions(result.data.allowed || []);
    } catch (err) {
      if (err.message === 'AUTHENTICATION_REQUIRED') {
        setPermissions([]);
      } else {
        setError(err.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPermissions();
  }, [loadPermissions]);

  const can = useCallback(
    (permission) => {
      return permissions.includes(permission);
    },
    [permissions]
  );

  const canAny = useCallback(
    (permissionList) => {
      return permissionList.some((p) => permissions.includes(p));
    },
    [permissions]
  );

  const canAll = useCallback(
    (permissionList) => {
      return permissionList.every((p) => permissions.includes(p));
    },
    [permissions]
  );

  return {
    permissions,
    isLoading,
    error,
    can,
    canAny,
    canAll,
    reloadPermissions: loadPermissions,
  };
}
