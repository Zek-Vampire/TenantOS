import { safeLogo } from '../../../utils/branding.js';
import { cleanSubscription, cleanUsage, optionalPanel } from '../../billing/metrics.js';
import { authMessage } from '../../auth/services/authContract.js';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../../components/Icon.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import StatsCards from '../components/StatsCards.jsx';
import UsageTrend from '../components/UsageTrend.jsx';
import SetupChecklist from '../components/SetupChecklist.jsx';
import { useAuthContext } from '../../../contexts/AuthContext.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { billingService } from '../../billing/services/billing.service.js';
import { dashboardService } from '../services/dashboard.service.js';
import { formatCurrency, formatDate, formatNumber } from '../../../utils/format.js';
import { displayName } from '../../../utils/publicUser.js';

const ACTIVITY_ICONS = {
  'user.invited': 'mail',
  'branding.updated': 'palette',
  'role.updated': 'shield',
};

export default function DashboardPage() {
  const { usingMocks } = useTenant();
  return usingMocks ? <DemoDashboard /> : <AccountOverview />;
}

function AccountOverview() {
  const { tenant } = useTenant();
  const { user, verifyProfile } = useAuthContext();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [retryAt, setRetryAt] = useState(0);

  async function verify() {
    if (busy || Date.now() < retryAt) return;
    setBusy(true);
    setNotice('');
    try {
      if (await verifyProfile()) setNotice('Profile verified.');
    } catch (error) {
      setNotice(authMessage(error));
      setRetryAt(error.retryAt || 0);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <h2 className="page__title">Welcome back, {displayName(user)}</h2>
      <section className="card">
        <h3 className="card__title">{tenant.name}</h3>
        <p>{user.email} · {user.role}</p>
        <p className="muted">Workspace permissions and analytics are awaiting integration.</p>
        <button className="btn" onClick={verify} disabled={busy}>
          {busy ? 'Verifying...' : 'Verify profile'}
        </button>
        <p role="status">{notice}</p>
      </section>
    </div>
  );
}

function DemoDashboard() {
  const { slug, tenant, branding, plan, baseDomain, workspaceHost, tenantSearch, usingMocks } =
    useTenant();
  const { user } = useAuthContext();
  const canReadBilling = usePermission('billing.read');
  const canReadUsers = usePermission('users.read');
  const canManageRoles = usePermission('roles.manage');
  const canEditBranding = usePermission('branding.update');

  const actions = [
    canReadUsers && { to: '/users', label: 'Manage team', icon: 'users' },
    canManageRoles && { to: '/roles', label: 'Roles & permissions', icon: 'shield' },
    canEditBranding && { to: '/settings', label: 'Branding & features', icon: 'palette' },
    canReadBilling && { to: '/billing', label: 'Billing & usage', icon: 'creditCard' },
  ].filter(Boolean);

  const setupTasks = [
    canReadUsers && { id: 'invite', label: 'Invite a teammate', description: 'Add people and assign their role.', to: '/users', icon: 'userPlus' },
    canManageRoles && { id: 'roles', label: 'Review access roles', description: 'Confirm access for each workspace area.', to: '/roles', icon: 'shield' },
    canEditBranding && { id: 'brand', label: 'Apply workspace branding', description: 'Set the name, colours and logo preview.', to: '/settings', icon: 'palette' },
    canReadBilling && { id: 'billing', label: 'Check plan and usage', description: 'Review quotas and metered API usage.', to: '/billing', icon: 'activity' },
  ].filter(Boolean);

  const loader = useCallback(
    async (signal) => {
      const [stats, activity, usage, subscription] = await Promise.all([
        dashboardService.getStats(slug, { signal }),
        optionalPanel(dashboardService.getActivity(slug, { signal })),
        canReadBilling
          ? optionalPanel(billingService.getUsageMetrics(slug, { signal }))
          : Promise.resolve(null),
        canReadBilling
          ? optionalPanel(billingService.getSubscription(slug, { signal }))
          : Promise.resolve(null),
      ]);
      return {
        stats: stats || {},
        activity: Array.isArray(activity?.items) ? activity.items.filter(item => typeof item?.message === 'string') : null,
        usage: cleanUsage(usage),
        subscription: cleanSubscription(subscription),
      };
    },
    [slug, canReadBilling]
  );

  const { data, status, error, reload } = useApiResource(loader, [slug, canReadBilling]);

  const workspaceName = branding?.displayName || tenant?.name || 'Your workspace';
  const initial = (workspaceName[0] || 'W').toUpperCase();
  const planName =
    data?.subscription?.planName || (plan ? `${plan[0].toUpperCase()}${plan.slice(1)}` : null);
  const seats =
    data?.usage && data.usage.seatsIncluded
      ? `${formatNumber(data.usage.seatsUsed)} / ${formatNumber(data.usage.seatsIncluded)}`
      : null;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="page__eyebrow-row">
            <div className="eyebrow">Workspace overview</div>
            {usingMocks ? (
              <span className="badge badge--pending" title="This page uses local demo data, not the backend.">
                Demo data
              </span>
            ) : null}
          </div>
          <h2 className="page__title">{branding?.displayName || tenant?.name || 'Your workspace'}</h2>
          <p className="page__subtitle">
            {user ? `${displayName(user)} · ` : ''}
            {workspaceHost || slug} ·{' '}
            {tenant?.status === 'active' ? 'Active' : tenant?.status || 'Loading'}
          </p>
        </div>
        <div className="page__actions">
          {actions.slice(0, 2).map((action, index) => (
            <Link
              key={action.to}
              className={`btn${index === 0 ? ' btn--primary' : ''}`}
              to={{ pathname: action.to, search: tenantSearch }}
            >
              <Icon name={action.icon} size={15} />
              {action.label}
            </Link>
          ))}
        </div>
      </div>

      <StateFeedback
        status={status}
        error={error}
        onRetry={reload}
        skeleton
        loadingLabel="Loading workspace stats…"
      >
        {data ? (
          <>
            {(!data.activity || !Object.keys(data.stats).length || (canReadBilling && (!data.usage || !data.subscription))) && (
              <div role="alert" className="notice">Some workspace data is unavailable.
                <button className="btn" onClick={reload}>Retry</button>
              </div>
            )}
            <StatsCards stats={data.stats} usage={data.usage} />

            <div className="dashboard-grid">
              <div className="stack">
                {data.usage ? (
                  <section className="card">
                    <UsageTrend key={slug} usage={data.usage} />
                  </section>
                ) : null}

                <section className="card">
                  <div className="card__head">
                    <div>
                      <h3 className="card__title">Recent activity</h3>
                      <p className="card__subtitle">Latest changes in your workspace.</p>
                    </div>
                    <span className="icon-plate icon-plate--muted" aria-hidden="true">
                      <Icon name="activity" size={17} />
                    </span>
                  </div>
                  {data.activity?.length ? (
                    <ul className="timeline">
                      {data.activity.map((item) => (
                        <li className="timeline__item" key={item.id}>
                          <span className="timeline__icon" aria-hidden="true">
                            <Icon name={ACTIVITY_ICONS[item.type] || 'activity'} size={16} />
                          </span>
                          <div className="timeline__body">
                            <div className="timeline__message">{item.message}</div>
                            <div className="timeline__time">
                              {formatDate(item.at, { dateStyle: 'medium', timeStyle: 'short' })}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">{data.activity ? 'No activity yet.' : 'Activity unavailable.'}</p>
                  )}
                </section>
              </div>

              <div className="stack">
                <SetupChecklist slug={slug} tasks={setupTasks} tenantSearch={tenantSearch} />
                <section className="card workspace-card">
                  <div className="workspace-card__head">
                    <div className="workspace-card__mark" aria-hidden="true">
                      {safeLogo(branding?.logoUrl) ? (
                        <img key={branding.logoUrl} referrerPolicy="no-referrer" src={safeLogo(branding.logoUrl)} alt="" className="workspace-card__logo" />
                      ) : (
                        initial
                      )}
                    </div>
                    <div className="workspace-card__identity">
                      <div className="workspace-card__name">{workspaceName}</div>
                      <div className="workspace-card__host">
                        {workspaceHost || `${slug}.${baseDomain}`}
                      </div>
                    </div>
                    <span className="badge badge--active">
                      <span className="badge__dot" aria-hidden="true" />
                      {tenant?.status === 'active' ? 'Active' : tenant?.status || 'Active'}
                    </span>
                  </div>

                  <div className="tenant-health">
                    <span className="tenant-health__icon" aria-hidden="true">
                      <Icon name="shield" size={17} />
                    </span>
                    <span className="tenant-health__copy">
                      <span className="tenant-health__title">Host-scoped workspace</span>
                      <span className="tenant-health__detail">{workspaceHost || `${slug}.${baseDomain}`}</span>
                    </span>
                    <span className="tenant-health__tag">Isolated</span>
                  </div>

                  <dl className="detail-list">
                    <div className="detail-list__row">
                      <dt>Workspace slug</dt>
                      <dd>{tenant?.slug || slug || '—'}</dd>
                    </div>
                    <div className="detail-list__row">
                      <dt>Plan</dt>
                      <dd>{planName || '—'}</dd>
                    </div>
                    <div className="detail-list__row">
                      <dt>Team members</dt>
                      <dd>{formatNumber(data.stats.totalUsers)}</dd>
                    </div>
                    <div className="detail-list__row">
                      <dt>Roles</dt>
                      <dd>{formatNumber(data.stats.totalRoles)}</dd>
                    </div>
                    {seats ? (
                      <div className="detail-list__row">
                        <dt>Seats used</dt>
                        <dd>{seats}</dd>
                      </div>
                    ) : null}
                  </dl>

                  {data.subscription ? (
                    <div className="plan-strip">
                      <div>
                        <div className="plan-strip__label">{data.subscription.planName} plan</div>
                        <div className="plan-strip__price">
                          {formatCurrency(data.subscription.priceCents, data.subscription.currency)}
                          <span> / {data.subscription.interval}</span>
                        </div>
                      </div>
                      <div className="plan-strip__meta">
                        <span>
                          Renews {formatDate(data.subscription.renewsOn)}
                        </span>
                        {data.subscription.paymentMethod ? (
                          <span>
                            {data.subscription.paymentMethod.brand} ending {data.subscription.paymentMethod.last4}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </section>

                <section className="card">
                  <div className="card__head">
                    <div>
                      <h3 className="card__title">Quick actions</h3>
                      <p className="card__subtitle">Shortcuts for your role.</p>
                    </div>
                  </div>
                  {actions.length ? (
                    <div className="quick-actions">
                      {actions.map((action) => (
                        <Link
                          key={action.to}
                          className="quick-actions__link"
                          to={{ pathname: action.to, search: tenantSearch }}
                        >
                          <span className="quick-actions__icon" aria-hidden="true">
                            <Icon name={action.icon} size={16} />
                          </span>
                          <span className="quick-actions__label">{action.label}</span>
                          <Icon
                            name="chevronRight"
                            size={15}
                            className="quick-actions__arrow"
                          />
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <p className="muted">No actions are available for your role.</p>
                  )}
                </section>
              </div>
            </div>
          </>
        ) : null}
      </StateFeedback>
    </div>
  );
}
