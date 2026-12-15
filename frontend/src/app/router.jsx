import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import AppShell from '../components/AppShell.jsx';
import NotFoundPage from '../components/NotFoundPage.jsx';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import StateFeedback from '../components/StateFeedback.jsx';
import TenantLoginPage from '../features/auth/pages/TenantLoginPage.jsx';
import DashboardPage from '../features/dashboard/pages/DashboardPage.jsx';
import WorkspaceLauncherPage from '../features/workspaces/pages/WorkspaceLauncherPage.jsx';
import { useTenant } from '../hooks/useTenant.js';

// Heavy feature pages load on first visit, so login and tenant resolution stay small.
const UsersPage = lazy(() => import('../features/users/pages/UsersPage.jsx'));
const RolesPage = lazy(() => import('../features/roles/pages/RolesPage.jsx'));
const BrandingSettingsPage = lazy(() => import('../features/branding/pages/BrandingSettingsPage.jsx'));
const BillingPage = lazy(() => import('../features/billing/pages/BillingPage.jsx'));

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

function PageLoading() {
  return <StateFeedback status="loading" skeleton loadingLabel="Loading page…" />;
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
    <Suspense fallback={<PageLoading />}>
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
    </Suspense>
  );
}
