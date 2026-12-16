import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuthContext } from '../../../contexts/AuthContext.jsx';
import { useTenant } from '../../../hooks/useTenant.js';
import { USE_MOCKS } from '../../../services/apiClient.js';

export default function TenantLoginPage() {
  const { login, isAuthenticated, isLoading } = useAuthContext();
  const { tenant, slug, baseDomain, source, usingMocks, isDevOverride } = useTenant();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const from = location.state?.from || '/dashboard';
  const brandName = tenant?.branding?.displayName || tenant?.name || 'TenantOS';

  if (!isLoading && isAuthenticated) {
    return <Navigate to={from} replace />;
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
      setFieldErrors(err.fieldErrors || {});
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-card__brand">
          <div className="app-sidebar__logo" aria-hidden="true">
            {brandName[0]}
          </div>
          <div>
            <div className="auth-card__title">{brandName}</div>
            <div className="app-sidebar__tenant">{slug ? `${slug}.${baseDomain}` : 'TenantOS'}</div>
          </div>
        </div>

        <p className="auth-card__hint">Sign in to your workspace. Your role decides which pages you see.</p>

        {source === 'mock' || (usingMocks && source !== 'live') ? (
          <p className="badge badge--pending" role="status">
            Mock data: workspace details are local, not backend-verified.
          </p>
        ) : null}
        {isDevOverride ? (
          <p className="muted" style={{ marginBottom: 'var(--space-3)', fontSize: 12 }}>
            Development preview: this slug comes from ?tenant=, not the hostname.
          </p>
        ) : null}
        {error ? (
          <div className="alert" role="alert">
            {error}
          </div>
        ) : null}

        <form onSubmit={onSubmit} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="login-email">
              Work email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={slug ? `you@${slug}.${baseDomain}` : 'you@example.com'}
              required
            />
            {fieldErrors.email ? <span className="field__error">{fieldErrors.email}</span> : null}
          </div>

          <div className="field">
            <label className="field__label" htmlFor="login-password">
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            {fieldErrors.password ? <span className="field__error">{fieldErrors.password}</span> : null}
          </div>

          <button
            type="submit"
            className="btn btn--primary"
            disabled={submitting}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        {USE_MOCKS ? (
          <p className="muted" style={{ marginTop: 'var(--space-4)', fontSize: 12 }}>
            Demo mode (mocks on): sign in as admin@{slug || 'demo'}.{baseDomain}, manager@ or viewer@
            with any password. Set VITE_USE_MOCKS=false for the real backend demo.
          </p>
        ) : null}
      </div>
    </div>
  );
}
