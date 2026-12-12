import { useCallback } from 'react';
import StatsCards from '../components/StatsCards.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { billingService } from '../../billing/services/billing.service.js';
import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';
import { formatDate } from '../../../utils/format.js';

export default function DashboardPage() {
  const { slug, tenant } = useTenant();
  const canReadBilling = usePermission('billing.read');
  const canReadUsers = usePermission('users.read');
  const canManageRoles = usePermission('roles.manage');
  const canEditBranding = usePermission('branding.update');

  const actions = [
    canReadUsers && { to: '/users', label: 'Manage team' },
    canManageRoles && { to: '/roles', label: 'Roles & permissions' },
    canEditBranding && { to: '/settings', label: 'Branding & features' },
    canReadBilling && { to: '/billing', label: 'Billing & usage' },
  ].filter(Boolean);

  const loader = useCallback(async () => {
    const [stats, activity, usage] = await Promise.all([
      api.get(endpoints.dashboard.stats, { tenantSlug: slug }),
      api.get(endpoints.dashboard.activity, { tenantSlug: slug }).catch(() => ({ items: [] })),
      canReadBilling ? billingService.getUsageMetrics(slug) : Promise.resolve(null),
    ]);
    return { stats, activity, usage };
  }, [slug, canReadBilling]);

  const { data, status, error, reload } = useApiResource(loader, [slug, canReadBilling]);

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <h2 className="page__title">Welcome back</h2>
          <p className="page__subtitle">
            {tenant?.name || 'Your workspace'} ·{' '}
            {tenant?.status === 'active' ? 'Active' : tenant?.status || 'Loading'}
          </p>
        </div>
      </div>

      <StateFeedback
        status={data ? 'ready' : status}
        error={error}
        onRetry={reload}
        skeleton
        loadingLabel="Loading workspace stats…"
      >
        {data ? (
          <>
            <StatsCards stats={data.stats} usage={data.usage} actions={actions} />

            <section className="card">
              <h3 className="card__title">Recent activity</h3>
              {data.activity.items?.length ? (
                <ul className="timeline">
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
          </>
        ) : null}
      </StateFeedback>
    </div>
  );
}
