import { Link } from 'react-router-dom';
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
  return (
    <div className={`page${showDashboard ? '' : ' page--standalone'}`}>
      <div className="state state--error" role="alert">
        <span className="state__icon" aria-hidden="true">
          <Icon name="alertCircle" size={22} />
        </span>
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
              <Link className="btn" to={{ pathname: '/dashboard', search: tenantSearch }}>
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
