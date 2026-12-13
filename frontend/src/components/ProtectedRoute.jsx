import { Navigate, useLocation } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { useAuthContext } from '../contexts/AuthContext.jsx';
import StateFeedback from './StateFeedback.jsx';

/**
 * Blocks a route for signed-out users, and for users who lack `permission`.
 */
export default function ProtectedRoute({ permission, children }) {
  const { isAuthenticated, isLoading, can } = useAuthContext();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <StateFeedback status="loading" loadingLabel="Checking your session…" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  if (permission && !can(permission)) {
    return (
      <div className="page">
        <div className="state state--denied" role="alert">
          <strong>You do not have access to this page</strong>
          <span>Your role needs the “{permission}” permission.</span>
          <Link className="btn" to="/dashboard">
            Go to dashboard
          </Link>
        </div>
      </div>
    );
  }

  return children;
}
