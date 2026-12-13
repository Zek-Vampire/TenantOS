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

function guarded(permission, element) {
  return <ProtectedRoute permission={permission}>{element}</ProtectedRoute>;
}

export default function AppRoutes() {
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
