import { Link } from 'react-router-dom';
import BrandMark from './BrandMark.jsx';
import Icon from './Icon.jsx';
import { useTenant } from '../hooks/useTenant.js';

export default function NotFoundPage({
  title = 'Page not found',
  message = 'That address does not exist in this workspace.',
  code,
  showDashboard = true,
  onRetry,
  retryLabel = 'Try again',
}) {
  const { tenantSearch } = useTenant();
  const standalone = !showDashboard;
  return (
    <div className={`page${standalone ? ' page--standalone' : ''}`}>
      {standalone ? (
        <div className="state-brand">
          <BrandMark size={28} />
          <span>TenantOS</span>
        </div>
      ) : null}
      <div className={`state ${standalone ? 'state--error' : 'state--notfound'}`} role="alert">
        <span className="state__icon" aria-hidden="true">
          <Icon name={standalone ? 'alertCircle' : 'search'} size={22} />
        </span>
        <span className="state__eyebrow">{standalone ? 'Workspace error' : 'Error 404'}</span>
        <strong className="state__title">{title}</strong>
        <span className="state__text">{message}</span>
        {code ? <span className="badge badge--danger state__code">{code}</span> : null}
        {onRetry || showDashboard ? (
          <div className="state__actions">
            {onRetry ? (
              <button type="button" className="btn btn--primary" onClick={onRetry}>
                <Icon name="refresh" size={15} />
                {retryLabel}
              </button>
            ) : null}
            {showDashboard ? (
              <Link className="btn btn--primary" to={{ pathname: '/dashboard', search: tenantSearch }}>
                <Icon name="grid" size={15} />
                Go to dashboard
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
