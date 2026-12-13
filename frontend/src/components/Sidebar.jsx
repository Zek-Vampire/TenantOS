import { NavLink } from 'react-router-dom';
import { useTenant } from '../hooks/useTenant.js';
import { usePermission } from '../hooks/usePermission.js';
import { useApiSources } from '../hooks/useApiSources.js';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/users', label: 'Users', permission: 'users.read' },
  { to: '/roles', label: 'Roles', permission: 'roles.read' },
  { to: '/settings', label: 'Settings', permission: 'branding.update' },
  { to: '/billing', label: 'Billing', permission: 'billing.read' },
];

export default function Sidebar() {
  const { tenant, slug, baseDomain } = useTenant();
  const sources = useApiSources();
  const mocked = sources.filter((item) => item.source === 'mock');
  const mockTitle = mocked.map((item) => `${item.method} ${item.path}`).join('\n');

  return (
    <aside className="app-sidebar">
      <div className="app-sidebar__brand">
        <div className="app-sidebar__logo" aria-hidden="true">
          {tenant?.branding?.logoUrl ? (
            <img src={tenant.branding.logoUrl} alt="" className="app-sidebar__logo-img" />
          ) : (
            (tenant?.branding?.displayName || tenant?.name || slug || 'T')[0]
          )}
        </div>
        <div>
          <div className="app-sidebar__name">
            {tenant?.branding?.displayName || tenant?.name || 'Workspace'}
          </div>
          <div className="app-sidebar__tenant">{slug ? `${slug}.${baseDomain}` : 'TenantOS'}</div>
        </div>
      </div>

      <nav className="app-sidebar__nav" aria-label="Main">
        {NAV_ITEMS.map((item) => (
          <NavItem key={item.to} item={item} />
        ))}
      </nav>

      <div className="app-sidebar__footer">
        <div>TenantOS</div>
        <div>
          {tenant?.plan ? `${tenant.plan[0].toUpperCase()}${tenant.plan.slice(1)} plan` : 'Modular monolith'}
        </div>
        {mocked.length ? (
          <div className="badge badge--pending app-sidebar__source" title={mockTitle}>
            Mocked endpoint{mocked.length > 1 ? `s (${mocked.length})` : ''}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

function NavItem({ item }) {
  const allowed = usePermission(item.permission);
  if (!allowed) return null;
  return (
    <NavLink to={item.to} className={({ isActive }) => `app-sidebar__link${isActive ? ' is-active' : ''}`}>
      {item.label}
    </NavLink>
  );
}
