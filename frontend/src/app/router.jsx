import NetworkNotice from '../components/NetworkNotice.jsx';
import { pageTitle } from '../utils/pageTitles.js';
import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { routePermissions } from '../utils/authorization.js';
import AppShell from '../components/AppShell.jsx';
import NotFoundPage from '../components/NotFoundPage.jsx';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import StateFeedback from '../components/StateFeedback.jsx';
import TenantLoginPage from '../features/auth/pages/TenantLoginPage.jsx';
import WorkspaceLauncherPage from '../features/workspaces/pages/WorkspaceLauncherPage.jsx';
import { useTenant } from '../hooks/useTenant.js';

// Heavy feature pages load on first visit, so login and tenant resolution stay small.
const UsersPage = lazy(() => import('../features/users/pages/UsersPage.jsx')
  .then(module => ({ default: module.UsersRoute })));
const RolesPage = lazy(() => import('../features/roles/pages/RolesPage.jsx'));
const BrandingSettingsPage = lazy(() => import('../features/branding/pages/BrandingSettingsPage.jsx'));
const BillingPage = lazy(() => import('../features/billing/pages/BillingPage.jsx'));
const DashboardPage = lazy(() => import('../features/dashboard/pages/DashboardPage.jsx'));

const ERROR_TITLES = {
  not_found: 'Workspace not found',
  unavailable: 'Workspace unavailable',
  invalid_address: 'Not a workspace address',
  service_error: 'Cannot load workspace',
};

function guarded(path, element) {
  return <ProtectedRoute permission={routePermissions[path] ?? ''}>{element}</ProtectedRoute>;
}

function PageLoading({ label = 'Loading page…' }) {
  return (
    <div className="page">
      <StateFeedback status="loading" skeleton loadingLabel={label} />
    </div>
  );
}

// Keep the app shell in place while a lazy route chunk loads.
function LazyPage({ label, children }) {
  return <Suspense fallback={<PageLoading label={label} />}>{children}</Suspense>;
}

function TenantStatePage({ error, onRetry }) {
  return (
    <NotFoundPage
      title={error.title || ERROR_TITLES[error.kind] || ERROR_TITLES.service_error}
      message={error.message}
      code={error.code}
      showDashboard={false}
      onRetry={onRetry}
    />
  );
}

export default function AppRoutes() {
  const { slug, status, error, reloadTenant, tenantSearch, branding, tenant, usingMocks } = useTenant();
  const { pathname } = useLocation();
  const workspace = branding?.displayName || tenant?.name;
  useEffect(() => {
    document.title = status === 'ready' ? pageTitle(pathname, workspace) : 'TenantOS';
  }, [pathname, status, workspace]);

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
    const retry = error?.retryable ? reloadTenant : undefined;
    return <TenantStatePage error={error} onRetry={retry} />;
  }

  return (
    <Suspense fallback={<PageLoading />}>
      <Routes>
        <Route path="/login" element={<TenantLoginPage />} />

        <Route
          element={
            <ProtectedRoute>
              <AppShell notice={<NetworkNotice demo={usingMocks} />} />
            </ProtectedRoute>
          }
        >
          <Route
            index
            element={<Navigate to={{ pathname: '/dashboard', search: tenantSearch }} replace />}
          />
          <Route
            path="/dashboard"
            element={<LazyPage label="Loading dashboard…"><DashboardPage /></LazyPage>}
          />
          <Route
            path="/users"
            element={guarded('/users', <LazyPage label="Loading users…"><UsersPage /></LazyPage>)}
          />
          <Route
            path="/roles"
            element={guarded('/roles', <LazyPage label="Loading roles…"><RolesPage /></LazyPage>)}
          />
          <Route
            path="/settings"
            element={guarded('/settings', <LazyPage label="Loading branding…"><BrandingSettingsPage /></LazyPage>)}
          />
          <Route
            path="/billing"
            element={guarded('/billing', <LazyPage label="Loading billing…"><BillingPage /></LazyPage>)}
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
