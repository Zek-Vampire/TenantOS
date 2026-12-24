import { safeLogo } from '../../../utils/branding.js';
import { returnPath } from '../../../utils/returnPath.js';
import { authMessage } from '../services/authContract.js';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import BrandMark from '../../../components/BrandMark.jsx';
import Icon from '../../../components/Icon.jsx';
import { useAuthContext } from '../../../contexts/AuthContext.jsx';
import { useTenant } from '../../../hooks/useTenant.js';
import { USE_MOCKS } from '../../../services/apiClient.js';
import { AUTH_UNAVAILABLE_MESSAGE } from '../services/auth.service.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function TenantLoginPage() {
  const { login, isAuthenticated, isLoading, authNotice, expired, unavailable, authStatus } = useAuthContext();
  const { tenant, branding, slug, baseDomain, workspaceHost, source, tenantSearch, usingMocks, isDevOverride } =
    useTenant();

  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const busy = useRef(false);
  const [retryAt, setRetryAt] = useState(null);
  useEffect(() => {
    if (!retryAt) return undefined;
    let timer;
    function check() {
      const delay = retryAt - Date.now();
      if (delay <= 0) setRetryAt(null);
      else timer = setTimeout(check, Math.min(delay, 2147483647));
    }
    check();
    return () => clearTimeout(timer);
  }, [retryAt]);

  const from = returnPath(location.state?.from, tenantSearch);
  if (isLoading || authStatus === 'signing_out') return <p role="status">{isLoading ? 'Checking your session...' : 'Signing out...'}</p>;
  const brandName = branding?.displayName || tenant?.name || 'TenantOS';
  const host = workspaceHost || (slug ? `${slug}.${baseDomain}` : 'TenantOS');

  if (!isLoading && isAuthenticated) {
    return <Navigate to={from} replace />;
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (busy.current || unavailable || retryAt) return;
    setError(null);
    setFieldErrors({});

    const cleanEmail = email.trim();
    const nextFieldErrors = {};
    if (!cleanEmail) nextFieldErrors.email = 'Enter your email.';
    else if (!EMAIL_PATTERN.test(cleanEmail)) nextFieldErrors.email = 'Enter a valid email address.';
    if (!password) nextFieldErrors.password = 'Enter your password.';
    if (Object.keys(nextFieldErrors).length) {
      setFieldErrors(nextFieldErrors);
      setError('Check the form fields.');
      return;
    }

    busy.current = true;
    setSubmitting(true);
    try {
      await login({ email: cleanEmail, password });
    } catch (err) {
      setError(authMessage(err));
      if (err.retryAt) setRetryAt(err.retryAt);
      if (usingMocks) setFieldErrors(err.fieldErrors || {});
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-shell">
        <aside className="auth-aside" aria-label="About TenantOS">
          <div className="auth-aside__brand">
            <BrandMark className="sidebar__brand-mark" />
            <span className="auth-aside__brand-name">TenantOS</span>
          </div>

          <div className="auth-aside__content">
            <span className="eyebrow auth-aside__eyebrow">Workspace access</span>
            <h1 className="auth-aside__title">A secure console for every workspace.</h1>
            <p className="auth-aside__text">
              Manage your team, roles, brand and usage from one verified tenant workspace.
            </p>

            <ul className="auth-aside__list">
              <li className="auth-aside__item">
                <span className="auth-aside__item-icon" aria-hidden="true">
                  <Icon name="shield" size={16} />
                </span>
                <span>
                  <strong>Verified identity</strong>
                  <span>Each workspace is confirmed by the server.</span>
                </span>
              </li>
              <li className="auth-aside__item">
                <span className="auth-aside__item-icon" aria-hidden="true">
                  <Icon name="key" size={16} />
                </span>
                <span>
                  <strong>Role-based access</strong>
                  <span>Members see only the pages their role allows.</span>
                </span>
              </li>
              <li className="auth-aside__item">
                <span className="auth-aside__item-icon" aria-hidden="true">
                  <Icon name="palette" size={16} />
                </span>
                <span>
                  <strong>Brand and controls</strong>
                  <span>Set your colours, flags and workspace details.</span>
                </span>
              </li>
            </ul>
          </div>

          <p className="auth-aside__foot">TenantOS · Multi-tenant admin platform</p>
        </aside>

        <main className="auth-card">
          <div className="auth-card__top">
            <div className="auth-card__brand">
              <div className="auth-card__mark" aria-hidden="true">
                {safeLogo(branding?.logoUrl) ? (
                  <img key={branding.logoUrl} referrerPolicy="no-referrer" src={safeLogo(branding.logoUrl)} alt="" className="auth-card__mark-img" />
                ) : (
                  brandName[0]
                )}
              </div>
              <div>
                <div className="auth-card__title">{brandName}</div>
                <div className="auth-card__host">{host}</div>
              </div>
            </div>
            <span className="badge badge--active auth-card__secure">
              <Icon name="lock" size={12} />
              Secure sign in
            </span>
          </div>

          <h2 className="auth-card__heading">Welcome back</h2>
          <p className="auth-card__hint">
            Sign in to your workspace. Your role decides which pages you see.
          </p>

          {source === 'mock' || (usingMocks && source !== 'live') ? (
            <p className="notice auth-card__notice" role="status">
              <Icon name="info" size={15} />
              Mock data: workspace details are local, not backend-verified.
            </p>
          ) : null}
          {authNotice && !error && <p role="alert">{authNotice}</p>}
          {expired && <p role="alert">Your session expired. Sign in again.</p>}
          {unavailable ? (
            <p className="notice auth-card__notice" role="status">
              <Icon name="info" size={15} />
              {AUTH_UNAVAILABLE_MESSAGE} Open a configured workspace address to sign in.
            </p>
          ) : null}
          {isDevOverride ? (
            <p className="auth-card__dev-note">
              Development preview: this slug comes from ?tenant=, not the hostname.
            </p>
          ) : null}
          {error ? (
            <div className="alert" role="alert">
              <Icon name="alertCircle" size={16} />
              <span>{error}</span>
            </div>
          ) : null}

          <form className="auth-form" onSubmit={onSubmit} noValidate>
            <div className="field">
              <label className="field__label" htmlFor="login-email">
                Work email
              </label>
              <div className="auth-input">
                <Icon name="mail" size={16} className="auth-input__icon" />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder={slug ? `you@${slug}.${baseDomain}` : 'you@example.com'}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
                  required
                />
              </div>
              {fieldErrors.email ? (
                <span className="field__error" id="login-email-error">
                  {fieldErrors.email}
                </span>
              ) : null}
            </div>

            <div className="field">
              <div className="field__label-row">
                <label className="field__label" htmlFor="login-password">
                  Password
                </label>
              </div>
              <div className="password-field">
                <div className="auth-input">
                  <Icon name="lock" size={16} className="auth-input__icon" />
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
                    required
                  />
                </div>
                <button
                  type="button"
                  className="icon-btn password-field__toggle"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} size={17} />
                </button>
              </div>
              {fieldErrors.password ? (
                <span className="field__error" id="login-password-error">
                  {fieldErrors.password}
                </span>
              ) : null}
            </div>

            <button
              type="submit"
              className="btn btn--primary btn--block btn--lg"
              disabled={submitting || unavailable || Boolean(retryAt)}
            >
              {submitting ? (
                <>
                  <span className="btn__spinner" aria-hidden="true" />
                  Signing in…
                </>
              ) : (
                <>
                  Sign in
                  <Icon name="arrowRight" size={16} />
                </>
              )}
            </button>
          </form>

          {USE_MOCKS ? (
            <p className="auth-card__demo-note">
              Demo workspace · Use admin@{slug || 'demo'}.{baseDomain} with a sample password.
              For a different role, replace admin with manager or viewer. Avoid real credentials.
            </p>
          ) : null}

          <p className="auth-card__trust">
            <Icon name="shield" size={13} />
            Protected workspace access
          </p>
        </main>
      </div>
    </div>
  );
}
