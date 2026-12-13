import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';
import Topbar from './Topbar.jsx';
import { useTenant } from '../hooks/useTenant.js';

export default function AppShell() {
  const { isFallbackTenant, tenant, slug } = useTenant();

  return (
    <div className="app-shell">
      <Sidebar />
      <div className="app-main">
        <Topbar />
        {isFallbackTenant ? (
          <div
            style={{
              padding: '8px 24px',
              fontSize: 12,
              color: 'var(--color-warning)',
              background: 'color-mix(in srgb, var(--color-warning) 10%, transparent)',
              borderBottom: '1px solid var(--color-border)',
            }}
          >
            No workspace subdomain found. Showing the demo workspace &quot;{tenant?.slug || slug}&quot; from
            local mocks.
          </div>
        ) : null}
        <main className="app-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
