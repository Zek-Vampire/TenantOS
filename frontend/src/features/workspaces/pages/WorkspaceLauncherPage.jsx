import { BASE_DOMAIN } from '../../../utils/hostname.js';
import { USE_MOCKS } from '../../../services/apiClient.js';

/** Demo workspaces listed on the bare base domain. Override with VITE_DEMO_TENANTS. */
const DEMO_WORKSPACES = (import.meta.env.VITE_DEMO_TENANTS || 'acme,globex')
  .split(',')
  .map((slug) => slug.trim().toLowerCase())
  .filter(Boolean);

const DESCRIPTIONS = {
  acme: 'Design agency demo workspace. Growth plan with custom branding.',
  globex: 'Logistics demo workspace. Starter plan with the default theme.',
};

function workspaceUrl(slug) {
  const port = window.location.port;
  const protocol = window.location.protocol;
  return `${protocol}//${slug}.${BASE_DOMAIN}${port ? `:${port}` : ''}`;
}

export default function WorkspaceLauncherPage() {
  return (
    <div className="launcher">
      <div className="launcher__panel">
        <div className="launcher__brand">
          <div className="app-sidebar__logo" aria-hidden="true">
            T
          </div>
          <div>
            <div className="auth-card__title">TenantOS</div>
            <div className="app-sidebar__tenant">{BASE_DOMAIN}</div>
          </div>
        </div>

        <h2 className="page__title">Choose a workspace</h2>
        <p className="page__subtitle">
          You opened the base domain. Each workspace has its own subdomain. Open a workspace
          subdomain to load its verified identity from the backend.
        </p>
        {USE_MOCKS ? (
          <p className="badge badge--pending" role="status">
            Demo mode: workspace data comes from local mocks, not the backend.
          </p>
        ) : null}

        <ul className="launcher__list">
          {DEMO_WORKSPACES.map((slug) => (
            <li key={slug}>
              <a className="launcher__item" href={workspaceUrl(slug)}>
                <span className="launcher__mark" aria-hidden="true">
                  {slug[0].toUpperCase()}
                </span>
                <span className="launcher__body">
                  <span className="launcher__name">{slug}</span>
                  <span className="launcher__host">
                    {slug}.{BASE_DOMAIN}
                  </span>
                  <span className="muted launcher__desc">
                    {DESCRIPTIONS[slug] || 'Demo workspace with local mock data.'}
                  </span>
                </span>
                <span className="badge badge--active">Open</span>
              </a>
            </li>
          ))}
        </ul>

        <p className="muted launcher__note">
          These links are demo shortcuts, not proof that a workspace exists. Unknown or suspended
          subdomains show a workspace error page with the backend reason.
        </p>
      </div>
    </div>
  );
}
