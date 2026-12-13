import { Link } from 'react-router-dom';

export default function NotFoundPage({
  title = 'Page not found',
  message = 'That address does not exist in this workspace.',
  code,
  showDashboard = true,
}) {
  return (
    <div className="page">
      <div className="state">
        <strong>{title}</strong>
        <span>{message}</span>
        {code ? <span className="badge badge--danger">{code}</span> : null}
        {showDashboard ? (
          <Link className="btn btn--primary" to="/dashboard">
            Go to dashboard
          </Link>
        ) : null}
      </div>
    </div>
  );
}
