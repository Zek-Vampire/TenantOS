import { Link, Navigate, useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import { useAuthContext } from '../contexts/AuthContext.jsx';
import { useTenant } from '../hooks/useTenant.js';
import StateFeedback from './StateFeedback.jsx';

/**
 * Blocks a route for signed-out users, and for users who lack `permission`.
 */
export default function ProtectedRoute({ permission, children }) {
  const { isAuthenticated, isLoading, can, permissionsPending } = useAuthContext();
  const { tenantSearch } = useTenant();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="auth-page">
        <div className="auth-card auth-card--standalone">
          <StateFeedback status="loading" loadingLabel="Checking your session…" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to={{ pathname: '/login', search: tenantSearch }}
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  }

  if (permission != null && !can(permission)) {
    return (
      <div className="page page--standalone">
        <div className="state state--denied" role="alert">
          <span className="state__icon" aria-hidden="true">
            <Icon name="lock" size={22} />
          </span>
          <strong className="state__title">You do not have access to this page</strong>
          <span className="state__text">{permissionsPending ? 'Workspace permissions are pending server integration.' : 'Required permission: ' + permission}</span>
          <div className="state__actions">
            <Link
              className="btn btn--primary"
              to={{ pathname: '/dashboard', search: tenantSearch }}
            >
              <Icon name="grid" size={15} />
              Go to dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return children;
}
