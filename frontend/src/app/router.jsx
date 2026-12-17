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

const ERROR_TITLES = {
  not_found: 'Workspace not found',
  unavailable: 'Workspace unavailable',
  invalid_address: 'Not a workspace address',
  service_error: 'Cannot load workspace',
};

function guarded(permission, element) {
  return <ProtectedRoute permission={permission}>{element}</ProtectedRoute>;
}

function PageLoading({ label = 'Loading page…' }) {
  return <StateFeedback status="loading" skeleton loadingLabel={label} />;
}

function TenantStatePage({ error, onRetry }) {
  return (
    <NotFoundPage
      title={ERROR_TITLES[error.kind] || ERROR_TITLES.service_error}
      message={error.message}
      code={error.code}
      showDashboard={false}
      onRetry={onRetry}
    />
  );
}

export default function AppRoutes() {
  const { slug, status, error, reloadTenant, tenantSearch } = useTenant();

  // Bare base domain or an unsupported preview host: show the workspace list.
  if (!slug) {
    if (error) return <TenantStatePage error={error} />;
    return <WorkspaceLauncherPage />;
  }

  // Do not render a tenant shell until the backend verifies the tenant.
  if (status === 'loading') {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <StateFeedback status="loading" loadingLabel="Checking workspace…" />
        </div>
      </div>
    );
  }

  if (status === 'error' || error) {
    const retry = error?.kind === 'service_error' ? reloadTenant : undefined;
    return <TenantStatePage error={error} onRetry={retry} />;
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
          <Route
            index
            element={<Navigate to={{ pathname: '/dashboard', search: tenantSearch }} replace />}
          />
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
