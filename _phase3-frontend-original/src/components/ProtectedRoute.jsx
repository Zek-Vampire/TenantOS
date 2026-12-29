'use strict';

// frontend/src/components/ProtectedRoute.jsx
//
// Protected route component for TenantOS.
//
// Requires authentication and an optional permission before rendering
// child components. Shows loading state while checking, unauthorized
// state when the user lacks the required permission.

import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { usePermissions } from '../hooks/usePermissions';

export function ProtectedRoute({ children, permission }) {
  const { isAuthenticated, isLoading, error, logout } = useAuth();
  const { can, isLoading: permLoading } = usePermissions();
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setAuthChecked(true);
    }
  }, [isLoading]);

  if (!authChecked || isLoading || permLoading) {
    return null; // or a loading spinner
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace={true} />;
  }

  if (permission && !can(permission)) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h1>Not Authorized</h1>
        <p>You do not have permission to access this page.</p>
        <button onClick={logout}>Logout</button>
      </div>
    );
  }

  return children;
}
