import { Navigate, Route, Routes } from 'react-router-dom';
import AppShell from '../components/AppShell.jsx';
import NotFoundPage from '../components/NotFoundPage.jsx';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import TenantLoginPage from '../features/auth/pages/TenantLoginPage.jsx';
import DashboardPage from '../features/dashboard/pages/DashboardPage.jsx';
import UsersPage from '../features/users/pages/UsersPage.jsx';
import RolesPage from '../features/roles/pages/RolesPage.jsx';
import BrandingSettingsPage from '../features/branding/pages/BrandingSettingsPage.jsx';
import BillingPage from '../features/billing/pages/BillingPage.jsx';
import WorkspaceLauncherPage from '../features/workspaces/pages/WorkspaceLauncherPage.jsx';
import { useTenant } from '../hooks/useTenant.js';

/** Tenant errors that mean the workspace itself is unknown or unavailable. */
const TENANT_ERROR_CODES = new Set([
  'TENANT_REQUIRED',
  'TENANT_NOT_FOUND',
  'TENANT_INACTIVE',
  'INVALID_TENANT_SLUG',
  'INVALID_HOSTNAME',
  'RESERVED_SUBDOMAIN',
  'UNSUPPORTED_DOMAIN',
]);

function guarded(permission, element) {
  return <ProtectedRoute permission={permission}>{element}</ProtectedRoute>;
}

export default function AppRoutes() {
  const { slug, status, error } = useTenant();

  // Bare base domain: list the demo workspaces instead of a dead 404.
  if (!slug) return <WorkspaceLauncherPage />;

  // Unknown or suspended subdomain: show the backend reason.
  if (status === 'error' && error && TENANT_ERROR_CODES.has(error.code)) {
    return (
      <NotFoundPage
        title="Workspace not found"
        message={error.message}
        code={error.code}
        showDashboard={false}
      />
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<TenantLoginPage />} />

      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/users" element={guarded('users.read', <UsersPage />)} />
        <Route path="/roles" element={guarded('roles.read', <RolesPage />)} />
        <Route path="/settings" element={guarded('branding.update', <BrandingSettingsPage />)} />
        <Route path="/billing" element={guarded('billing.read', <BillingPage />)} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
