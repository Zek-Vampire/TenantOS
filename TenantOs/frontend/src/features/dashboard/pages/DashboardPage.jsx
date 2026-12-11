import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import StatsCards from '../components/StatsCards.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';
import { formatDate } from '../../../utils/format.js';

export default function DashboardPage() {
  const { slug, tenant, featureFlags } = useTenant();

  const loader = useCallback(async () => {
    const [stats, activity] = await Promise.all([
      api.get(endpoints.dashboard.stats, { tenantSlug: slug }),
      api.get(endpoints.dashboard.activity, { tenantSlug: slug }).catch(() => ({ items: [] })),
    ]);
    return { stats, activity };
  }, [slug]);

  const { data, status, error, reload } = useApiResource(loader, [slug]);

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <h2 className="page__title">Welcome back</h2>
          <p className="page__subtitle">
            {tenant?.name || 'Your workspace'} · {tenant?.status === 'active' ? 'Active' : tenant?.status || 'Loading'}
          </p>
        </div>
        <div className="row">
          <Link className="btn" to="/branding">
            Branding
          </Link>
          <Link className="btn" to="/users">
            Manage users
          </Link>
        </div>
      </div>

      <StateFeedback
        status={data ? 'ready' : status}
        error={error}
        onRetry={reload}
        loadingLabel="Loading workspace stats…"
      >
        {data ? (
          <>
        <StatsCards stats={data.stats} />

        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          <section className="card">
            <h3 className="card__title">Recent activity</h3>
            {data.activity.items?.length ? (
              <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 10 }}>
                {data.activity.items.map((item) => (
                  <li key={item.id}>
                    <div>{item.message}</div>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {formatDate(item.at, { dateStyle: 'medium', timeStyle: 'short' })}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No activity yet.</p>
            )}
          </section>

          <section className="card">
            <h3 className="card__title">Enabled features</h3>
            <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8 }}>
              {Object.entries(featureFlags).length ? (
                Object.entries(featureFlags).map(([key, enabled]) => (
                  <li key={key}>
                    {labelize(key)}: <strong>{enabled ? 'On' : 'Off'}</strong>
                  </li>
                ))
              ) : (
                <li className="muted">No feature flags set.</li>
              )}
            </ul>
          </section>
        </div>
          </>
        ) : null}
      </StateFeedback>
    </div>
  );
}

function labelize(key) {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}
