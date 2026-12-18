import BrandMark from '../../../components/BrandMark.jsx';
import Icon from '../../../components/Icon.jsx';
import {
  buildTenantUrl,
  launcherHostFor,
  tenantHostFor,
} from '../../../utils/hostname.js';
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

function titleCase(value = '') {
  return value ? value[0].toUpperCase() + value.slice(1) : 'Workspace';
}

export default function WorkspaceLauncherPage() {
  const launcherDomain = launcherHostFor();
  return (
    <div className="launcher">
      <div className="launcher__panel">
        <div className="launcher__top">
          <div className="launcher__brand">
            <BrandMark className="sidebar__brand-mark" />
            <div>
              <div className="auth-card__title">TenantOS</div>
              <div className="launcher__domain">{launcherDomain}</div>
            </div>
          </div>
          <span className="badge badge--neutral">
            {DEMO_WORKSPACES.length} workspace{DEMO_WORKSPACES.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="launcher__intro">
          <div className="eyebrow">Workspace directory</div>
          <h2 className="page__title">Choose a workspace</h2>
          <p className="page__subtitle">
            You opened the base domain. Each workspace has its own subdomain. Open a workspace
            subdomain to load its verified identity from the backend.
          </p>
        </div>

        {USE_MOCKS ? (
          <p className="notice launcher__mock" role="status">
            <Icon name="info" size={15} />
            Demo mode: workspace data comes from local mocks, not the backend.
          </p>
        ) : null}

        <ul className="launcher__list">
          {DEMO_WORKSPACES.map((slug) => (
            <li key={slug}>
              <a className={`launcher__item launcher__item--${slug}`} href={buildTenantUrl(slug)}>
                <span className="launcher__mark" aria-hidden="true">
                  {slug[0].toUpperCase()}
                </span>
                <span className="launcher__body">
                  <span className="launcher__name">{titleCase(slug)}</span>
                  <span className="launcher__host">{tenantHostFor(slug)}</span>
                  <span className="muted launcher__desc">
                    {DESCRIPTIONS[slug] || 'Demo workspace with local mock data.'}
                  </span>
                </span>
                <span className="launcher__open" aria-hidden="true">
                  <Icon name="arrowUpRight" size={17} />
                </span>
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
