import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="page">
      <div className="state">
        <strong>Page not found</strong>
        <span>That address does not exist in this workspace.</span>
        <Link className="btn btn--primary" to="/dashboard">
          Go to dashboard
        </Link>
      </div>
    </div>
  );
}
