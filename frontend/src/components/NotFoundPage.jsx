import { Link } from 'react-router-dom';

export default function NotFoundPage({
  title = 'Page not found',
  message = 'That address does not exist in this workspace.',
  code,
  showDashboard = true,
  onRetry,
  retryLabel = 'Try again',
}) {
  return (
    <div className="page">
      <div className="state" role="alert">
        <strong>{title}</strong>
        <span>{message}</span>
        {code ? <span className="badge badge--danger">{code}</span> : null}
        {onRetry ? (
          <button type="button" className="btn" onClick={onRetry}>
            {retryLabel}
          </button>
        ) : null}
        {showDashboard ? (
          <Link className="btn btn--primary" to="/dashboard">
            Go to dashboard
          </Link>
        ) : null}
      </div>
    </div>
  );
}
