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
        <Route path="/users" element={<UsersPage />} />
        <Route path="/roles" element={<RolesPage />} />
        <Route path="/branding" element={<BrandingSettingsPage />} />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
