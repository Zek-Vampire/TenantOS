'use strict';

// frontend/src/App.jsx
//
// TenantOS application shell.
//
// Routes:
//   /login - Login page (public)
//   /dashboard - Tenant dashboard (protected)
//   /roles - Role management (protected, roles.manage)
//   /permissions - Permission management (protected, roles.manage)
//   /members - Membership management (protected, users.update)

import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useNavigate,
} from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { TenantProvider } from './contexts/TenantContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LoginPage } from './features/auth/pages/LoginPage';
import { RolesPage } from './features/rbac/pages/RolesPage';
import { PermissionsPage } from './features/rbac/pages/PermissionsPage';
import { MembershipsPage } from './features/rbac/pages/MembershipsPage';

const TenantContext = createContext(null);

export function TenantApp() {
  const { user, isAuthenticated, isLoading, error, login, logout, loadCurrentUser } =
    useAuth(); // This won't work - AuthProvider wraps this. Let's restructure.

  // Actually, the structure should be:
  // Router > AuthProvider > TenantProvider > Routes
  // So we don't need TenantContext here.
}

export function App() {
  return (
    <Router>
      <AuthProvider>
        <TenantProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/dashboard" element={
              <ProtectedRoute>
                <div style={{ padding: '2rem' }}>
                  <h1>Dashboard</h1>
                  <p>Welcome to your tenant dashboard.</p>
                </div>
              </ProtectedRoute>
            )}
            <Route path="/roles" element={
              <ProtectedRoute permission="roles.manage">
                <RolesPage />
              </ProtectedRoute>
            )}
            <Route path="/permissions" element={
              <ProtectedRoute permission="roles.manage">
                <PermissionsPage />
              </ProtectedRoute>
            )}
            <Route path="/members" element={
              <ProtectedRoute permission="users.update">
                <MembershipsPage />
              </ProtectedRoute>
            )}
            <Route path="/" element={<Navigate to="/dashboard" replace={true} />} />
          </Routes>
        </TenantProvider>
      </AuthProvider>
    </Router>
  );
}
